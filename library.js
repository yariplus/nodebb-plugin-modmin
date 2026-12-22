// NodeBB Plugin Modmin

'use strict'

const crypto = require('crypto')

const User = require.main.require('./src/user')
const Privileges = require.main.require('./src/privileges')
const PrivilegeHelpers = require.main.require('./src/privileges/helpers')
const Categories = require.main.require('./src/categories')
const Topics = require.main.require('./src/topics')
const Database = require.main.require('./src/database')
const Groups = require.main.require('./src/groups')
const Events = require.main.require('./src/events')
const Notifications = require.main.require('./src/notifications')
const SocketPlugins = require.main.require('./src/socket.io/plugins')
const routeHelpers = require.main.require('./src/routes/helpers')
const controllerHelpers = require.main.require('./src/controllers/helpers')
const translator = require.main.require('./src/translator')
const winston = require.main.require('winston')
const nconf = require.main.require('nconf')
const Meta = require.main.require('./src/meta')
const slugify = require.main.require('./src/slugify')
const utils = require.main.require('./src/utils')
const Plugins = require.main.require('./src/plugins')
const Cache = require.main.require('./src/cache')

// Privileges added by this plugin (category and global).
const ownPrivileges = [
  ['modmin', '[[modmin:privilege_manage]]'],
  ['assigngroups', '[[modmin:privilege_assign_groups]]'],
  ['deletecategories', '[[modmin:privilege_delete]]'],
]

// Managers can always give this one. The rest have to be turned on in the settings.
const alwaysEditable = ['modmin']

// Admin only, no matter what the settings say.
const adminOnly = ['assigngroups', 'groups:assigngroups']

// Privileges given to a category's own group.
const assignedGroupPrivileges = [
  'find',
  'read',
  'topics:read',
  'topics:create',
  'topics:reply',
  'topics:tag',
  'posts:edit',
  'posts:history',
  'posts:delete',
  'posts:upvote',
  'posts:downvote',
  'topics:delete',
].map(privilege => `groups:${privilege}`)

// Groups NodeBB gives access to new categories by default. Closing a
// category to everyone but its group takes their access away.
const defaultGroups = ['registered-users', 'guests', 'spiders', 'fediverse']

// Only administrators can change these groups' privileges. Otherwise a manager
// could hide their category from the global moderators, or let banned users
// post in it. 'Global Moderators' is the group's name before NodeBB 4.17.
const staffGroups = [...new Set([
  'administrators',
  Groups.GLOBAL_MODERATORS || 'Global Moderators',
  'Global Moderators',
  Groups.BANNED_USERS || 'banned-users',
])]

// Category fields a manager is allowed to set.
const categoryFields = ['name', 'description', 'color', 'bgColor', 'icon']

// Category names and descriptions are shown on pages everyone loads, so keep them short.
const maxNameLength = 255
const maxDescriptionLength = 1000

// How many categories a user can create in a day, unless the settings say otherwise.
const defaultDailyLimit = 10
const day = 24 * 60 * 60 * 1000

const colorPattern = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const iconPattern = /^fa-[a-z0-9-]+(?: fa-[a-z0-9-]+)*$/

// cid -> name of the group made for that category.
const groupMapKey = 'modmin:cid:group'

const notificationType = 'notificationType_modmin-new-category'

// Core's category privilege map. It's shared with other plugins, so we also
// pick up labels for privileges added after ours.
let categoryPrivilegeMap = new Map()

exports.load = async function ({ router }) {
  await migrateSettings()

  routeHelpers.setupPageRoute(router, '/modmin', render)
  routeHelpers.setupPageRoute(router, '/modmin/category/:cid?/:slug?', render)
  routeHelpers.setupAdminPageRoute(router, '/admin/plugins/modmin', renderConfig)

  SocketPlugins.modmin = {
    categories: {
      setPrivilege: managerMethod(setPrivilege),
      copyPrivilegesToChildren: managerMethod(copyPrivilegesToChildren),
      copyPrivilegesFrom,
      addCategory: managerMethod(addCategory),
      addSubcategory: managerMethod(addSubcategory),
      editCategory: managerMethod(editCategory),
      addGroup: managerMethod(addGroup),
      deleteCategory: managerMethod(deleteCategory),
    },
  }
}

exports.addCategoryPrivileges = async function (data) {
  categoryPrivilegeMap = data.privileges
  ownPrivileges.forEach(([privilege, label]) => data.privileges.set(privilege, { label, type: 'moderation' }))
}

exports.addGlobalPrivileges = async function (data) {
  ownPrivileges.forEach(([privilege, label]) => data.privileges.set(privilege, { label, type: 'moderation' }))
}

exports.adminHeader = async function (data) {
  data.plugins.push({
    route: '/plugins/modmin',
    icon: 'fa-user-shield',
    name: 'Modmin',
  })

  return data
}

exports.notificationTypes = async function (data) {
  // Only administrators get this notification. Core doesn't say whose settings
  // are being shown, but it lists new registrations only for administrators.
  if (data.privilegedTypes.includes('notificationType_new-register')) data.privilegedTypes.push(notificationType)
  return data
}

// Settings

// Up to 2.0.0 the settings were stored as JSON in the `_` field. Now they're
// plain 'on'/'off' fields saved by the settings page.
async function migrateSettings () {
  const saved = await Meta.settings.get('modmin')
  if (!saved._) return

  let old
  try {
    old = JSON.parse(saved._)
  } catch (err) {
    old = {}
  }

  const values = {}
  Object.keys(old || {}).forEach(key => { values[key] = old[key] ? 'on' : 'off' })

  // Empty the old field in the same write. NodeBB before 4.17 can't clear the
  // other fields when saving, and if the JSON stayed, every restart would put
  // the old settings back.
  await Meta.settings.set('modmin', { ...values, _: '' })
  winston.info('[modmin] Moved the settings to the new format.')
}

async function getSettings () {
  const saved = await Meta.settings.get('modmin')
  const dailyLimit = parseInt(saved['daily-limit'], 10)

  return {
    isOn: key => saved[key] === 'on',
    // Empty means the default, and 0 means no limit.
    dailyLimit: dailyLimit >= 0 ? dailyLimit : defaultDailyLimit,
  }
}

// Pages

// The categories a user can open on the modmin page. cid 0 is the global page,
// used to create top-level categories.
async function getManagedCids (uid) {
  const cids = [0].concat((await Categories.getAllCidsFromSet('categories:cid')).map(cid => parseInt(cid, 10)))
  const allowed = await areAdminOr('modmin', cids, uid)

  return cids.filter((cid, index) => allowed[index])
}

async function render (req, res, next) {
  const uid = req.uid

  // Guests are asked to log in.
  if (!(uid > 0)) return controllerHelpers.notAllowed(req, res)

  const [isAdmin, settings, userSettings, cids] = await Promise.all([
    User.isAdministrator(uid),
    getSettings(),
    User.getSettings(uid),
    getManagedCids(uid),
  ])

  if (!cids.length) return next()

  const cid = req.params.cid ? parseInt(req.params.cid, 10) : cids[0]

  // Don't show another category under this one's address.
  if (!cids.includes(cid)) return controllerHelpers.redirect(res, '/modmin')

  const [isGroupAssigner, canDelete, categoriesData] = await Promise.all([
    isAdminOr('assigngroups', cid, uid),
    isAdminOr('deletecategories', cid, uid),
    Categories.getCategoriesData(cids.filter(cid => cid > 0)),
  ])

  const categories = buildCategoryList(categoriesData.filter(Boolean)).map(category => ({
    cid: category.cid,
    name: category.name,
    level: category.level,
    disabled: !!category.disabled,
    selected: category.cid === cid,
  }))

  const language = userSettings.userLang
  const canManageGroups = settings.isOn('manage-groups')

  const data = {
    title: await translator.translate('[[modmin:title]]', language),
    cid,
    isGlobal: cid === 0,
    hasGlobal: cids.includes(0),
    categories,
    isGroupAssigner,
    canDelete,
    canManageGroups,
    showOwner: isGroupAssigner || !settings.isOn('force-owner'),
    deletePurges: settings.isOn('delete-or-disable'),
  }

  if (cid) {
    data.category = categoriesData.find(category => category && category.cid === cid)
    data.privileges = await getPrivilegeTable(cid, isAdmin, canManageGroups, settings, language)
    data.hasChildren = (await Categories.getChildrenCids(cid)).some(childCid => cids.includes(parseInt(childCid, 10)))
  }

  res.render('modmin/category', data)
}

// Categories as an indented list. If a category's parent isn't in the list,
// it's shown at the top level so it can still be picked.
function buildCategoryList (categoriesData) {
  const cids = categoriesData.map(category => String(category.cid))
  const categories = categoriesData.map(category => ({
    ...category,
    parentCid: cids.includes(String(category.parentCid)) ? category.parentCid : 0,
  }))

  return Categories.buildForSelectCategories(Categories.getTree(categories), ['disabled'])
}

async function renderConfig (req, res) {
  const { acpLang } = await User.getSettings(req.uid)
  const labels = await getCategoryLabels(acpLang)

  const userPrivileges = Privileges.categories.getUserPrivilegeList()
    .map((privilege, index) => ({ privilege, label: labels[index] }))

  res.render('admin/plugins/modmin', {
    title: 'Modmin',
    modminUrl: `${nconf.get('relative_path')}/modmin`,
    privilegesUrl: `${nconf.get('relative_path')}/admin/manage/privileges`,
    userPrivileges: userPrivileges
      .filter(({ privilege }) => !alwaysEditable.includes(privilege) && !adminOnly.includes(privilege)),
    groupPrivileges: userPrivileges
      .map(({ privilege, label }) => ({ privilege: `groups:${privilege}`, label }))
      .filter(({ privilege }) => !adminOnly.includes(privilege)),
  })
}

// Category privilege names, in privilege list order. We translate them here
// because forum pages don't load the admin language files core keeps them in.
async function getCategoryLabels (language) {
  return await Promise.all(Privileges.categories.getUserPrivilegeList().map(privilege => {
    const entry = categoryPrivilegeMap.get(privilege)

    return translator.translate((entry && entry.label) || privilege, language)
  }))
}

// Privileges

// Whether a privilege can be changed from the modmin page.
function isEditable (privilege, isAdmin, settings) {
  if (adminOnly.includes(privilege)) return isAdmin
  if (alwaysEditable.includes(privilege)) return true
  return settings.isOn(privilege)
}

// Rows and columns for the privilege table, limited to what the viewer can change.
async function getPrivilegeTable (cid, isAdmin, withGroups, settings, language) {
  const list = await Privileges.categories.list(cid)
  const labels = await getCategoryLabels(language)

  const build = (keys, members, idField) => {
    const columns = keys
      .map((privilege, index) => ({ privilege, label: labels[index] }))
      .filter(({ privilege }) => isEditable(privilege, isAdmin, settings))

    const rows = members.map(member => {
      // Staff groups are shown, but only admins can change them.
      const locked = idField === 'name' && !isAdmin && staffGroups.includes(member.name)

      return {
        id: member[idField],
        name: member.username || member.name,
        uid: member.uid,
        username: member.username,
        displayname: member.displayname || member.username,
        picture: member.picture,
        'icon:text': member['icon:text'],
        'icon:bgColor': member['icon:bgColor'],
        banned: !!member.banned,
        isPrivate: !!member.isPrivate,
        locked,
        states: columns.map(({ privilege }) => ({ privilege, state: !!member.privileges[privilege], locked })),
      }
    })

    return { columns, rows }
  }

  return {
    users: build(list.keys.users, list.users, 'uid'),
    groups: withGroups ? build(list.keys.groups, list.groups, 'name') : null,
  }
}

// For each cid, whether the user is an admin or has the privilege there.
async function areAdminOr (privilege, cids, uid) {
  // Before NodeBB 4.17, banned users keep the privileges given to them by name.
  if (!(uid > 0) || await User.bans.isBanned(uid)) return cids.map(() => false)

  const [isAdmin, isAllowed] = await Promise.all([
    User.isAdministrator(uid),
    PrivilegeHelpers.isAllowedTo(privilege, uid, cids),
  ])

  return cids.map((cid, index) => isAdmin || isAllowed[index])
}

async function isAdminOr (privilege, cid, uid) {
  return (await areAdminOr(privilege, [cid], uid))[0]
}

// The groups that let a user manage a category. Empty if they were also given
// Manage Category by name, since they don't need the groups then.
async function getManagingGroups (cid, uid) {
  if (await Groups.isMember(uid, `cid:${cid}:privileges:modmin`)) return []

  const groups = await Groups.getMembers(`cid:${cid}:privileges:groups:modmin`, 0, -1)
  const isMember = await Groups.isMemberOfGroups(uid, groups)

  return groups.filter((group, index) => isMember[index])
}

function notAuthorized () {
  return new Error('[[error:no-privileges]]')
}

function invalidData () {
  return new Error('[[error:invalid-data]]')
}

// cid 0 is the global page.
function parseCid (cid) {
  const parsed = parseInt(cid, 10)
  if (String(parsed) !== String(cid) || parsed < 0) throw invalidData()
  return parsed
}

async function requireCategory (cid) {
  if (!cid || !await Categories.exists(cid)) throw invalidData()
}

function logEvent (socket, type, data) {
  return Events.log({ type: `modmin-${type}`, uid: socket.uid, ip: socket.ip, ...data })
}

// Only lets admins and managers of data.cid call the wrapped socket method.
function managerMethod (method) {
  return async function (socket, data) {
    if (!data || typeof data !== 'object') throw invalidData()

    const cid = parseCid(data.cid)

    if (!await isAdminOr('modmin', cid, socket.uid)) throw notAuthorized()

    return await method(socket, { ...data, cid })
  }
}

// Socket methods

async function setPrivilege (socket, { cid, member, privilege, set }) {
  const uid = socket.uid
  const [isAdmin, settings] = await Promise.all([User.isAdministrator(uid), getSettings()])

  // Global privileges aren't managed here.
  await requireCategory(cid)

  // Repeats would make core count a member more than once.
  const privileges = [...new Set(Array.isArray(privilege) ? privilege : [privilege])]
  const isGroup = privileges.every(privilege => typeof privilege === 'string' && privilege.startsWith('groups:'))
  const isUser = privileges.every(privilege => typeof privilege === 'string' && !privilege.startsWith('groups:'))

  if (!privileges.length || (!isGroup && !isUser)) throw invalidData()

  const known = isGroup ? Privileges.categories.getGroupPrivilegeList() : Privileges.categories.getUserPrivilegeList()
  if (!privileges.every(privilege => known.includes(privilege))) throw invalidData()
  if (!privileges.every(privilege => isEditable(privilege, isAdmin, settings))) throw notAuthorized()

  if (isGroup) {
    if (!settings.isOn('manage-groups')) throw notAuthorized()

    member = String(member)
    if (Groups.isPrivilegeGroup(member) || !await Groups.exists(member)) throw invalidData()
    if (!isAdmin && staffGroups.includes(member)) throw new Error('[[modmin:error_staff_group]]')

    if (!set && !isAdmin && privileges.includes('groups:modmin')) {
      const groups = await getManagingGroups(cid, uid)
      if (groups.length === 1 && groups[0] === member) throw new Error('[[modmin:error_revoke_self]]')
    }
  } else {
    member = parseInt(member, 10)
    if (!(member > 0) || !await User.exists(member)) throw invalidData()

    if (!set && member === uid && privileges.includes('modmin')) throw new Error('[[modmin:error_revoke_self]]')
    if (set && !isAdmin && await User.bans.isBanned(member)) throw new Error('[[modmin:error_banned]]')
  }

  await Privileges.categories[set ? 'give' : 'rescind'](privileges, cid, member)

  await Events.log({
    uid,
    type: 'privilege-change',
    ip: socket.ip,
    privilege: privileges.toString(),
    cid,
    action: set ? 'grant' : 'rescind',
    target: member,
  })
}

// A manager can only copy the privileges they could set by hand.
function getCopyablePrivileges (isAdmin, settings) {
  let privileges = Privileges.categories.getUserPrivilegeList()

  if (settings.isOn('manage-groups')) privileges = privileges.concat(Privileges.categories.getGroupPrivilegeList())

  return privileges.filter(privilege => isEditable(privilege, isAdmin, settings))
}

// Copies the listed privileges from fromCid to toCid, for every user and group
// holding any of them. Like setPrivilege, only admins can change staff groups
// or give privileges to banned users.
async function copyPrivileges (fromCid, toCid, privileges, uid, isAdmin) {
  const sets = [fromCid, toCid].flatMap(cid => privileges.map(privilege => `cid:${cid}:privileges:${privilege}`))
  const members = await Groups.getMembersOfGroups(sets)
  const from = members.slice(0, privileges.length)
  const to = members.slice(privileges.length)
  const managingGroups = isAdmin ? [] : await getManagingGroups(toCid, uid)

  for (let i = 0; i < privileges.length; i++) {
    const privilege = privileges[i]
    let give = from[i].filter(member => !to[i].includes(member))

    // Don't strip the manager's own Manage privilege on the target.
    let rescind = to[i].filter(member => !from[i].includes(member))
      .filter(member => !(privilege === 'modmin' && parseInt(member, 10) === uid))

    if (!isAdmin && privilege.startsWith('groups:')) {
      give = give.filter(member => !staffGroups.includes(member))
      rescind = rescind.filter(member => !staffGroups.includes(member))

      if (privilege === 'groups:modmin' && managingGroups.every(group => rescind.includes(group))) {
        rescind = rescind.filter(member => !managingGroups.includes(member))
      }
    } else if (!isAdmin && give.length) {
      const banned = await User.bans.isBanned(give)
      give = give.filter((member, index) => !banned[index])
    }

    if (give.length) await Privileges.categories.give([privilege], toCid, give)
    if (rescind.length) await Privileges.categories.rescind([privilege], toCid, rescind)
  }
}

async function copyPrivilegesToChildren (socket, { cid }) {
  const uid = socket.uid
  const [isAdmin, settings] = await Promise.all([User.isAdministrator(uid), getSettings()])
  const privileges = getCopyablePrivileges(isAdmin, settings)

  await requireCategory(cid)

  // Skip children the user doesn't manage. Categories from other forums have a
  // URL for a cid, and no privileges of their own.
  const copied = []
  for (const childCid of (await Categories.getChildrenCids(cid)).filter(utils.isNumber)) {
    if (!await isAdminOr('modmin', childCid, uid)) continue

    await copyPrivileges(cid, parseInt(childCid, 10), privileges, uid, isAdmin)
    copied.push(parseInt(childCid, 10))
  }

  await logEvent(socket, 'privileges-copy', { cid, to: copied.join(','), privilege: privileges.toString() })
}

async function copyPrivilegesFrom (socket, data) {
  if (!data || typeof data !== 'object') throw invalidData()

  const uid = socket.uid
  const fromCid = parseCid(data.fromCid)
  const toCid = parseCid(data.toCid)

  await requireCategory(fromCid)
  await requireCategory(toCid)

  if (fromCid === toCid) throw invalidData()
  if (!await isAdminOr('modmin', fromCid, uid) || !await isAdminOr('modmin', toCid, uid)) throw notAuthorized()

  const [isAdmin, settings] = await Promise.all([User.isAdministrator(uid), getSettings()])
  const privileges = getCopyablePrivileges(isAdmin, settings)

  await copyPrivileges(fromCid, toCid, privileges, uid, isAdmin)
  await logEvent(socket, 'privileges-copy', { cid: toCid, from: fromCid, privilege: privileges.toString() })
}

// Category fields from the dialog. Core trusts them since normally only admins
// can set them, so we validate them here. When editing, `current` holds the
// category's saved fields. The ones that stay the same are left out, so a value
// an admin set in the ACP doesn't block other edits.
async function pickCategoryFields (data, current) {
  const fields = {}

  if (!data || typeof data !== 'object') throw invalidData()

  categoryFields.forEach(field => {
    if (typeof data[field] !== 'string') return

    const value = data[field].trim()
    if (!current || value !== String(current[field] || '').trim()) fields[field] = value
  })

  if (fields.hasOwnProperty('name')) {
    if (!fields.name) throw new Error('[[modmin:error_name]]')
    if (fields.name.length > maxNameLength) throw new Error(`[[modmin:error_name_length, ${maxNameLength}]]`)
    if (looksLikeTranslation(fields.name)) throw new Error('[[modmin:error_name_translation]]')
  }

  if (fields.description) {
    if (fields.description.length > maxDescriptionLength) throw new Error(`[[modmin:error_description_length, ${maxDescriptionLength}]]`)
    if (await hasTranslationTokens(fields.description)) throw new Error('[[modmin:error_description_translation]]')
  }

  ;['color', 'bgColor'].forEach(field => {
    if (fields.hasOwnProperty(field) && !colorPattern.test(fields[field])) throw new Error('[[modmin:error_color]]')
  })

  if (fields.icon && !iconPattern.test(fields.icon)) throw new Error('[[modmin:error_icon]]')

  return fields
}

// Themes show category names through the translator. A name that is a
// translation key, with or without [[ ]], shows that text instead, and some
// texts hold links built from the arguments that follow the key. Admins can
// use this on purpose; managers can't. This also refuses a few odd names like
// "a:b", which is fine.
function looksLikeTranslation (name) {
  if (name.includes('[[') || name.includes(']]')) return true

  return /^[^\s:,]+:\S+$/.test(name.split(',')[0].trim())
}

// Whether a new name passes the same checks as a name typed on the modmin page.
function isAllowedCategoryName (name) {
  return typeof name === 'string' && !!name.trim() && name.length <= maxNameLength && !looksLikeTranslation(name.trim())
}

// Older NodeBB 4 versions translate whole pages, and the description is shown
// as parsed HTML, so check what parsing makes of it too.
async function hasTranslationTokens (description) {
  const parsed = String(await Plugins.hooks.fire('filter:parse.raw', description))

  return [description, parsed].some(text => text.includes('[[') || text.includes(']]'))
}

// Looks up the owner typed into the dialog. Empty means the creator.
async function getOwner (owner, uid, mayChoose) {
  if (!mayChoose || owner === undefined || owner === null || owner === '') return uid

  const ownerUid = await User.getUidByUsername(String(owner))
  if (!ownerUid || await User.bans.isBanned(ownerUid)) throw new Error('[[modmin:invalid_owner]]')

  return ownerUid
}

async function giveManagement (cid, uids, settings) {
  const privileges = ['modmin', 'deletecategories']
  if (settings.isOn('give-moderate')) privileges.push('moderate')

  await Privileges.categories.give(privileges, cid, [...new Set(uids)])
}

// Creates the group for a new category. NodeBB won't let users, groups and
// categories share a name, so the group has to be made before the category.
// Returns an undo function for when creating the category fails.
async function createGroup ({ name, ownerUid, userTitleEnabled }) {
  checkNewGroupName(name)
  if (await Meta.slugTaken(name)) throw new Error('[[modmin:group_exists]]')

  await Groups.create({ name, ownerUid, userTitleEnabled: userTitleEnabled ? 1 : 0 })

  return () => Groups.destroy([name])
}

// Throws if `name` isn't allowed as a category group name.
function checkNewGroupName (name) {
  // A group called e.g. cid:0:privileges:admin:settings would hand its members
  // that privilege. Core's Groups.create allows it if nobody holds the
  // privilege yet, so we block it ourselves.
  if (Groups.isPrivilegeGroup(name)) throw new Error('[[error:invalid-group-name]]')

  Groups.validateGroupName(name)
}

// Throws if the category's group can't be renamed to `name`.
async function checkGroupRename (group, name) {
  if (group === name) return

  checkNewGroupName(name)

  if (await Groups.exists(name)) throw new Error('[[modmin:group_exists]]')

  // Changing only the case keeps the same slug, so allow that.
  if (slugify(name) !== slugify(group) && await Meta.slugTaken(name)) throw new Error('[[modmin:group_exists]]')
}

// Links a group to a category and gives it the usual member privileges.
async function assignGroup ({ cid, name, rescindDefaults }) {
  await Privileges.categories.give(assignedGroupPrivileges, cid, name)
  if (rescindDefaults) await Privileges.categories.rescind(Privileges.categories.getGroupPrivilegeList(), cid, defaultGroups)
  await Database.setObjectField(groupMapKey, String(cid), name)

  // In case the category was renamed in the meantime.
  await renameAssignedGroup(cid)
}

// Counts a new category against the user's daily limit. Admins and global
// moderators have no limit. Returns a function that takes the count back.
async function countCreation (uid, settings) {
  const limit = settings.dailyLimit
  if (!limit || await User.isAdminOrGlobalMod(uid)) return async () => {}

  const key = `modmin:uid:${uid}:created`
  const now = Date.now()
  const id = `${now}:${crypto.randomUUID()}`

  // Add first and count after, so calls made at the same moment can't all get
  // under the limit.
  await Database.sortedSetsRemoveRangeByScore([key], '-inf', now - day)
  await Database.sortedSetAdd(key, now, id)

  const uncount = () => Database.sortedSetRemove(key, id)

  if (await Database.sortedSetCount(key, now - day, '+inf') > limit) {
    await uncount()
    throw new Error(`[[modmin:error_daily_limit, ${limit}]]`)
  }

  return uncount
}

// Creates a category, plus a group with the same name first if asked, and
// counts it against the daily limit. Returns the category and a function that
// deletes it all again.
async function createCategory ({ fields, group, uid, settings }) {
  const uncount = await countCreation(uid, settings)
  let undoGroup = null

  try {
    if (group) undoGroup = await createGroup({ name: fields.name, ...group })

    const category = await Categories.create(fields)

    return {
      category,
      undo: async () => {
        await Categories.purge(category.cid, uid)
        if (undoGroup) await undoGroup()
        await uncount()
      },
    }
  } catch (err) {
    if (undoGroup) await undoGroup()
    await uncount()
    throw err
  }
}

// Whether the category or any category above it is disabled.
async function isDisabled (cid) {
  const cids = [String(cid)].concat(await Categories.getParentCids(cid))

  return (await Categories.getCategoriesFields(cids, ['disabled'])).some(category => category && category.disabled)
}

async function addCategory (socket, data) {
  const uid = socket.uid

  // Top-level categories can only be made from the global page.
  if (data.cid !== 0) throw invalidData()

  const fields = await pickCategoryFields(data.data)
  if (!fields.name) throw new Error('[[modmin:error_name]]')

  const [isGroupAssigner, isAdminOrGlobalMod, settings] = await Promise.all([
    isAdminOr('assigngroups', 0, uid),
    User.isAdminOrGlobalMod(uid),
    getSettings(),
  ])

  // Group assigners get to choose. Everyone else gets what the settings say.
  const withGroup = isGroupAssigner ? !!data.group : settings.isOn('force-group')
  const userTitleEnabled = isGroupAssigner ? !!data.userTitleEnabled : settings.isOn('force-group-title')
  const owner = await getOwner(data.owner, uid, isGroupAssigner || !settings.isOn('force-owner'))
  const disable = !isAdminOrGlobalMod && settings.isOn('disable-on-creation')

  const { category } = await createCategory({
    fields: { ...fields, disabled: disable ? 1 : 0 },
    group: withGroup ? { ownerUid: owner, userTitleEnabled } : null,
    uid,
    settings,
  })

  await giveManagement(category.cid, [uid, owner], settings)

  if (withGroup) {
    await assignGroup({ cid: category.cid, name: fields.name, rescindDefaults: settings.isOn('rescind-defaults') })
  }

  await logEvent(socket, 'category-create', { cid: category.cid, name: category.name, owner, disabled: disable ? 1 : 0, group: withGroup ? 1 : 0 })

  if (disable) {
    const notification = await Notifications.create({
      type: 'modmin-new-category',
      bodyShort: translator.compile('modmin:new_category', category.name, category.cid),
      nid: `modmin:new_category:${category.cid}`,
      path: `/admin/manage/categories/${category.cid}`,
      from: uid,
    })

    await Notifications.pushGroup(notification, 'administrators')
  }

  return { cid: category.cid, disabled: disable }
}

async function addSubcategory (socket, data) {
  const uid = socket.uid
  const cid = data.cid

  await requireCategory(cid)

  // Core doesn't hide children of a disabled category, so don't allow new ones
  // under it (e.g. while it's waiting for admin approval).
  if (await isDisabled(cid)) throw new Error('[[modmin:error_parent_disabled]]')

  const fields = await pickCategoryFields(data.data)
  if (!fields.name) throw new Error('[[modmin:error_name]]')

  const [isGroupAssigner, settings] = await Promise.all([isAdminOr('assigngroups', cid, uid), getSettings()])
  const withGroup = isGroupAssigner && !!data.group
  const owner = await getOwner(data.owner, uid, isGroupAssigner || !settings.isOn('force-owner'))

  const { category, undo } = await createCategory({
    fields: { ...fields, parentCid: cid },
    group: withGroup ? { ownerUid: owner, userTitleEnabled: !!data.userTitleEnabled } : null,
    uid,
    settings,
  })

  // The parent may have been disabled or deleted while this one was being
  // made. A purge would move it to the top level, so delete it again.
  if (!await Categories.exists(cid) || await isDisabled(cid)) {
    await undo()
    throw new Error('[[modmin:error_parent_disabled]]')
  }

  // Copy the parent's privileges.
  await Categories.copyPrivilegesFrom(cid, category.cid)
  await giveManagement(category.cid, [uid, owner], settings)

  if (withGroup) {
    await assignGroup({ cid: category.cid, name: fields.name, rescindDefaults: true })
  }

  await logEvent(socket, 'category-create', { cid: category.cid, parentCid: cid, name: category.name, owner, group: withGroup ? 1 : 0 })

  return { cid: category.cid }
}

async function editCategory (socket, { cid, data }) {
  await requireCategory(cid)

  const current = await Database.getObjectFields(`category:${cid}`, categoryFields)
  const fields = await pickCategoryFields(data, current)

  if (!Object.keys(fields).length) return

  // The group gets renamed too, so the new name has to work as a group name.
  if (fields.name) {
    const group = await getAssignedGroup(cid)
    if (group) await checkGroupRename(group, fields.name)
  }

  await Categories.update({ [cid]: fields })

  // Wait for the group, or the page would still show its old name after this.
  if (fields.name) await renameAssignedGroup(cid)

  await logEvent(socket, 'category-edit', { cid, ...fields })
}

// Makes the caller an owner of the category's group, creating it if needed.
async function addGroup (socket, { cid }) {
  const uid = socket.uid

  await requireCategory(cid)

  if (!await isAdminOr('assigngroups', cid, uid)) throw notAuthorized()

  const assigned = await getAssignedGroup(cid)

  if (assigned) {
    await Groups.join(assigned, uid)
    await Groups.ownership.grant(uid, assigned)
    await logEvent(socket, 'group-owner', { cid, group: assigned })
    return
  }

  // No group yet. Only make one if the name is free. Never take over an
  // unrelated group with the same name, and NodeBB reserves the category's handle.
  const name = await Categories.getCategoryField(cid, 'name')

  checkNewGroupName(name)
  if (await Groups.exists(name)) throw new Error('[[modmin:group_exists]]')
  if (await Meta.slugTaken(name)) throw new Error('[[modmin:group_name_reserved]]')

  await Groups.create({ name, ownerUid: uid })
  await assignGroup({ cid, name, rescindDefaults: true })
  await logEvent(socket, 'group-create', { cid, group: name })
}

// Removes topics that were only crossposted into this category, so purging it
// doesn't purge them from their real category.
async function removeCrossposts (cid) {
  const tids = await Database.getSortedSetRange([`cid:${cid}:tids`, `cid:${cid}:tids:pinned`], 0, -1)
  const topics = await Topics.getTopicsFields(tids, ['tid', 'cid'])
  const foreign = topics.filter(topic => topic && topic.tid && String(topic.cid) !== String(cid)).map(topic => topic.tid)
  if (!foreign.length) return

  const ids = (await Database.getSortedSetsMembers(foreign.map(tid => `tid:${tid}:crossposts`))).flat()
  const crossposts = (await Database.getObjects(ids.map(id => `crosspost:${id}`)))
    .filter(crosspost => crosspost && String(crosspost.cid) === String(cid))

  for (const crosspost of crossposts) {
    await Topics.crossposts.remove(crosspost.tid, crosspost.cid, crosspost.uid)
  }

  // Catch any crossposts the records missed, too.
  await Database.sortedSetRemove([`cid:${cid}:tids`, `cid:${cid}:tids:pinned`], foreign)
}

// Categories being purged right now.
const purging = new Set()

async function deleteCategory (socket, { cid, purge }) {
  const uid = socket.uid

  await requireCategory(cid)

  if (!await isAdminOr('deletecategories', cid, uid)) throw notAuthorized()

  const [settings, children, isAdmin] = await Promise.all([
    getSettings(),
    Categories.getChildrenCids(cid),
    User.isAdministrator(uid),
  ])

  // `purge` is what the page told the user would happen. Don't delete the
  // topics of someone who only agreed to hide the category.
  if (typeof purge === 'boolean' && purge !== settings.isOn('delete-or-disable')) {
    throw new Error('[[modmin:error_delete_changed]]')
  }

  if (!settings.isOn('delete-or-disable')) {
    // Core doesn't hide children of a disabled category, so disable them as
    // well. That needs Delete Category in each of them, since an admin may
    // have put someone else's category under this one.
    if (!isAdmin && children.length) {
      const allowed = await PrivilegeHelpers.isAllowedTo('deletecategories', uid, children.map(cid => parseInt(cid, 10)))
      if (!allowed.every(Boolean)) throw new Error('[[modmin:error_children_not_yours]]')
    }

    await Categories.update(Object.fromEntries([cid, ...children].map(cid => [cid, { disabled: 1 }])))

    // Drop them from the user's list, same as if they had been deleted.
    await Privileges.categories.rescind(['modmin'], [cid, ...children], uid)

    await logEvent(socket, 'category-disable', { cid, children: children.join(',') })

    return { purged: false, managesMore: await managesAny(uid) }
  }

  // Otherwise core would move the children to the top level.
  if (children.length) throw new Error('[[modmin:error_has_children]]')

  // Purging twice at once would count the topics twice when lowering the
  // forum's topic and post counts.
  if (purging.has(cid)) throw new Error('[[modmin:error_already_deleting]]')
  purging.add(cid)

  try {
    await purgeCategory(socket, cid)
  } finally {
    purging.delete(cid)
  }

  return { purged: true, managesMore: await managesAny(uid) }
}

async function managesAny (uid) {
  return (await getManagedCids(uid)).length > 0
}

async function purgeCategory (socket, cid) {
  const uid = socket.uid

  // Disable it while it's purged, which can take a while, so nobody can add a
  // subcategory in the meantime. Then make sure none slipped in before that.
  const wasDisabled = await Categories.getCategoryField(cid, 'disabled')
  await Categories.update({ [cid]: { disabled: 1 } })

  if ((await Categories.getChildrenCids(cid)).length) {
    if (!wasDisabled) await Categories.update({ [cid]: { disabled: 0 } })
    throw new Error('[[modmin:error_has_children]]')
  }

  const name = await Categories.getCategoryField(cid, 'name')

  await removeCrossposts(cid)
  await Events.log({ type: 'category-purge', uid, ip: socket.ip, cid, name })
  await Categories.purge(cid, uid)
}

// Groups

// Changes to the links between categories and groups run one at a time.
// Renaming a big group takes a while, and another rename may start meanwhile.
let lastChange = Promise.resolve()

function inOrder (change) {
  const result = lastChange.then(change)
  lastChange = result.catch(() => {})
  return result
}

// The group made for a category, or null if it has none.
async function getAssignedGroup (cid) {
  const group = await Database.getObjectField(groupMapKey, String(cid))

  // In 1.3, renaming a category to "administrators" linked it to that group.
  if (!group || Groups.systemGroups.includes(group) || Groups.isPrivilegeGroup(group)) return null

  return await Groups.exists(group) ? group : null
}

// Core keeps a list of all group names in its cache, and doesn't update it when
// a group is renamed. Until it does, the group is missing from privilege tables.
function forgetGroupNames () {
  Cache.del('zset:groups:createtime')
}

// Gives a category's group the category's current name.
function renameAssignedGroup (cid) {
  return inOrder(async () => {
    try {
      const [group, name] = await Promise.all([getAssignedGroup(cid), Categories.getCategoryField(cid, 'name')])
      if (!group || !name || group === name) return

      // An admin can rename the category in the ACP to something the group can't
      // use. If so, the group just keeps its old name.
      await checkGroupRename(group, name)

      const badge = await Database.getObjectField(`group:${group}`, 'userTitle')

      await Groups.renameGroup(group, name)
      forgetGroupNames()

      // Core does nothing if someone else renamed or deleted the group just now.
      if (!await Groups.exists(name)) return

      await Database.setObjectField(groupMapKey, String(cid), name)

      // The badge starts out as the group's name. Leave it alone if the group's
      // owner has changed it.
      if (badge === group) await Groups.setGroupField(name, 'userTitle', name)
    } catch (err) {
      winston.warn(`[modmin] Could not rename the group assigned to category ${cid}: ${err.message}`)
    }
  })
}

// Rename the category when its group is renamed.
function renameAssignedCategory (oldName, newName) {
  return inOrder(async () => {
    try {
      const map = await Database.getObject(groupMapKey)

      // If it was renamed by renameAssignedGroup, the new name is already here.
      const cid = Object.keys(map || {}).find(cid => map[cid] === oldName)
      if (!cid) return

      await Database.setObjectField(groupMapKey, cid, newName)

      // The group's owners can rename it from its own page, and they don't need
      // to manage the category. Core also skips its group name checks when the
      // new name has the same slug as the old one, so "topic merged message"
      // can become "[[topic:merged-message, https://example.com, ...]]", which
      // themes show as a link. Only copy a name a manager could give the
      // category from the modmin page; otherwise the category keeps its name.
      if (!isAllowedCategoryName(newName)) {
        winston.warn(`[modmin] Group "${oldName}" was renamed to a name categories can't use here, so category ${cid} keeps its name.`)
        return
      }

      await Categories.update({ [cid]: { name: newName } })
    } catch (err) {
      winston.error(`[modmin] Could not rename the category assigned to group ${oldName}: ${err.message}`)
    }
  })
}

// The two rename hooks don't return a promise. They fire while the other one's
// rename is running, and would wait for each other if core waited for them.
exports.categoryUpdate = function ({ cid, modified }) {
  if (modified && modified.name) renameAssignedGroup(cid)
}

exports.groupRename = function (data) {
  forgetGroupNames()
  renameAssignedCategory(data.old, data.new)
}

// Unlink a category and its group when either is deleted, so a new group with
// the same name isn't mistaken for the category's group later.
exports.categoryDelete = async function ({ cid }) {
  await inOrder(() => Database.deleteObjectField(groupMapKey, String(cid)))
}

exports.groupsDestroy = async function ({ groups }) {
  const names = groups.map(group => group && group.name)

  await inOrder(async () => {
    const map = await Database.getObject(groupMapKey)
    const cids = Object.keys(map || {}).filter(cid => names.includes(map[cid]))

    if (cids.length) await Database.deleteObjectFields(groupMapKey, cids)
  })
}
