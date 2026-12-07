import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { createRegistry, executeCapability } from '../src/capabilities/registry.js'
import { treeCapabilities } from '../src/capabilities/tree.js'
import { folderPathOfSession, moveNodes, readStore, removeSessionNodes, writeStore } from '../src/domain/tree.js'

const WS = 'ws-test'

function registry() {
  const reg = createRegistry()
  for (const capability of treeCapabilities()) reg.register(capability)
  return reg
}

test('会话树：新建、挂会话、移动文件夹，未知字段原样保留', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = join(base, `tree-home-${Date.now()}`)
  await mkdir(join(home, 'storages'), { recursive: true })
  process.env.DSH_HOME = home

  const reg = registry()
  const ctx = { get: () => undefined }

  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'createFolder', title: 'A' })
  let store = await readStore()
  const treeA = store.trees[WS]
  const folderA = treeA.nodes[0]
  assert.equal(folderA.title, 'A')

  await executeCapability(reg.get('tree.mutate'), ctx, {
    workspaceId: WS,
    op: 'createFolder',
    parentId: folderA.id,
    title: 'B',
  })
  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'addSession', sessionId: 'session-x' })

  // 模拟「以后版本往节点上加了额外信息」
  store = await readStore()
  const nodes = store.trees[WS].nodes
  nodes[0].color = '#ff0'
  nodes[0].meta = { pinnedBy: 'future-feature', weight: 3 }
  store.trees[WS].nodes = nodes
  await writeStore(store)

  // 把 A 移到根（同层移动应原样搬运）
  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'move', nodeId: folderA.id, parentId: null, index: 1 })

  store = await readStore()
  const after = store.trees[WS].nodes
  const moved = after.find((node) => node.id === folderA.id)
  assert.ok(moved, '移动后节点应该还在')
  assert.deepEqual(moved, {
    id: folderA.id,
    type: 'folder',
    title: 'A',
    collapsed: false,
    children: moved.children,
    color: '#ff0',
    meta: { pinnedBy: 'future-feature', weight: 3 },
  })
  assert.equal(moved.children.length, 1)
})

test('会话树：删文件夹不删会话，子项上移', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = join(base, `tree-home-${Date.now()}-2`)
  await mkdir(join(home, 'storages'), { recursive: true })
  process.env.DSH_HOME = home

  const reg = registry()
  const ctx = { get: () => undefined }

  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'createFolder', title: 'X' })
  let store = await readStore()
  const folder = store.trees[WS].nodes[0]
  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'addSession', sessionId: 'session-y', parentId: folder.id })
  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'delete', nodeId: folder.id })

  store = await readStore()
  assert.equal(store.trees[WS].nodes.length, 1)
  assert.equal(store.trees[WS].nodes[0].type, 'session')
  assert.equal(store.trees[WS].nodes[0].sessionId, 'session-y')
})

test('会话树：不能把文件夹移进自己的子文件夹', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = join(base, `tree-home-${Date.now()}-3`)
  await mkdir(join(home, 'storages'), { recursive: true })
  process.env.DSH_HOME = home

  const reg = registry()
  const ctx = { get: () => undefined }

  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'createFolder', title: 'P' })
  let store = await readStore()
  const parent = store.trees[WS].nodes[0]
  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'createFolder', parentId: parent.id, title: 'C' })
  store = await readStore()
  const child = store.trees[WS].nodes[0].children[0]

  await assert.rejects(
    () => executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'move', nodeId: parent.id, parentId: child.id }),
    /自己|子文件夹/,
  )
})

test('会话树：addSession 对已存在的会话节点等同于移动', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = join(base, `tree-home-${Date.now()}-4`)
  await mkdir(join(home, 'storages'), { recursive: true })
  process.env.DSH_HOME = home

  const reg = registry()
  const ctx = { get: () => undefined }

  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'createFolder', title: 'F' })
  let store = await readStore()
  const folder = store.trees[WS].nodes[0]
  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'addSession', sessionId: 'session-z' })
  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'addSession', sessionId: 'session-z', parentId: folder.id })

  store = await readStore()
  const nodes = store.trees[WS].nodes
  assert.equal(nodes.length, 1, '根上不应留下重复的会话节点')
  assert.equal(nodes[0].children[0].sessionId, 'session-z')
})

test('会话树：颜色可设、移动保留、可清除，非法值被拒；会话颜色单独存表', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = join(base, `tree-home-${Date.now()}-5`)
  await mkdir(join(home, 'storages'), { recursive: true })
  process.env.DSH_HOME = home

  const reg = registry()
  const ctx = { get: () => undefined }

  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'createFolder', title: 'C' })
  let store = await readStore()
  const folder = store.trees[WS].nodes[0]

  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'color', nodeId: folder.id, color: '#3e8bff' })
  // 移动后颜色仍在（节点原样搬运）。
  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'move', nodeId: folder.id, parentId: null, index: 0 })
  // 会话颜色不需要工作区。
  const result = await executeCapability(reg.get('tree.mutate'), ctx, { op: 'color', sessionId: 'session-c', color: '#f2555a' })

  store = await readStore()
  assert.equal(store.trees[WS].nodes[0].color, '#3e8bff')
  assert.equal(store.colors['session-c'], '#f2555a')
  assert.equal(result.colors['session-c'], '#f2555a')

  await executeCapability(reg.get('tree.mutate'), ctx, { op: 'color', sessionId: 'session-c', color: '' })
  await executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'color', nodeId: folder.id, color: '' })
  store = await readStore()
  assert.equal(store.colors['session-c'], undefined)
  assert.equal('color' in store.trees[WS].nodes[0], false)

  await assert.rejects(
    () => executeCapability(reg.get('tree.mutate'), ctx, { op: 'color', sessionId: 'session-c', color: 'red' }),
    /#rrggbb/,
  )
  await assert.rejects(
    () => executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, op: 'color', nodeId: 'nope', color: '#112233' }),
    /找不到/,
  )
})

test('会话树：会话按 index 插入与重排（手动排序）', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = join(base, `tree-home-${Date.now()}-6`)
  await mkdir(join(home, 'storages'), { recursive: true })
  process.env.DSH_HOME = home

  const reg = registry()
  const ctx = { get: () => undefined }
  const edit = (args) => executeCapability(reg.get('tree.mutate'), ctx, { workspaceId: WS, ...args })
  const childIds = async (parentId) => {
    const store = await readStore()
    const folder = store.trees[WS].nodes.find((node) => node.id === parentId)
    return folder.children.map((node) => node.sessionId || node.id)
  }

  await edit({ op: 'createFolder', title: 'F' })
  const store = await readStore()
  const folder = store.trees[WS].nodes[0]

  for (const sessionId of ['session-a', 'session-b', 'session-c']) {
    await edit({ op: 'addSession', sessionId, parentId: folder.id })
  }
  // 新挂入的会话按 index 插队，而不是一律追加。
  await edit({ op: 'addSession', sessionId: 'session-z', parentId: folder.id, index: 1 })
  assert.deepEqual(await childIds(folder.id), ['session-a', 'session-z', 'session-b', 'session-c'])

  // 已在树里的会话：move 带 index = 换位置（下标按摘掉自身后的列表算）。
  await edit({ op: 'move', nodeId: 'node-session-a', parentId: folder.id, index: 3 })
  assert.deepEqual(await childIds(folder.id), ['session-z', 'session-b', 'session-c', 'session-a'])

  await edit({ op: 'move', nodeId: 'node-session-c', parentId: folder.id, index: 0 })
  assert.deepEqual(await childIds(folder.id), ['session-c', 'session-z', 'session-b', 'session-a'])

  // 省略 index 仍然追加到末尾。
  await edit({ op: 'addSession', sessionId: 'session-d', parentId: folder.id })
  assert.deepEqual(await childIds(folder.id), ['session-c', 'session-z', 'session-b', 'session-a', 'session-d'])
})

test('会话树：视图偏好（排序 / 显示已归档）落盘并能读回', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = join(base, `tree-home-${Date.now()}-7`)
  await mkdir(join(home, 'storages'), { recursive: true })
  process.env.DSH_HOME = home

  const reg = registry()
  const ctx = { get: () => undefined }
  const edit = (args) => executeCapability(reg.get('tree.mutate'), ctx, args)

  // 没写过时给默认值。
  let view = JSON.parse(JSON.stringify((await executeCapability(reg.get('tree.get'), ctx, { workspaceId: WS })).view))
  assert.deepEqual(view, { sort: 'recent', showArchived: false })

  // 只传一个字段时，另一个保持不变；非法值被忽略。
  await edit({ op: 'view', sort: 'manual' })
  await edit({ op: 'view', sort: 'nope' })
  view = (await executeCapability(reg.get('tree.get'), ctx, { workspaceId: WS })).view
  assert.deepEqual(view, { sort: 'manual', showArchived: false })

  await edit({ op: 'view', showArchived: true })
  view = (await readStore()).view
  assert.deepEqual(view, { sort: 'manual', showArchived: true })

  // 写视图偏好不应影响树本身。
  const store = await readStore()
  assert.equal(store.trees[WS], undefined)
})

test('会话树：批量移动保持顺序、拒绝移进自身，路径查询与节点清理', () => {
  const nodes = [
    { id: 'f1', type: 'folder', title: 'A', children: [
      { id: 'n1', type: 'session', sessionId: 's1' },
      { id: 'f2', type: 'folder', title: 'B', children: [] },
    ] },
    { id: 'n2', type: 'session', sessionId: 's2' },
  ]
  assert.deepEqual(folderPathOfSession(nodes, 's1'), ['A'])
  assert.deepEqual(folderPathOfSession(nodes, 's2'), [])
  const moved = moveNodes(nodes, ['n2', 'n1'], 'f2')
  assert.deepEqual(moved.map((node) => node.id), ['n2', 'n1'])
  assert.deepEqual(nodes[0].children[0].children.map((node) => node.id), ['n2', 'n1'])
  assert.throws(() => moveNodes(nodes, ['f1'], 'f2'), /子文件夹/)
  assert.equal(removeSessionNodes(nodes, 's2'), true)
  assert.equal(folderPathOfSession(nodes, 's2'), null)
})
