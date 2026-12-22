'use strict'

const { test } = require('node:test')
const assert = require('node:assert')
const { createForum } = require('./helpers')

test('only the values that change are checked', async () => {
  // An administrator renamed the category to a name another group has, so its
  // own group kept the old one. It also has no icon, which NodeBB calls ''.
  const forum = await createForum({ name: 'News', group: 'Old news', icon: '' })
  forum.groups.add('News')

  await forum.call('editCategory', { cid: 5, data: { name: 'News', icon: '', color: '#123456' } })

  assert.strictEqual(forum.objects['category:5'].color, '#123456')
})

test('a category linked to a system group does not make anyone its owner', async () => {
  const forum = await createForum({ name: 'administrators' })
  forum.objects['category:5'].name = 'Free name'

  await forum.call('addGroup', { cid: 5 }).catch(() => {})

  assert.deepStrictEqual(forum.joined, [])
})

test('a category is purged once when delete is pressed twice', async () => {
  const forum = await createForum({ name: 'Cats', settings: { 'delete-or-disable': 'on' } })

  const results = await Promise.allSettled([1, 2].map(() => forum.call('deleteCategory', { cid: 5, purge: true })))

  assert.deepStrictEqual(forum.purged, [5])
  assert.deepStrictEqual(results.map(result => result.status).sort(), ['fulfilled', 'rejected'])
})

test('a category is not purged when the page said it would be disabled', async () => {
  const forum = await createForum({ name: 'Cats', settings: { 'delete-or-disable': 'on' } })

  await assert.rejects(forum.call('deleteCategory', { cid: 5, purge: false }), /error_delete_changed/)

  assert.deepStrictEqual(forum.purged, [])
})

test('the approval notification is offered to administrators only', async () => {
  const { library } = await createForum({ name: 'Cats' })
  const types = async privilegedTypes => (await library.notificationTypes({ types: [], privilegedTypes })).privilegedTypes

  assert.deepStrictEqual(await types([]), [])
  assert.ok((await types(['notificationType_new-register'])).includes('notificationType_modmin-new-category'))
})
