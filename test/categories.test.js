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

test('topics crossposted into a category survive when it is purged', async () => {
  const forum = await createForum({
    name: 'Cats',
    settings: { 'delete-or-disable': 'on' },
    more: {
      'topic:1': { tid: 1, cid: 5 },
      'topic:2': { tid: 2, cid: 5 },
      'topic:3': { tid: 3, cid: 6 },
      'topic:4': { tid: 4, cid: 6 },
      'topic:5': { tid: 5, cid: 6 },
      'crosspost:a': { tid: 3, cid: '5', uid: 1 },
      'crosspost:b': { tid: 3, cid: '7', uid: 1 },
    },
    // Topic 4 has no record of its crosspost.
    sets: { 'cid:5:tids': [1, 3], 'cid:5:tids:pinned': [2, 4], 'tid:3:crossposts': ['a', 'b'] },
  })

  const deleting = forum.call('deleteCategory', { cid: 5, purge: true })

  // One that was allowed before the category was disabled arrives late.
  await new Promise(resolve => setTimeout(resolve, 200))
  forum.objects['crosspost:c'] = { tid: 5, cid: '5', uid: 2 }
  forum.sets['tid:5:crossposts'] = ['c']
  forum.sets['cid:5:tids'] = [5]
  await deleting

  assert.deepStrictEqual(forum.purged, [5])
  assert.deepStrictEqual(Object.keys(forum.objects).filter(key => /^(topic|crosspost):/.test(key)), ['topic:3', 'topic:4', 'topic:5', 'crosspost:b'])
})

test('topics crossposted into a new category survive when making it fails', async () => {
  const forum = await createForum({
    name: 'Cats',
    more: { 'topic:1': { tid: 1, cid: 5 }, 'crosspost:a': { tid: 1, cid: '6', uid: 2 } },
    sets: { 'cid:6:tids': [1], 'tid:1:crossposts': ['a'] },
    // Someone disables the parent before the new category is finished.
    created: objects => { objects['category:5'].disabled = 1 },
  })

  await assert.rejects(forum.call('addSubcategory', { cid: 5, data: { name: 'Kittens' } }), /error_parent_disabled/)

  assert.deepStrictEqual(forum.purged, [6])
  assert.ok(forum.objects['topic:1'])
  assert.ok(!forum.objects['crosspost:a'])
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

test('a category disabled by a manager from a group leaves their list until it is enabled again', async () => {
  // The manager only has this category, through a group.
  const forum = await createForum({ name: 'Cats', admin: false, allowed: (privilege, cid) => Number(cid) === 5 })
  assert(await forum.hasPage())

  const { managesMore } = await forum.call('deleteCategory', { cid: 5, purge: false })
  assert.strictEqual(managesMore, false)
  assert.strictEqual(await forum.hasPage(), false)

  await forum.update({ 5: { disabled: 0 } })
  assert(await forum.hasPage())

  // One that an administrator disabled stays on the list.
  await forum.update({ 5: { disabled: 1 } })
  assert(await forum.hasPage())
})
