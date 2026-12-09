/**
 * 同步测试：包命名、按事件前缀判方向（本地较新 / 包较新 / 冲突）、
 * 需人决定的动作（仅包）、执行（写包 / 导回 / 删包）与子会话跟随。
 * 用假服务 + 临时目录，不碰真实会话与 profile。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { createRegistry, executeCapability } from '../src/capabilities/registry.js'
import { syncCapabilities } from '../src/capabilities/sync.js'
import { encodeLog } from '../src/kernel/codec.js'
import { syncFileName, shortId } from '../src/kernel/paths.js'
import { writeStore } from '../src/domain/tree.js'

const h1 = {
  type: 'session',
  version: 4,
  id: 'session-11111111-0000-0000-0000-000000000001',
  createdAt: 1764800000000,
  isSeeded: false,
  delegationDepth: 0,
}
const h1sub = {
  type: 'session',
  version: 4,
  id: 'session-22222222-0000-0000-0000-000000000002',
  createdAt: 1764800000001,
  isSeeded: false,
  delegationDepth: 1,
  parentSession: h1.id,
  origin: 'subagent',
}
const h2 = {
  type: 'session',
  version: 4,
  id: 'session-44444444-0000-0000-0000-000000000004',
  createdAt: 1764800000002,
  isSeeded: false,
  delegationDepth: 0,
}
const h3 = {
  type: 'session',
  version: 4,
  id: 'session-33333333-0000-0000-0000-000000000003',
  createdAt: 1764800000003,
  isSeeded: false,
  delegationDepth: 0,
}

function event(seq, type, data) {
  return { seq, type, data, time: 1764800000000 + seq }
}

/** 假上下文：会话表、日志文件位置、工作区树。 */
function fakeContext({ root, workspacePath, logs, created, headerList = [h1, h1sub, h2] }) {
  const headers = headerList.map((header) => ({ ...header, cwd: workspacePath }))
  const services = {
    sessionPersistence: {
      stat: async (id) => (logs.has(id) ? { location: { path: logs.get(id) }, header: headers.find((item) => item.id === id) } : undefined),
      create: async (header) => {
        const dir = join(root, 'sessions', 'created', header.id)
        await mkdir(dir, { recursive: true })
        const file = join(dir, 'session.v4.jsonl.zstd')
        const events = []
        logs.set(header.id, file)
        created.push(header.id)
        return {
          append: async (batch) => {
            events.push(...batch)
          },
          flush: async () => {
            await writeFile(file, encodeLog({ type: 'session', ...header }, events))
          },
          close: async () => {},
        }
      },
    },
    sessionQuery: {
      listSessions: async () => headers.map((header) => ({ header, live: false, persisted: true })),
    },
    workspaceRegistry: {
      list: () => [
        {
          id: 'ws-1',
          path: workspacePath,
          sessionIds: headers.map((header) => header.id),
          attachSession: async () => {},
          detachSession: async () => {},
        },
      ],
      unarchiveSession: async () => {},
      unpinSession: async () => {},
    },
    agents: { get: () => undefined },
    sessions: { get: () => undefined },
  }
  return {
    get: (key) => services[key],
    emit: () => {},
  }
}

async function writeLog(root, header, events) {
  const dir = join(root, 'sessions', 'p1', header.id)
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'session.v4.jsonl.zstd')
  await writeFile(file, encodeLog(header, events))
  return file
}

async function writePackage(file, header, events) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, encodeLog({ ...header, cwd: undefined }, events))
}

async function makeScene(prefix, { local = [], packages = [], tree = true } = {}) {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = await mkdtemp(join(base, `${prefix}-home-`))
  const workspacePath = await mkdtemp(join(base, `${prefix}-ws-`))
  process.env.DSH_HOME = home

  const logs = new Map()
  const created = []
  const headerList = []
  for (const item of local) {
    const file = await writeLog(home, item.header, item.events)
    logs.set(item.header.id, file)
    headerList.push(item.header)
    item.written = file
  }
  const exportRoot = join(workspacePath, 'SessionsExport')
  for (const item of packages) {
    item.file = join(exportRoot, item.folder || 'A', syncFileName(item.title || '', item.header.id, { subagent: item.header.origin === 'subagent' }))
    await writePackage(item.file, item.header, item.events)
  }
  if (tree) {
    await writeStore({
      schemaVersion: 1,
      trees: {
        'ws-1': {
          version: 1,
          updatedAt: 0,
          nodes: [
            {
              id: 'folder-a',
              type: 'folder',
              title: 'A',
              collapsed: false,
              children: local.map((item) => ({ id: `node-${item.header.id}`, type: 'session', sessionId: item.header.id })),
            },
          ],
        },
      },
    })
  }
  const ctx = fakeContext({ root: home, workspacePath, logs, created, headerList })
  const registry = createRegistry()
  for (const capability of syncCapabilities()) registry.register(capability)
  return { home, workspacePath, exportRoot, logs, created, ctx, registry }
}

test('同步包命名：标题 + id8，空标题回退 id8 / 子会话', () => {
  assert.equal(syncFileName('重构登录', 'session-abcdef123456'), '重构登录-abcdef12.jsonl.zstd')
  assert.equal(syncFileName('', 'session-abcdef123456'), 'abcdef12.jsonl.zstd')
  assert.equal(syncFileName('', 'session-abcdef123456', { subagent: true }), '子会话-abcdef12.jsonl.zstd')
  // 同名不同 id 不会撞包。
  assert.notEqual(
    syncFileName('同名', 'session-aaaaaaaa1111'),
    syncFileName('同名', 'session-bbbbbbbb2222'),
  )
})

test('同步计划：事件前缀判方向（本地较新 / 包较新 / 仅本地 / 仅包）', async () => {
  const scene = await makeScene('sync-prefix', {
    local: [
      { header: h1, events: [event(0, 'user/message', { text: 'a' }), event(1, 'assistant/message', { text: 'b' })] },
      { header: h2, events: [event(0, 'user/message', { text: 'only local' })] },
    ],
    packages: [
      { header: h1, events: [event(0, 'user/message', { text: 'a' })] },
      { header: h3, events: [event(0, 'user/message', { text: 'only package' })] },
    ],
  })
  const plan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, { workspaceId: 'ws-1', nodeId: 'folder-a' })
  const byId = new Map(plan.entries.map((entry) => [entry.sessionId, entry]))

  const localNewer = byId.get(h1.id)
  assert.equal(localNewer.status, 'local-newer', '包内容是本地前缀 → 本地较新')
  assert.equal(localNewer.action, 'export')
  assert.deepEqual(localNewer.actions.map((option) => option.action), ['export', 'import'], '写包，也可以反向用包覆盖')

  const localOnly = byId.get(h2.id)
  assert.equal(localOnly.status, 'local-only')
  assert.equal(localOnly.action, 'export')

  assert.deepEqual(localOnly.actions.map((option) => option.action), ['export', 'import'], '仅本地：写包；导回按钮保留但不可用')
  assert.equal(localOnly.actions[1].noop, true, '包里没有这个会话 → 导回可选但不执行')
  const packageOnly = byId.get(h3.id)
  assert.equal(packageOnly.status, 'package-only')
  assert.equal(packageOnly.action, 'drop-package', '整体方向是写包 → 仅包项按过期处理')
  assert.deepEqual(packageOnly.actions.map((option) => option.action), ['drop-package', 'import'], '仅包：默认删包，可反向导回')

  assert.equal(plan.summary.direction, 'export', '有一个本地较新的项，整体方向就是写包')
  assert.equal(plan.summary.actions.export, 2)
  assert.equal(plan.summary.actions['drop-package'], 1)
  assert.equal(plan.summary.decision, 2, '仅包和冲突能反向；仅本地只有写包')
})

test('同步计划：包在本地之后追加 → 包较新（导回）；两侧互不为前缀 → 冲突', async () => {
  const scene = await makeScene('sync-newer', {
    local: [
      { header: h1, events: [event(0, 'user/message', { text: 'a' })] },
      { header: h2, events: [event(0, 'user/message', { text: 'left' })] },
    ],
    packages: [
      { header: h1, events: [event(0, 'user/message', { text: 'a' }), event(1, 'assistant/message', { text: 'b' })] },
      { header: h2, events: [event(0, 'user/message', { text: 'right' })] },
    ],
  })
  const plan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, { workspaceId: 'ws-1', nodeId: 'folder-a' })
  const byId = new Map(plan.entries.map((entry) => [entry.sessionId, entry]))

  const packageNewer = byId.get(h1.id)
  assert.equal(packageNewer.status, 'package-newer', '本地内容是包前缀 → 包较新')
  assert.equal(packageNewer.action, 'import')
  assert.deepEqual(packageNewer.actions.map((option) => option.action), ['import', 'export'], '导回，可反向写包')

  const conflict = byId.get(h2.id)
  assert.equal(conflict.status, 'conflict', '两侧都改过 → 冲突')
  assert.equal(conflict.action, 'import', '整体方向是导回，冲突项跟着导回')
  assert.deepEqual(conflict.actions.map((option) => option.action), ['import', 'export'], '冲突跟着整体方向排')
  assert.equal(plan.summary.direction, 'import', '只有包较新的项 → 整体方向导回')
})

test('同步计划：只多出一个包、其它都一致 → 整体导回', async () => {
  const scene = await makeScene('sync-one-new-package', {
    local: [{ header: h2, events: [event(0, 'user/message', { text: 'same' })] }],
    packages: [
      { header: h2, events: [event(0, 'user/message', { text: 'same' })] },
      { header: h3, events: [event(0, 'user/message', { text: 'new from other machine' })] },
    ],
  })
  const plan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, { workspaceId: 'ws-1', nodeId: 'folder-a' })
  assert.equal(plan.summary.direction, 'import', '没有本地较新的证据，只有新包 → 导回')
  const entry = plan.entries.find((item) => item.sessionId === h3.id)
  assert.equal(entry.action, 'import')
  assert.equal(plan.entries.find((item) => item.sessionId === h2.id).status, 'same')
})

test('同步执行：写包清旧包、仅包导回，且不再往 backup 里写东西', async () => {
  const scene = await makeScene('sync-apply', {
    local: [{ header: h1, events: [event(0, 'user/message', { text: 'a' }), event(1, 'assistant/message', { text: 'b' })] }],
    packages: [
      { header: h1, events: [event(0, 'user/message', { text: 'a' })] },
      { header: h3, events: [event(0, 'user/message', { text: 'from package' })] },
    ],
  })
  // 改名/移动留下的旧包，导出时应收掉。
  const stale = join(scene.exportRoot, 'A', 'old-name.jsonl.zstd')
  await writePackage(stale, h1, [event(0, 'user/message', { text: 'a' })])

  const result = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, {
    workspaceId: 'ws-1',
    nodeId: 'folder-a',
    overrides: { [h3.id]: 'import' },
  })
  assert.equal(result.failures.length, 0, JSON.stringify(result.failures, null, 2))
  assert.equal(result.exported.length, 1)
  assert.equal(result.imported.length, 1, '手动把仅包项改成导回')
  assert.equal(scene.created.includes(h3.id), true, '仅包会话应导回')

  const exportedFile = result.exported[0].file
  assert.ok(exportedFile.endsWith('11111111.jsonl.zstd'), `包名不对：${exportedFile}`)
  assert.equal((await readFile(exportedFile)).equals(await readFile(scene.logs.get(h1.id))), true, '包应与本地日志逐字节一致')
  await assert.rejects(() => stat(stale), '同名不同标题的旧包应被清理')

  const backupNames = await readdir(join(scene.exportRoot, 'backup')).catch(() => [])
  assert.deepEqual(backupNames, [], '不应再自动写 backup')
})

test('同步执行：选「删除包」就是真删，之后不再被导回', async () => {
  const scene = await makeScene('sync-delete-package', {
    local: [],
    packages: [{ header: h3, events: [event(0, 'user/message', { text: 'ghost' })] }],
  })
  const args = { workspaceId: 'ws-1', nodeId: 'folder-a' }
  const result = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, {
    ...args,
    overrides: { [h3.id]: 'drop-package' },
  })
  assert.equal(result.failures.length, 0, JSON.stringify(result.failures, null, 2))
  assert.equal(result.deletedPackages.length, 1)
  assert.equal(result.imported.length, 0)
  await assert.rejects(() => stat(join(scene.exportRoot, 'A', syncFileName('', h3.id))), '包应被真删')

  const backupNames = await readdir(join(scene.exportRoot, 'backup')).catch(() => [])
  assert.deepEqual(backupNames, [], '删包不应留备份')

  const after = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(after.entries.some((entry) => entry.sessionId === h3.id), false)
})

test('子会话跟随父会话动作，不单独决策', async () => {
  const scene = await makeScene('sync-children', {
    local: [],
    packages: [
      { header: h1, events: [event(0, 'user/message', { text: 'parent' })] },
      { header: h1sub, events: [event(0, 'user/message', { text: 'child' })] },
    ],
  })
  const args = { workspaceId: 'ws-1', nodeId: 'folder-a' }
  const plan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  const entry = plan.entries.find((item) => item.sessionId === h1.id)
  assert.ok(entry, '应有父会话条目')
  assert.equal(entry.children.length, 1)
  const child = entry.children[0]
  assert.equal(child.sessionId, h1sub.id)
  assert.equal(child.action, 'import', '默认跟随父会话')
  assert.equal(child.followsParent, true)
  assert.equal(child.overridesAllowed, undefined)

  const chosen = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, {
    ...args,
    overrides: { [h1.id]: 'drop-package' },
  })
  const chosenEntry = chosen.entries.find((item) => item.sessionId === h1.id)
  assert.equal(chosenEntry.action, 'drop-package')
  assert.equal(chosenEntry.children[0].action, 'drop-package', '子会话跟着删包')

  const result = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, {
    ...args,
    overrides: { [h1.id]: 'drop-package' },
  })
  assert.equal(result.failures.length, 0, JSON.stringify(result.failures, null, 2))
  assert.equal(result.deletedPackages.length, 2, '父与子各一个包一起删')
})

test('单文件导入：保留 id 且删除同 id 旧会话时不连坐包（keepPackages）', async () => {
  const scene = await makeScene('sync-import-keep', {
    local: [{ header: h2, events: [event(0, 'user/message', { text: 'old' })] }],
    packages: [{ header: h2, events: [event(0, 'user/message', { text: 'old' }), event(1, 'assistant/message', { text: 'new' })] }],
  })
  const args = { workspaceId: 'ws-1', nodeId: 'folder-a' }
  const result = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, args)
  assert.equal(result.failures.length, 0, JSON.stringify(result.failures, null, 2))
  assert.equal(result.imported.length, 1, '包较新 → 导回')
  assert.ok(await stat(join(scene.exportRoot, 'A', syncFileName('', h2.id))), '导入用的包不该被删')

  const after = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(after.entries.find((entry) => entry.sessionId === h2.id).status, 'same', '导回后应判一致')
  assert.equal(after.summary.pending, 0)
})

test('删除会把同 id 的同步包一起删掉，不留备份', async () => {
  const { deleteCapabilities } = await import('../src/capabilities/delete.js')
  const scene = await makeScene('delete-with-package', {
    local: [{ header: h2, events: [event(0, 'user/message', { text: 'x' })] }],
    packages: [{ header: h2, events: [event(0, 'user/message', { text: 'x' })] }],
  })
  const pkgFile = join(scene.exportRoot, 'A', syncFileName('', h2.id))
  assert.ok(await stat(pkgFile))

  const registry = createRegistry()
  for (const capability of deleteCapabilities()) registry.register(capability)
  const result = await executeCapability(registry.get('lifecycle.delete'), scene.ctx, { ids: [h2.id] })
  assert.equal(result.failures.length, 0, JSON.stringify(result.failures, null, 2))
  assert.equal(result.deleted[0].removedPackages.length, 1, JSON.stringify(result.deleted[0]))
  await assert.rejects(() => stat(pkgFile), '同步包应一起删掉')
  const backupNames = await readdir(join(scene.exportRoot, 'backup')).catch(() => [])
  assert.deepEqual(backupNames, [], '不应写 backup')
  assert.equal(shortId(h2.id).length, 8)
})

test('仅本地选「导回」：可以选中，但执行时什么都不做', async () => {
  const scene = await makeScene('sync-noop', {
    local: [{ header: h2, events: [event(0, 'user/message', { text: 'only local' })] }],
    packages: [],
  })
  const args = { workspaceId: 'ws-1', nodeId: 'folder-a', overrides: { [h2.id]: 'import' } }
  const result = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, args)
  assert.equal(result.failures.length, 0, JSON.stringify(result.failures))
  assert.equal(result.exported.length, 0, '选了导回就不写包')
  assert.equal(result.imported.length, 0, '没有包可导回')
  assert.equal(result.skipped.some((item) => item.id === h2.id), true, '这一项等于不动')
  assert.ok(await stat(scene.logs.get(h2.id)), '本地会话必须还在')
})
