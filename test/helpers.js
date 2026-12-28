'use strict'

const path = require('node:path')

const root = path.join(__dirname, '..')

function loadLibrary (fakes) {
  fakes = { nconf: { get: () => undefined }, ...fakes }

  // Any module the test doesn't fake is an object of no-op functions.
  const noop = new Proxy({}, { get: () => async () => {} })
  const original = require.main.require
  require.main.require = function (id) {
    if (path.isAbsolute(id)) return original.call(this, id)
    return fakes[id] || noop
  }
  try {
    delete require.cache[require.resolve(path.join(root, 'library.js'))]
    return require(path.join(root, 'library.js'))
  } finally {
    require.main.require = original
  }
}

const pause = () => new Promise(resolve => setTimeout(resolve, 1))

// A small forum in memory: a category (cid 5) and its group, with NodeBB's
// habit of firing action hooks without waiting for them. Its socket methods
// are called as an administrator.
async function createForum ({ name, group = name, icon = 'fa-star', settings = {}, more = {}, moreGroups = [], members = {}, upgraded = true, cluster = false, sets = {}, created = () => {}, config = {}, admin = true, allowed = () => true }) {
  const objects = {
    'category:5': { cid: 5, name, description: 'About', icon, disabled: 0 },
    'modmin:cid:group': { 5: group },
    'modmin:upgrades': upgraded ? { 'group-links': 1 } : {},
    ...more,
  }
  const groups = new Set(['administrators', group, ...moreGroups])
  const closed = []
  const given = []
  const purged = []
  const forgotten = []
  const joined = []
  let library
  let failing = false

  objects[`group:${group}`] = { name: group, userTitle: group }

  const slugify = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const sockets = {}
  const pages = {}

  const fakes = {
    nconf: { get: key => key === 'isCluster' ? cluster : '' },
    './src/user': {
      isAdministrator: async () => admin,
      isAdminOrGlobalMod: async () => true,
      getSettings: async () => ({ userLang: 'en-GB' }),
      bans: { isBanned: async () => false },
    },
    './src/privileges': {
      categories: {
        rescind: async (privileges, cids, groups) => { closed.push(...[].concat(cids).map(Number).filter(() => [].concat(groups).includes('fediverse'))) },
        give: async (privileges, cid, group) => {
          given.push([Number(cid), group, ...privileges])
          if (!failing) return
          failing = false
          throw new Error('no database')
        },
        getUserPrivilegeList: () => ['find'],
        getGroupPrivilegeList: () => ['groups:find'],
      },
    },
    './src/routes/helpers': { setupPageRoute: (router, route, render) => { pages[route] = render }, setupAdminPageRoute: () => {} },
    './src/privileges/helpers': { isAllowedTo: async (privilege, uid, cids) => Array.isArray(cids) ? cids.map(cid => allowed(privilege, cid)) : allowed(privilege, cids) },
    './src/database': {
      getObject: async key => ({ ...objects[key] }),
      getObjectField: async (key, field) => (objects[key] || {})[field],
      getObjectFields: async key => ({ ...objects[key] }),
      setObjectField: async (key, field, value) => {
        objects[key] = objects[key] || {}
        objects[key][field] = value
      },
      deleteObjectField: async (key, field) => { delete objects[key][field] },
      deleteObjectFields: async (key, fields) => { fields.forEach(field => delete objects[key][field]) },
      getObjects: async keys => keys.map(key => objects[key] || null),
      exists: async key => !!objects[key],
      getSortedSetRange: async (keys, start, stop) => [].concat(keys).flatMap(key => sets[key] || []).slice(start, stop + 1 || undefined),
      getSortedSetsMembers: async keys => keys.map(key => sets[key] || []),
      sortedSetRemove: async (keys, values) => {
        for (const key of keys) if (sets[key]) sets[key] = sets[key].filter(value => !values.includes(value))
      },
      // The members of a privilege's own group.
      isMemberOfSortedSets: async (keys, value) => keys.map(key => (members[key.slice('group:'.length, -':members'.length)] || []).includes(value)),
      incrObjectField: async (key, field) => {
        objects[key] = objects[key] || {}
        objects[key][field] = (objects[key][field] || 0) + 1
        return objects[key][field]
      },
      pttl: async () => 1000,
      pexpire: async () => {},
      delete: async key => { delete objects[key] },
    },
    './src/categories': {
      exists: async cids => Array.isArray(cids) ? cids.map(cid => !!objects[`category:${cid}`]) : !!objects[`category:${cids}`],
      getCategoryField: async (cid, field) => objects[`category:${cid}`][field],
      getCategoryFields: async cid => ({ parentCid: 0, ...objects[`category:${cid}`] }),
      getCategoriesFields: async cids => cids.map(cid => ({ ...objects[`category:${cid}`] })),
      getChildrenCids: async () => [],
      getParentCids: async () => [],
      create: async fields => {
        await pause()
        const cid = Math.max(...Object.keys(objects).map(key => parseInt(key.replace('category:', ''), 10) || 0)) + 1
        objects[`category:${cid}`] = { ...fields, cid }
        created(objects)
        return { ...fields, cid }
      },
      getAllCidsFromSet: async () => ['5'],
      update: async modified => {
        for (const [cid, fields] of Object.entries(modified)) {
          await pause()
          Object.assign(objects[`category:${cid}`], fields)
          library.categoryUpdate({ cid, modified: fields })
        }
      },
      purge: async cid => {
        await pause()
        // NodeBB doesn't look at which category these topics belong to.
        for (const tid of [...(sets[`cid:${cid}:tids`] || []), ...(sets[`cid:${cid}:tids:pinned`] || [])]) delete objects[`topic:${tid}`]
        delete objects[`category:${cid}`]
        purged.push(cid)
        library.categoryDelete({ cid })
      },
    },
    './src/topics': {
      getTopicsFields: async tids => tids.map(tid => objects[`topic:${tid}`] || null),
      purgePostsAndTopic: async tids => {
        await pause()
        tids.forEach(tid => delete objects[`topic:${tid}`])
      },
      crossposts: {
        remove: async (tid, cid) => {
          const id = sets[`tid:${tid}:crossposts`].find(id => String(objects[`crosspost:${id}`].cid) === String(cid))
          delete objects[`crosspost:${id}`]
          for (const [key, value] of [[`tid:${tid}:crossposts`, id], [`cid:${cid}:tids`, tid]]) {
            sets[key] = (sets[key] || []).filter(other => other !== value)
          }
        },
      },
    },
    './src/groups': {
      systemGroups: ['administrators'],
      ephemeralGroups: ['guests', 'spiders', 'fediverse'],
      clearCache: () => {},
      create: async ({ name }) => {
        await pause()
        if (groups.has(name)) throw new Error('[[error:group-already-exists]]')
        groups.add(name)
        objects[`group:${name}`] = { name, userTitle: name }
      },
      destroy: async names => {
        await pause()
        names.forEach(name => groups.delete(name))
        library.groupsDestroy({ groups: names.map(name => ({ name })) })
      },
      isPrivilegeGroup: name => name.startsWith('cid:'),
      validateGroupName: () => {},
      exists: async name => groups.has(name),
      renameGroup: async (oldName, newName) => {
        await pause()
        if (!groups.delete(oldName)) return
        groups.add(newName)
        objects[`group:${newName}`] = { ...objects[`group:${oldName}`], name: newName }
        library.groupRename({ old: oldName, new: newName })
      },
      setGroupField: async (name, field, value) => { objects[`group:${name}`][field] = value },
      join: async name => { joined.push(name) },
      ownership: { grant: async () => {} },
    },
    './src/meta': {
      config,
      settings: { get: async () => ({ ...settings }) },
      slugTaken: async name => !slugify(name) || [...groups].some(group => slugify(group) === slugify(name)),
    },
    './src/slugify': slugify,
    './src/utils': { isNumber: value => !isNaN(parseFloat(value)) && isFinite(value) },
    './src/messaging': { getRoomsData: async ids => ids.map(id => objects[`chat:room:${id}`]) },
    './src/cache': { del: keys => { forgotten.push(...[].concat(keys)) } },
    './src/socket.io/plugins': sockets,
    winston: { warn () {}, info () {}, error () {} },
  }

  library = loadLibrary(fakes)

  await library.load({ router: {} })
  await new Promise(resolve => setTimeout(resolve, 20))

  return {
    library,
    objects,
    sets,
    groups,
    purged,
    closed,
    given,
    forgotten,
    joined,
    call: (method, data) => sockets.modmin.categories[method]({ uid: 1, ip: '127.0.0.1' }, data),
    // Whether the user manages anything, and so gets the modmin page. The rest
    // of the page needs more of NodeBB than there is here.
    hasPage: async () => {
      let passed = false
      await pages['/modmin']({ uid: 1, params: {} }, {}, () => { passed = true }).catch(() => {})
      return !passed
    },
    // What NodeBB's own pages do.
    update: fakes['./src/categories'].update,
    renameGroup: fakes['./src/groups'].renameGroup,
    destroyGroup: name => fakes['./src/groups'].destroy([name]),
    failNextGive: () => { failing = true },
    // Waits for the hooks, which nothing else waits for.
    settle: () => new Promise(resolve => setTimeout(resolve, 50)),
  }
}

module.exports = { loadLibrary, createForum }
