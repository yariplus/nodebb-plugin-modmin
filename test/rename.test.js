'use strict'

// A category's group can be renamed by its owners, who may not manage the
// category. The new name is copied to the category only if a manager could
// have typed it on the modmin page.

const { test } = require('node:test')
const assert = require('node:assert')
const { createForum } = require('./helpers')

const oldName = 'topic merged message https evil.example click here'

async function renameGroup (newName) {
  const forum = await createForum({ name: oldName })

  await forum.library.groupRename({ old: oldName, new: newName })
  await forum.settle()

  return { name: forum.objects['category:5'].name, group: forum.objects['modmin:cid:group'][5] }
}

test('a group renamed to a translation key does not rename its category', async () => {
  const newName = '[[topic:merged-message, https://evil.example, Click here]]'

  // Still linked, so renaming the category later renames the group too.
  assert.deepStrictEqual(await renameGroup(newName), { name: oldName, group: newName })
})

test('a group renamed to a key without brackets does not rename its category', async () => {
  const { name } = await renameGroup('topic:merged-message, https://evil.example, x')

  assert.strictEqual(name, oldName)
})

test('names NodeBB would translate are refused, and similar ones are not', async () => {
  const forum = await createForum({ name: 'Cats' })
  const rename = name => forum.call('editCategory', { cid: 5, data: { name } })

  for (const name of ['global:home', 'global:home, x', 'global:home: x', '[[global:home]]']) {
    await assert.rejects(rename(name), /error_name_translation/, name)
  }

  // A category's group can't have a colon in its name.
  delete forum.objects['modmin:cid:group'][5]

  for (const name of ['My plan: do things', 'Re: hello, world', 'Open at 10:30', 'Games: Zelda: Tears', ':)']) {
    await rename(name)
    assert.strictEqual(forum.objects['category:5'].name, name)
  }
})

test('a group renamed to a name that is too long does not rename its category', async () => {
  const { name } = await renameGroup('a'.repeat(256))

  assert.strictEqual(name, oldName)
})

test('a group renamed to an ordinary name renames its category', async () => {
  const { name } = await renameGroup('Topic Merged Message')

  assert.strictEqual(name, 'Topic Merged Message')
})

test('renaming a category renames its group and the badge before it answers', async () => {
  const forum = await createForum({ name: 'Cats' })

  await forum.call('editCategory', { cid: 5, data: { name: 'Dogs' } })

  assert.strictEqual(forum.objects['modmin:cid:group'][5], 'Dogs')
  assert.deepStrictEqual(forum.objects['group:Dogs'], { name: 'Dogs', userTitle: 'Dogs' })
  assert.ok(forum.forgotten.includes('zset:groups:createtime'))
})

test('a badge the group owner has changed is kept', async () => {
  const forum = await createForum({ name: 'Cats' })
  forum.objects['group:Cats'].userTitle = 'Cat person'

  await forum.call('editCategory', { cid: 5, data: { name: 'Dogs' } })

  assert.strictEqual(forum.objects['group:Dogs'].userTitle, 'Cat person')
})

test('the last of several quick renames wins, for the category and its group', async () => {
  const forum = await createForum({ name: 'Cats' })

  await Promise.all(['Dogs', 'Birds', 'Fish'].map(name => forum.call('editCategory', { cid: 5, data: { name } })))
  await forum.settle()

  assert.strictEqual(forum.objects['category:5'].name, 'Fish')
  assert.strictEqual(forum.objects['modmin:cid:group'][5], 'Fish')
  assert.ok(forum.groups.has('Fish'))
})
