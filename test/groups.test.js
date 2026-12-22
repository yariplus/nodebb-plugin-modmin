'use strict'

// The links between categories and their groups.

const { test } = require('node:test')
const assert = require('node:assert')
const { createForum } = require('./helpers')

const links = forum => ({ ...forum.objects['modmin:cid:group'] })

// Two categories with a group each.
function twoCategories (options) {
  return createForum({
    name: 'Cats',
    more: {
      'category:5': { cid: 5, name: 'Cats', disabled: 0 },
      'category:6': { cid: 6, name: 'New', disabled: 0 },
      'modmin:cid:group': { 5: 'Cats', 6: 'New' },
      'group:New': { name: 'New', userTitle: 'New' },
    },
    moreGroups: ['New'],
    ...options,
  })
}

test('names NodeBB uses for something else are refused', async () => {
  for (const name of ['1', '-1', '0.5', 'spiders', 'cid:0:privileges:admin:settings', 'a/b', '???']) {
    const forum = await createForum({ name: 'Cats' })
    const before = JSON.stringify([forum.objects, [...forum.groups]])

    await assert.rejects(forum.call('editCategory', { cid: 5, data: { name } }), name)
    await assert.rejects(forum.call('addCategory', { cid: 0, group: true, data: { name } }), name)
    assert.strictEqual(JSON.stringify([forum.objects, [...forum.groups]]), before)
  }
})

test('a category without a group can be called 1984', async () => {
  const forum = await createForum({ name: 'Cats' })
  const { cid } = await forum.call('addCategory', { cid: 0, group: false, data: { name: '1984' } })

  assert.strictEqual(forum.objects[`category:${cid}`].name, '1984')
})

test('a group that already has a number for a name is left alone', async () => {
  const forum = await createForum({ name: '12' })

  await forum.call('editCategory', { cid: 5, data: { name: 'Dogs' } })
  await forum.settle()

  assert.strictEqual(forum.objects['category:5'].name, 'Dogs')
  assert.ok(forum.groups.has('12'))
})

test('a name can be used again right after another category had it', async () => {
  const forum = await twoCategories()

  // As in the admin panel, where nothing waits for the groups.
  await forum.update({ 5: { name: 'Old' } })
  await forum.update({ 6: { name: 'Cats' } })
  await forum.settle()

  assert.deepStrictEqual(links(forum), { 5: 'Old', 6: 'Cats' })
  assert.strictEqual(forum.objects['category:5'].name, 'Old')
  assert.strictEqual(forum.objects['category:6'].name, 'Cats')
})

test('two categories renamed to the same name do not both get it', async () => {
  const forum = await twoCategories()

  const results = await Promise.allSettled([5, 6].map(cid => forum.call('editCategory', { cid, data: { name: 'Pets' } })))
  await forum.settle()

  assert.deepStrictEqual(results.map(result => result.status), ['fulfilled', 'rejected'])
  assert.deepStrictEqual(links(forum), { 5: 'Pets', 6: 'New' })
  assert.strictEqual(forum.objects['category:6'].name, 'New')
})

test('two categories created with the same name do not share a group', async () => {
  const forum = await createForum({ name: 'Cats' })
  const create = () => forum.call('addCategory', { cid: 0, group: true, data: { name: 'Pets' } })

  const results = await Promise.allSettled([create(), create()])

  assert.deepStrictEqual(results.map(result => result.status), ['fulfilled', 'rejected'])
  assert.deepStrictEqual(Object.values(links(forum)), ['Cats', 'Pets'])
})

test('a group made right after the old one was deleted stays linked', async () => {
  const forum = await createForum({ name: 'Cats' })

  await forum.destroyGroup('Cats')
  await forum.call('addGroup', { cid: 5 })
  await forum.settle()

  assert.deepStrictEqual(links(forum), { 5: 'Cats' })
})

test('the badge follows when the group is renamed on its own page', async () => {
  const forum = await createForum({ name: 'Cats' })

  await forum.renameGroup('Cats', 'Dogs')
  await forum.settle()

  assert.strictEqual(forum.objects['category:5'].name, 'Dogs')
  assert.deepStrictEqual(forum.objects['group:Dogs'], { name: 'Dogs', userTitle: 'Dogs' })
})

test('nothing is left behind when creating a category fails halfway', async () => {
  const forum = await createForum({ name: 'Cats' })
  forum.failNextGive()

  await assert.rejects(forum.call('addCategory', { cid: 0, group: true, data: { name: 'Pets' } }), /no database/)
  await forum.settle()

  assert.deepStrictEqual(links(forum), { 5: 'Cats' })
  assert.deepStrictEqual(forum.purged, [6])
  assert.ok(!forum.groups.has('Pets'))
})

test('Become Group Owner does not close a category that people already use', async () => {
  for (const parentCid of [0, 4]) {
    const forum = await createForum({ name: 'Cats', settings: { 'rescind-defaults': 'on' } })
    forum.objects['category:5'].parentCid = parentCid

    await forum.destroyGroup('Cats')
    await forum.call('addGroup', { cid: 5 })

    assert.ok(forum.groups.has('Cats'))
    assert.deepStrictEqual(forum.closed, [])
  }
})

test('a new group does not get what a deleted group with its name had', async () => {
  const forum = await createForum({
    name: 'Cats',
    config: { groupsExemptFromPostQueue: ['Staff'] },
    more: { 'chat:room:1': { groups: ['Team'] }, 'chat:room:2': { groups: [] } },
    sets: { 'chat:rooms:public': [1, 2], 'groups:createtime': ['Cats', 'cid:5:privileges:groups:read'] },
  })
  const create = name => forum.call('addCategory', { cid: 0, group: true, data: { name } })

  for (const name of ['Staff', 'Team']) {
    await assert.rejects(create(name), /error_group_name_left/)
    await assert.rejects(forum.call('editCategory', { cid: 5, data: { name } }), /error_group_name_left/)
  }

  await create('Pets')
  assert.ok(forum.forgotten.includes('group:cid:5:privileges:groups:read:members'))
  assert.ok(!forum.forgotten.includes('group:Cats:members'))
})

test('links left by 1.3 that lead to the wrong group are removed', async () => {
  const forum = await twoCategories({
    upgraded: false,
    more: {
      'category:5': { cid: 5, name: 'Cats' },
      'category:6': { cid: 6, name: 'Staff' },
      'category:7': { cid: 7, name: 'Cats' },
      // 6 was renamed to the name of someone else's group, 7 shares the group
      // of 5, 8 is gone, and so is the group of 9.
      'modmin:cid:group': { 5: 'Cats', 6: 'New', 7: 'Cats', 8: 'New', 9: 'Lost' },
    },
    members: {
      'cid:5:privileges:groups:read': ['Cats', 'registered-users'],
      'cid:7:privileges:read': ['Cats'],
      'cid:9:privileges:read': ['Lost'],
    },
  })

  assert.deepStrictEqual(links(forum), { 5: 'Cats' })
})

test('categories closed by 2.0.0 are closed to other forums too', async () => {
  const members = {
    'cid:5:privileges:groups:read': ['Cats', 'fediverse'],
    'cid:6:privileges:groups:read': ['New', 'fediverse', 'registered-users'],
  }

  assert.deepStrictEqual((await twoCategories({ upgraded: false, members })).closed, [5])
  assert.deepStrictEqual((await twoCategories({ upgraded: true, members })).closed, [])
})

test('groups made by 1.3 stay linked after the repair took their old privileges away', async () => {
  assert.deepStrictEqual(links(await twoCategories({ upgraded: true })), { 5: 'Cats', 6: 'New' })
})

test('groups of 2.0.0 that can create topics can crosspost too', async () => {
  const members = { 'cid:5:privileges:groups:topics:create': ['Cats'] }

  assert.deepStrictEqual((await createForum({ name: 'Cats', members, upgraded: false })).given, [[5, 'Cats', 'groups:topics:crosspost']])
  // Later versions gave it to them, so an admin took it away.
  assert.deepStrictEqual((await createForum({ name: 'Cats', members, upgraded: true })).given, [])
})

test('a group another process is renaming during the repair stays linked', async t => {
  const { setTimeout } = globalThis
  t.mock.method(globalThis, 'setTimeout', (callback, time) => setTimeout(callback, Math.min(time, 150)))

  const forum = await createForum({
    name: 'Cats',
    cluster: true,
    upgraded: false,
    members: { 'cid:5:privileges:groups:read': ['Dogs'] },
    more: { 'modmin:cid:group': { 5: 'Cats', 8: 'Lost' } },
  })

  // NodeBB has moved the privileges, and the hook comes last.
  await forum.renameGroup('Cats', 'Dogs')
  await forum.settle()
  assert.deepStrictEqual(links(forum), { 5: 'Dogs', 8: 'Lost' })

  await new Promise(resolve => setTimeout(resolve, 400))
  assert.deepStrictEqual(links(forum), { 5: 'Dogs' })
})

test('another NodeBB process waits its turn, and deletes a category only once', async () => {
  const forum = await createForum({ name: 'Cats', cluster: true, settings: { 'delete-or-disable': 'on' } })
  forum.objects['modmin:lock:groups'] = { taken: 1 }

  const rename = forum.call('editCategory', { cid: 5, data: { name: 'Dogs' } })
  await forum.settle()
  assert.strictEqual(forum.objects['category:5'].name, 'Cats')

  delete forum.objects['modmin:lock:groups']
  await rename
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.strictEqual(forum.objects['modmin:cid:group'][5], 'Dogs')
  assert.strictEqual(forum.objects['modmin:lock:groups'], undefined)

  forum.objects['modmin:lock:purge:5'] = { taken: 1 }
  await assert.rejects(forum.call('deleteCategory', { cid: 5 }), /error_already_deleting/)
  assert.deepStrictEqual(forum.purged, [])
})
