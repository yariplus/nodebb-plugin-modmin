'use strict'

const path = require('node:path')

const root = path.join(__dirname, '..')

function loadLibrary (fakes) {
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

// A small forum in memory: one category (cid 5) and its group, with NodeBB's
// habit of firing action hooks without waiting for them. Its socket methods
// are called as an administrator.
async function createForum ({ name, group = name, icon = 'fa-star', settings = {} }) {
  const objects = {
    'category:5': { cid: 5, name, description: 'About', icon, disabled: 0 },
    'modmin:cid:group': { 5: group },
  }
  const groups = new Set(['administrators', group])
  const purged = []
  const forgotten = []
  const joined = []
  let library

  objects[`group:${group}`] = { name: group, userTitle: group }

  const slugify = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const sockets = {}

  library = loadLibrary({
    './src/user': {
      isAdministrator: async () => true,
      bans: { isBanned: async () => false },
    },
    './src/privileges': { categories: { rescind: async () => {}, give: async () => {} } },
    './src/privileges/helpers': { isAllowedTo: async (privilege, uid, cids) => cids.map(() => true) },
    './src/database': {
      getObject: async key => ({ ...objects[key] }),
      getObjectField: async (key, field) => (objects[key] || {})[field],
      getObjectFields: async key => ({ ...objects[key] }),
      setObjectField: async (key, field, value) => { objects[key][field] = value },
      deleteObjectField: async (key, field) => { delete objects[key][field] },
      deleteObjectFields: async (key, fields) => { fields.forEach(field => delete objects[key][field]) },
      getSortedSetRange: async () => [],
    },
    './src/categories': {
      exists: async cid => !!objects[`category:${cid}`],
      getCategoryField: async (cid, field) => objects[`category:${cid}`][field],
      getChildrenCids: async () => [],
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
        purged.push(cid)
      },
    },
    './src/topics': { getTopicsFields: async () => [] },
    './src/groups': {
      systemGroups: ['administrators'],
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
      settings: { get: async () => ({ ...settings }) },
      slugTaken: async name => [...groups].some(group => slugify(group) === slugify(name)),
    },
    './src/slugify': slugify,
    './src/cache': { del: key => { forgotten.push(key) } },
    './src/socket.io/plugins': sockets,
    winston: { warn () {}, info () {}, error () {} },
  })

  await library.load({ router: {} })

  return {
    library,
    objects,
    groups,
    purged,
    forgotten,
    joined,
    call: (method, data) => sockets.modmin.categories[method]({ uid: 1, ip: '127.0.0.1' }, data),
    // Waits for the hooks, which nothing else waits for.
    settle: () => new Promise(resolve => setTimeout(resolve, 50)),
  }
}

module.exports = { loadLibrary, createForum }
