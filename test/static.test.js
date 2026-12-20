'use strict'

// Checks that need no running NodeBB: the plugin files parse, plugin.json
// points at files and hook methods that exist, and every translation key the
// plugin uses is defined in each language.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const pluginJson = JSON.parse(read('plugin.json'))

function walk (dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(file) : [file]
  })
}

// A stand-in for NodeBB's modules: any property is another stand-in, and
// calling one returns one, so library.js can load outside NodeBB.
function stub () {
  return new Proxy(function () {}, {
    get: (target, prop) => prop === Symbol.toPrimitive ? () => '' : stub(),
    apply: () => stub()
  })
}

test('JavaScript files parse', () => {
  const files = ['library.js', ...walk('public/js').filter(f => f.endsWith('.js'))]
  for (const file of files) {
    execFileSync(process.execPath, ['--check', path.join(root, file)])
  }
})

test('plugin.json points at files that exist', () => {
  const files = [
    pluginJson.library,
    ...pluginJson.scss,
    ...Object.values(pluginJson.modules),
    pluginJson.templates,
    path.join(pluginJson.languages, pluginJson.defaultLang)
  ]
  for (const file of files) {
    assert.ok(fs.existsSync(path.join(root, file)), `${file} is missing`)
  }
})

test('every hook in plugin.json has a method in library.js', () => {
  // Under node --test this file is require.main, so its own require() also
  // goes through require.main.require: stub everything but the plugin itself.
  const original = require.main.require
  require.main.require = function (id) {
    return !path.isAbsolute(id) ? stub() : original.call(this, id)
  }
  let library
  try {
    library = require(path.join(root, pluginJson.library))
  } finally {
    require.main.require = original
  }
  for (const { hook, method } of pluginJson.hooks) {
    assert.strictEqual(typeof library[method], 'function', `${hook} -> ${method} is not exported`)
  }
})

const languageDir = path.join(root, pluginJson.languages)
const languages = fs.readdirSync(languageDir)

test('language files are valid JSON objects of strings', () => {
  for (const lang of languages) {
    for (const file of fs.readdirSync(path.join(languageDir, lang))) {
      const data = JSON.parse(fs.readFileSync(path.join(languageDir, lang, file), 'utf8'))
      for (const [key, value] of Object.entries(data)) {
        assert.strictEqual(typeof value, 'string', `${lang}/${file}: ${key} is not a string`)
      }
    }
  }
})

test('every translation key used is defined in every language', () => {
  const sources = ['library.js', ...walk('public/js'), ...walk('public/templates')]
  const used = new Set()
  const pattern = /(?:\[\[|tx\(['"])(modmin|notifications):([\w.-]+)/g
  for (const file of sources) {
    for (const [, ns, key] of read(file).matchAll(pattern)) used.add(`${ns}:${key}`)
  }
  assert.ok(used.size > 0, 'found no translation keys')

  for (const lang of languages) {
    const missing = []
    for (const id of used) {
      const [ns, key] = id.split(':')
      const file = path.join(languageDir, lang, `${ns}.json`)
      const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
      if (!(key in data)) missing.push(id)
    }
    assert.deepStrictEqual(missing, [], `${lang} is missing keys`)
  }
})
