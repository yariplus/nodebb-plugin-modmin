'use strict'

// Up to 2.0.0 the settings were JSON in the `_` field. They are moved to plain
// fields once, and never again after that.

const { test } = require('node:test')
const assert = require('node:assert')
const { loadLibrary } = require('./helpers')

// Meta.settings.set as it was before NodeBB 4.17: it only adds and replaces
// fields, and ignores the argument that clears the rest.
function setup (stored) {
  let writes = 0
  const library = loadLibrary({
    './src/meta': {
      settings: {
        get: async () => ({ ...stored }),
        set: async (hash, values) => {
          writes += 1
          Object.assign(stored, values)
        },
      },
    },
    './src/socket.io/plugins': {},
    winston: { warn () {}, info () {}, error () {} },
  })
  return { start: () => library.load({ router: {} }), writes: () => writes }
}

test('settings saved with 2.0.0 are kept', async () => {
  const stored = { v: '1.0.0', _: JSON.stringify({ 'posts:edit': 1, purge: 0, 'manage-groups': true }) }

  await setup(stored).start()

  assert.strictEqual(stored['posts:edit'], 'on')
  assert.strictEqual(stored.purge, 'off')
  assert.strictEqual(stored['manage-groups'], 'on')
})

test('a restart does not bring the old settings back', async () => {
  const stored = { v: '1.0.0', _: JSON.stringify({ 'posts:edit': 1 }) }
  const { start, writes } = setup(stored)

  await start()
  stored['posts:edit'] = 'off'
  await start()

  assert.strictEqual(stored['posts:edit'], 'off')
  assert.strictEqual(writes(), 1)
})
