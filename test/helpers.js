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

module.exports = { loadLibrary }
