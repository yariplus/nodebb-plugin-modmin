// NodeBB Plugin Modmin

'use strict'

const User = require.main.require('./src/user')
const Privileges = require.main.require('./src/privileges')
const PrivilegeHelpers = require.main.require('./src/privileges/helpers')
const Categories = require.main.require('./src/categories')
const Database = require.main.require('./src/database')
const Groups = require.main.require('./src/groups')
const Events = require.main.require('./src/events')
const Notifications = require.main.require('./src/notifications')
const Settings = require.main.require('./src/settings')
const SocketPlugins = require.main.require('./src/socket.io/plugins')
const SocketAdmin = require.main.require('./src/socket.io/admin')
const routeHelpers = require.main.require('./src/routes/helpers')
const translator = require.main.require('./src/translator')
const winston = require.main.require('winston')
const nconf = require.main.require('nconf')
const Meta = require.main.require('./src/meta')

// The privileges this plugin adds, for categories and globally.
const ownPrivileges = [
  ['modmin', '[[modmin:privilege_manage]]'],
  ['assigngroups', '[[modmin:privilege_assign_groups]]'],
  ['deletecategories', '[[modmin:privilege_delete]]'],
]

// Managers can always hand these out. Everything else is opt-in on the settings page.
const alwaysEditable = ['moderate', 'modmin']

// Only admins can grant this one, whatever the settings say.
const adminOnly = ['assigngroups', 'groups:assigngroups']

// What the group assigned to a category is given.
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

const defaultGroups = ['registered-users', 'guests', 'spiders']

// The only category fields a manager can set.
const categoryFields = ['name', 'description', 'color', 'bgColor', 'icon']

// Maps a cid to the name of the group that was created for it.
const groupMapKey = 'modmin:cid:group'

let settings

exports.load = async function ({ router }) {
  settings = new Settings('modmin', '1.0.0', {}, () => {})

  SocketAdmin.settings.syncModmin = function () {
    settings.sync()
  }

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

exports.addPrivileges = async function (data) {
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

// Renames started here, so the two hooks below do not answer each other.
const renaming = new Set()

// Keep the assigned group's name in step with the category's name.
exports.categoryUpdate = async function ({ cid, modified }) {
  if (!modified || !modified.name || renaming.has(String(cid))) return

  renaming.add(String(cid))

  try {
    const group = await Database.getObjectField(groupMapKey, String(cid))
    if (!group || group === modified.name) return

    // If the rename fails, for example because the name is taken, the category
    // stays tied to its group under the old name.
    await Groups.renameGroup(group, modified.name)
    await Database.setObjectField(groupMapKey, String(cid), modified.name)
  } catch (err) {
    winston.error(`[modmin] Could not rename the group assigned to category ${cid}: ${err.message}`)
  } finally {
    renaming.delete(String(cid))
  }
}

// Keep the category's name in step with its assigned group's name.
exports.groupRename = async function (data) {
  let cid

  try {
    const map = await Database.getObject(groupMapKey)
    if (!map) return

    cid = Object.keys(map).find(cid => map[cid] === data.old)
    if (!cid || renaming.has(cid)) return

    renaming.add(cid)

    await Database.setObjectField(groupMapKey, cid, data.new)
    await Categories.update({ [cid]: { name: data.new } })
  } catch (err) {
    winston.error(`[modmin] Could not rename the category assigned to group ${data.old}: ${err.message}`)
  } finally {
    if (cid) renaming.delete(cid)
  }
}

// Forget the tie between a category and its group when either one is deleted,
// so a later group of the same name is not mistaken for the category's own.
exports.categoryDelete = async function ({ cid }) {
  await Database.deleteObjectField(groupMapKey, String(cid))
}

exports.groupsDestroy = async function ({ groups }) {
  const map = await Database.getObject(groupMapKey)
  if (!map) return

  const names = groups.map(group => group && group.name)
  const cids = Object.keys(map).filter(cid => names.includes(map[cid]))

  if (cids.length) await Database.deleteObjectFields(groupMapKey, cids)
}

// Pages

async function render (req, res, next) {
  const uid = req.uid
  const isAdmin = await User.isAdministrator(uid)

  // 0 stands for the global page, where top-level categories are created.
  let cids = [0].concat((await Categories.getAllCidsFromSet('categories:cid')).map(cid => parseInt(cid, 10)))

  if (!isAdmin) {
    const allowed = uid > 0 ? await PrivilegeHelpers.isAllowedTo('modmin', uid, cids) : []
    cids = cids.filter((cid, index) => allowed[index])
  }

  if (!cids.length) return next()

  let cid = parseInt(req.params.cid, 10) || 0
  if (!cids.includes(cid)) cid = cids[0]

  const [isGroupAssigner, canDelete, categoriesData] = await Promise.all([
    isAdminOr('assigngroups', cid, uid),
    isAdminOr('deletecategories', cid, uid),
    Categories.getCategoriesData(cids.filter(cid => cid > 0)),
  ])

  const categories = Categories.buildForSelectCategories(
    Categories.getTree(categoriesData.filter(Boolean)), ['disabled']
  ).map(category => ({
    cid: category.cid,
    name: category.name,
    level: category.level,
    disabled: !!category.disabled,
    selected: category.cid === cid,
  }))

  const data = {
    title: await translator.translate('[[modmin:title]]'),
    cid,
    isGlobal: cid === 0,
    hasGlobal: cids.includes(0),
    categories,
    isGroupAssigner,
    canDelete,
    canManageGroups: !!settings.get('manage-groups'),
    showOwner: isGroupAssigner || !settings.get('force-owner'),
    deletePurges: !!settings.get('delete-or-disable'),
  }

  if (cid) {
    data.category = categoriesData.find(category => category && category.cid === cid)
    data.privileges = await getPrivilegeTable(cid, isAdmin, data.canManageGroups, getLanguage(res, 'userLang'))
    data.hasChildren = (await Categories.getChildrenCids(cid)).length > 0
  }

  res.render('modmin/category', data)
}

async function renderConfig (req, res) {
  const translated = await getCategoryLabels(getLanguage(res, 'acpLang'))

  const labels = Privileges.categories.getUserPrivilegeList()
    .map((privilege, index) => ({ privilege, label: translated[index] }))
    .filter(({ privilege }) => !alwaysEditable.includes(privilege) && !adminOnly.includes(privilege))

  res.render('admin/plugins/modmin', {
    title: 'Modmin',
    modminUrl: `${nconf.get('relative_path')}/modmin`,
    privilegesUrl: `${nconf.get('relative_path')}/admin/manage/privileges`,
    userPrivileges: labels,
    groupPrivileges: labels.map(({ privilege, label }) => ({ privilege: `groups:${privilege}`, label })),
  })
}

function getLanguage (res, field) {
  return (res.locals.config && res.locals.config[field]) || undefined
}

// The names of the category privileges, in the order of the privilege list.
// They are translated here because the forum's own pages do not load the
// admin language files the core names live in.
async function getCategoryLabels (language) {
  const list = Privileges.categories.getUserPrivilegeList()

  return await Promise.all(list.map(privilege => {
    const own = ownPrivileges.find(([name]) => name === privilege)
    const label = own ? own[1] : `[[admin/manage/privileges:${coreLabelKeys[privilege] || privilege}]]`

    return translator.translate(label, language)
  }))
}

// Language keys of the core category privileges, for the column headers.
const coreLabelKeys = {
  find: 'find-category',
  read: 'access-category',
  'topics:read': 'access-topics',
  'topics:create': 'create-topics',
  'topics:reply': 'reply-to-topics',
  'topics:crosspost': 'crosspost-topics',
  'topics:schedule': 'schedule-topics',
  'topics:tag': 'tag-topics',
  'posts:edit': 'edit-posts',
  'posts:history': 'view-edit-history',
  'posts:delete': 'delete-posts',
  'posts:upvote': 'upvote-posts',
  'posts:downvote': 'downvote-posts',
  'topics:delete': 'delete-topics',
  'posts:view_deleted': 'view-deleted',
  purge: 'purge',
  moderate: 'moderate',
}

// Privileges

// Can this privilege be changed from the modmin page?
function isEditable (privilege, isAdmin) {
  if (adminOnly.includes(privilege)) return isAdmin
  if (alwaysEditable.includes(privilege)) return true
  return !!settings.get(privilege)
}

// The rows and columns of the privilege table, limited to what the viewer can change.
async function getPrivilegeTable (cid, isAdmin, withGroups, language) {
  const list = await Privileges.categories.list(cid)
  const labels = await getCategoryLabels(language)

  const build = (keys, members, idField) => {
    const columns = keys
      .map((privilege, index) => ({ privilege, label: labels[index] }))
      .filter(({ privilege }) => isEditable(privilege, isAdmin))

    const rows = members.map(member => ({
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
      states: columns.map(({ privilege }) => ({ privilege, state: !!member.privileges[privilege] })),
    }))

    return { columns, rows }
  }

  return {
    users: build(list.keys.users, list.users, 'uid'),
    groups: withGroups ? build(list.keys.groups, list.groups, 'name') : null,
  }
}

async function isAdminOr (privilege, cid, uid) {
  if (!(uid > 0)) return false

  const [isAdmin, isAllowed] = await Promise.all([
    User.isAdministrator(uid),
    PrivilegeHelpers.isAllowedTo(privilege, uid, [parseInt(cid, 10) || 0]),
  ])

  return isAdmin || isAllowed[0]
}

function notAuthorized () {
  return new Error('[[error:no-privileges]]')
}

function invalidData () {
  return new Error('[[error:invalid-data]]')
}

// A cid of 0 means the global page.
function parseCid (cid) {
  const parsed = parseInt(cid, 10)
  if (String(parsed) !== String(cid) || parsed < 0) throw invalidData()
  return parsed
}

async function requireCategory (cid) {
  if (!cid || !await Categories.exists(cid)) throw invalidData()
}

// Wraps a socket method so only an admin or a manager of data.cid can call it.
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
  const isAdmin = await User.isAdministrator(uid)

  // Global privileges are not managed here.
  await requireCategory(cid)

  const privileges = Array.isArray(privilege) ? privilege : [privilege]
  const isGroup = privileges.every(privilege => typeof privilege === 'string' && privilege.startsWith('groups:'))
  const isUser = privileges.every(privilege => typeof privilege === 'string' && !privilege.startsWith('groups:'))

  if (!privileges.length || (!isGroup && !isUser)) throw invalidData()

  const known = isGroup ? Privileges.categories.getGroupPrivilegeList() : Privileges.categories.getUserPrivilegeList()
  if (!privileges.every(privilege => known.includes(privilege))) throw invalidData()
  if (!privileges.every(privilege => isEditable(privilege, isAdmin))) throw notAuthorized()

  if (isGroup) {
    if (!settings.get('manage-groups')) throw notAuthorized()

    member = String(member)
    if (Groups.isPrivilegeGroup(member) || !await Groups.exists(member)) throw invalidData()
  } else {
    member = parseInt(member, 10)
    if (!(member > 0) || !await User.exists(member)) throw invalidData()

    if (!set && member === uid && privileges.includes('modmin')) throw new Error('[[modmin:error_revoke_self]]')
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

// The privileges a manager may copy between categories: the ones they could set by hand.
function getCopyablePrivileges (isAdmin) {
  let privileges = Privileges.categories.getUserPrivilegeList()

  if (settings.get('manage-groups')) privileges = privileges.concat(Privileges.categories.getGroupPrivilegeList())

  return privileges.filter(privilege => isEditable(privilege, isAdmin))
}

// Makes the listed privileges of toCid match fromCid, for every user and group that holds any of them.
async function copyPrivileges (fromCid, toCid, privileges, uid) {
  const sets = [fromCid, toCid].flatMap(cid => privileges.map(privilege => `cid:${cid}:privileges:${privilege}`))
  const members = await Groups.getMembersOfGroups(sets)
  const from = members.slice(0, privileges.length)
  const to = members.slice(privileges.length)

  for (let i = 0; i < privileges.length; i++) {
    const privilege = privileges[i]
    const give = from[i].filter(member => !to[i].includes(member))

    // A manager keeps their own Manage privilege on the target.
    const rescind = to[i].filter(member => !from[i].includes(member))
      .filter(member => !(privilege === 'modmin' && parseInt(member, 10) === uid))

    if (give.length) await Privileges.categories.give([privilege], toCid, give)
    if (rescind.length) await Privileges.categories.rescind([privilege], toCid, rescind)
  }
}

async function copyPrivilegesToChildren (socket, { cid }) {
  const uid = socket.uid
  const isAdmin = await User.isAdministrator(uid)
  const privileges = getCopyablePrivileges(isAdmin)

  await requireCategory(cid)

  // Children the user does not manage are skipped.
  for (const childCid of await Categories.getChildrenCids(cid)) {
    if (!await isAdminOr('modmin', childCid, uid)) continue

    await copyPrivileges(cid, parseInt(childCid, 10), privileges, uid)
  }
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

  await copyPrivileges(fromCid, toCid, getCopyablePrivileges(await User.isAdministrator(uid)), uid)
}

function pickCategoryFields (data) {
  const fields = {}

  if (!data || typeof data !== 'object') throw invalidData()

  categoryFields.forEach(field => {
    if (typeof data[field] === 'string') fields[field] = data[field].trim()
  })

  if (fields.hasOwnProperty('name') && !fields.name) throw new Error('[[modmin:error_name]]')

  return fields
}

// Resolves the owner typed into the dialog. An empty value means the creator.
async function getOwner (owner, uid, mayChoose) {
  if (!mayChoose || owner === undefined || owner === null || owner === '') return uid

  const ownerUid = await User.getUidByUsername(String(owner))
  if (!ownerUid) throw new Error('[[modmin:invalid_owner]]')

  return ownerUid
}

async function giveManagement (cid, uids) {
  await Privileges.categories.give(['modmin', 'moderate', 'deletecategories'], cid, [...new Set(uids)])
}

// Creates the group for a new category. NodeBB keeps user, group and category
// names apart, so the group has to exist before a category of the same name does.
// Returns a function that removes the group again if the category cannot be made.
async function createGroup ({ name, ownerUid, userTitleEnabled }) {
  if (await Meta.slugTaken(name)) throw new Error('[[modmin:group_exists]]')

  await Groups.create({ name, ownerUid, userTitleEnabled: userTitleEnabled ? 1 : 0 })

  return () => Groups.destroy([name])
}

// Ties a group to a category and gives it the usual member privileges.
async function assignGroup ({ cid, name, rescindDefaults }) {
  await Privileges.categories.give(assignedGroupPrivileges, cid, name)
  if (rescindDefaults) await Privileges.categories.rescind(assignedGroupPrivileges, cid, defaultGroups)
  await Database.setObjectField(groupMapKey, String(cid), name)
}

// Creates a category, and before it the group of the same name if one is wanted.
async function createCategory (fields, group) {
  const undoGroup = group ? await createGroup({ name: fields.name, ...group }) : null

  try {
    return await Categories.create(fields)
  } catch (err) {
    if (undoGroup) await undoGroup()
    throw err
  }
}

async function addCategory (socket, data) {
  const uid = socket.uid

  // Top-level categories are created from the global page.
  if (data.cid !== 0) throw invalidData()

  const fields = pickCategoryFields(data.data)
  if (!fields.name) throw new Error('[[modmin:error_name]]')

  const [isGroupAssigner, isAdminOrGlobalMod] = await Promise.all([
    isAdminOr('assigngroups', 0, uid),
    User.isAdminOrGlobalMod(uid),
  ])

  // Group assigners choose for themselves. For everyone else the settings decide.
  const withGroup = isGroupAssigner ? !!data.group : !!settings.get('force-group')
  const userTitleEnabled = isGroupAssigner ? !!data.userTitleEnabled : !!settings.get('force-group-title')
  const owner = await getOwner(data.owner, uid, isGroupAssigner || !settings.get('force-owner'))
  const disable = !isAdminOrGlobalMod && !!settings.get('disable-on-creation')

  const category = await createCategory(
    { ...fields, disabled: disable ? 1 : 0 },
    withGroup ? { ownerUid: owner, userTitleEnabled } : null
  )

  await giveManagement(category.cid, [uid, owner])

  if (withGroup) {
    await assignGroup({ cid: category.cid, name: fields.name, rescindDefaults: !!settings.get('rescind-defaults') })
  }

  if (disable) {
    const notification = await Notifications.create({
      type: 'post-queue',
      bodyShort: `[[modmin:new_category, ${category.name}, ${category.cid}]]`,
      nid: `modmin:new_category:${category.cid}`,
      path: `/admin/manage/categories/${category.cid}`,
      mergeId: 'modmin:new_category',
    })

    await Notifications.pushGroup(notification, 'administrators')
  }

  return { cid: category.cid, disabled: disable }
}

async function addSubcategory (socket, data) {
  const uid = socket.uid
  const cid = data.cid

  await requireCategory(cid)

  const fields = pickCategoryFields(data.data)
  if (!fields.name) throw new Error('[[modmin:error_name]]')

  const isGroupAssigner = await isAdminOr('assigngroups', cid, uid)
  const withGroup = isGroupAssigner && !!data.group
  const owner = await getOwner(data.owner, uid, isGroupAssigner || !settings.get('force-owner'))

  const category = await createCategory(
    { ...fields, parentCid: cid },
    withGroup ? { ownerUid: owner, userTitleEnabled: !!data.userTitleEnabled } : null
  )

  // Start from the parent's privileges.
  await Categories.copyPrivilegesFrom(cid, category.cid)
  await giveManagement(category.cid, [uid, owner])

  if (withGroup) {
    await assignGroup({ cid: category.cid, name: fields.name, rescindDefaults: true })
  }

  return { cid: category.cid }
}

async function editCategory (socket, data) {
  await requireCategory(data.cid)

  await Categories.update({ [data.cid]: pickCategoryFields(data.data) })
}

// Makes the caller an owner of the category's group, creating the group if there is none.
async function addGroup (socket, { cid }) {
  const uid = socket.uid

  await requireCategory(cid)

  if (!await isAdminOr('assigngroups', cid, uid)) throw notAuthorized()

  const assigned = await Database.getObjectField(groupMapKey, String(cid))

  if (assigned && await Groups.exists(assigned)) {
    await Groups.join(assigned, uid)
    await Groups.ownership.grant(uid, assigned)
    return
  }

  // The category has no group yet. One named after it can only be made if the
  // name is free: an unrelated group of that name is never taken over, and
  // NodeBB reserves a category's own handle.
  const name = await Categories.getCategoryField(cid, 'name')

  if (await Groups.exists(name)) throw new Error('[[modmin:group_exists]]')
  if (await Meta.slugTaken(name)) throw new Error('[[modmin:group_name_reserved]]')

  await Groups.create({ name, ownerUid: uid })
  await assignGroup({ cid, name, rescindDefaults: true })
}

async function deleteCategory (socket, { cid }) {
  const uid = socket.uid

  await requireCategory(cid)

  if (!await isAdminOr('deletecategories', cid, uid)) throw notAuthorized()

  if (!settings.get('delete-or-disable')) {
    await Categories.update({ [cid]: { disabled: 1 } })

    // The category leaves the user's list, as it would have if it were deleted.
    await Privileges.categories.rescind(['modmin'], cid, uid)

    return { purged: false }
  }

  const name = await Categories.getCategoryField(cid, 'name')

  await Events.log({ type: 'category-purge', uid, ip: socket.ip, cid, name })
  await Categories.purge(cid, uid)

  return { purged: true }
}
