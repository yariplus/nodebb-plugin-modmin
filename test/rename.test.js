'use strict'

// A category's group can be renamed by its owners, who may not manage the
// category. The new name is copied to the category only if a manager could
// have typed it on the modmin page.

const { test } = require('node:test')
const assert = require('node:assert')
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

function setup () {
  const map = { 5: 'topic merged message https evil.example click here' }
  const updates = []
  const library = loadLibrary({
    './src/database': {
      getObject: async () => ({ ...map }),
      setObjectField: async (key, field, value) => { map[field] = value },
    },
    './src/categories': {
      update: async (data) => { updates.push(data) },
    },
    './src/groups': {},
    winston: { warn () {}, info () {}, error () {} },
  })
  return { library, map, updates }
}

test('a group renamed to a translation key does not rename its category', async () => {
  const { library, map, updates } = setup()

  await library.groupRename({ old: map[5], new: '[[topic:merged-message, https://evil.example, Click here]]' })

  assert.deepStrictEqual(updates, [])
  // Still linked, so renaming the category later renames the group too.
  assert.strictEqual(map[5], '[[topic:merged-message, https://evil.example, Click here]]')
})

test('a group renamed to a key without brackets does not rename its category', async () => {
  const { library, map, updates } = setup()

  await library.groupRename({ old: map[5], new: 'topic:merged-message, https://evil.example, x' })

  assert.deepStrictEqual(updates, [])
})

test('a group renamed to a name that is too long does not rename its category', async () => {
  const { library, map, updates } = setup()

  await library.groupRename({ old: map[5], new: 'a'.repeat(256) })

  assert.deepStrictEqual(updates, [])
})

test('a group renamed to an ordinary name renames its category', async () => {
  const { library, map, updates } = setup()

  await library.groupRename({ old: map[5], new: 'Topic Merged Message' })

  assert.deepStrictEqual(updates, [{ 5: { name: 'Topic Merged Message' } }])
})
