/**
 * 同步测试：包命名、按事件前缀判方向（本地较新 / 包较新 / 冲突）、
 * 需人决定的动作（仅包）、执行（写包 / 导回 / 删包）与子会话跟随。
 * 用假服务 + 临时目录，不碰真实会话与 profile。
 *
 * fakeContext 是手写假宿主：DSH 升级后先跑 scripts/host-contract.cjs 对齐当前宿主，再跑本文件。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, stat, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { createRegistry, executeCapability } from '../src/capabilities/registry.js'
import { syncCapabilities } from '../src/capabilities/sync.js'
import { encodeLog, parseLog } from '../src/kernel/codec.js'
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

function event(seq, type, data, time = 1764800000000 + seq) {
  return { seq, type, data, time }
}

/** 假上下文：会话表、日志文件位置、工作区树。 */
function fakeContext({ root, workspacePath, logs, created, headerList = [h1, h1sub, h2], legacyWorkspace = false }) {
  const headers = headerList.map((header) => ({ ...header, cwd: workspacePath }))
  // DSH 0.4 起 Workspace 不再带 path：主目录挂在默认 environment 上。
  const workspaceRecord = {
    id: 'ws-1',
    ...(legacyWorkspace ? { path: workspacePath } : { defaultEnvironmentId: 'env-1' }),
    sessionIds: headers.map((header) => header.id),
    attachSession: async () => {},
    detachSession: async () => {},
  }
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
        if (!headers.some((item) => item.id === header.id)) headers.push({ ...header })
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
      // 冷会话追加打开：读回已落盘事件，追加到同一份日志（图片省略等原生标记用）。
      open: async (id, access) => {
        if (access !== 'write') throw new Error('fake open 只实现 write')
        const file = logs.get(id)
        if (!file) throw new Error(`找不到会话 ${id}`)
        const parsed = parseLog(await readFile(file))
        const events = parsed.events.map((item) => ({ ...item }))
        let closed = false
        return {
          read: async () => ({ events: events.map((item) => ({ ...item })) }),
          append: async (batch) => {
            if (closed) throw new Error('handle closed')
            for (const item of batch) {
              if (item.seq !== events.length) throw new Error(`seq 不连续：期望 ${events.length}，收到 ${item.seq}`)
              events.push({ ...item })
            }
          },
          flush: async () => {
            await writeFile(file, encodeLog(parsed.header, events))
          },
          close: async () => {
            if (!closed) await writeFile(file, encodeLog(parsed.header, events))
            closed = true
          },
        }
      },
    },
    sessionQuery: {
      listSessions: async () => headers.map((header) => ({ header, live: false, persisted: true })),
    },
    workspaceRegistry: {
      list: () => [workspaceRecord],
      ...(legacyWorkspace
        ? {}
        : {
            environments: {
              mainDirectory: (id) => {
                if (id !== 'env-1') throw new Error(`找不到 environment ${id}`)
                return workspacePath
              },
            },
          }),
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

async function setTime(file, ms) {
  const at = new Date(ms)
  await utimes(file, at, at)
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

async function makeScene(prefix, { local = [], packages = [], tree = true, legacyWorkspace = false } = {}) {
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
  const ctx = fakeContext({ root: home, workspacePath, logs, created, headerList, legacyWorkspace })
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

test('工作区解析：DSH 0.4 的 Workspace 没有 path，经 environments.mainDirectory 取主目录后同步正常', async () => {
  const scene = await makeScene('sync-dsh04-workspace', {
    local: [{ header: h2, events: [event(0, 'user/message', { text: 'local' })] }],
    packages: [],
  })
  assert.equal(scene.ctx.get('workspaceRegistry').list()[0].path, undefined, '新形态没有 path 字段')
  const args = { workspaceId: 'ws-1', nodeId: 'folder-a' }
  const plan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(plan.scope.workspacePath, scene.workspacePath)
  assert.equal(plan.scope.dir, join(scene.workspacePath, 'SessionsExport', 'A'))
  assert.equal(plan.entries.find((entry) => entry.sessionId === h2.id).status, 'local-only')
  const result = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, args)
  assert.equal(result.failures.length, 0, JSON.stringify(result.failures))
  assert.equal(result.exported.length, 1)
  assert.ok(result.exported[0].file.startsWith(join(scene.workspacePath, 'SessionsExport')))
})

test('工作区解析：旧宿主 Workspace 自带 path 时同步仍可用', async () => {
  const scene = await makeScene('sync-legacy-workspace', {
    local: [{ header: h2, events: [event(0, 'user/message', { text: 'local' })] }],
    packages: [],
    legacyWorkspace: true,
  })
  const plan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, { workspaceId: 'ws-1', nodeId: 'folder-a' })
  assert.equal(plan.scope.workspacePath, scene.workspacePath)
  assert.equal(plan.entries.find((entry) => entry.sessionId === h2.id).status, 'local-only')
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
  assert.equal(packageNewer.defaultAction, 'import')
  assert.deepEqual(packageNewer.actions.map((option) => option.action), ['export', 'import'], '列序固定：写包在前、导回在后')

  const conflict = byId.get(h2.id)
  assert.equal(conflict.status, 'conflict', '两侧都改过 → 冲突')
  assert.equal(conflict.action, 'import', '整体方向是导回，冲突项跟着导回')
  assert.equal(conflict.defaultAction, 'import')
  assert.deepEqual(conflict.actions.map((option) => option.action), ['export', 'import'], '冲突项同样固定列序')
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
  assert.equal(entry.defaultAction, 'import')
  assert.deepEqual(entry.actions.map((option) => option.action), ['drop-package', 'import'], '仅包项：删包在第一列，导回在第二列，不随默认动作重排')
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

test('删除会话默认不连坐同步包（备份留在 SessionsExport/）', async () => {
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
  assert.deepEqual(result.deleted[0].removedPackages, [], JSON.stringify(result.deleted[0]))
  assert.ok(await stat(pkgFile), '同步包必须还在')
  await assert.rejects(() => stat(scene.logs.get(h2.id)), '会话日志应被删除')
  const backupNames = await readdir(join(scene.exportRoot, 'backup')).catch(() => [])
  assert.deepEqual(backupNames, [], '不应写 backup')
  assert.equal(shortId(h2.id).length, 8)

  // 包还在 → 再同步时它以「仅包」出现，删除与否由用户在面板里决定。
  // 会话已经删了，真实 Host 的会话表不会再列它；假服务是静态的，这里补上这一步。
  const ctxAfter = {
    get: (key) => {
      const value = scene.ctx.get(key)
      if (key !== 'sessionQuery' || !value) return value
      return {
        ...value,
        listSessions: async () => (await value.listSessions()).filter((record) => (record.header || record).id !== h2.id),
      }
    },
    emit: () => {},
  }
  const after = await executeCapability(scene.registry.get('backup.sync-plan'), ctxAfter, { workspaceId: 'ws-1', nodeId: 'folder-a' })
  assert.equal(
    after.entries.find((entry) => entry.sessionId === h2.id)?.status,
    'package-only',
    JSON.stringify(after.entries.map((entry) => [entry.sessionId, entry.status])),
  )
})

test('同步计划：默认方向只有一个，混合证据按最新真实内容时间取舍', async () => {
  const T = 1764800100000
  const scene = await makeScene('sync-default-direction', {
    local: [
      {
        header: h1,
        events: [
          event(0, 'user/message', { text: 'a' }, T),
          event(1, 'assistant/message', { text: 'b' }, T + 1000),
        ],
      },
      { header: h2, events: [event(0, 'user/message', { text: 'x' }, T)] },
    ],
    packages: [
      { header: h1, events: [event(0, 'user/message', { text: 'a' }, T)] },
      {
        header: h2,
        events: [
          event(0, 'user/message', { text: 'x' }, T),
          event(1, 'assistant/message', { text: 'y' }, T + 5000),
        ],
      },
    ],
  })
  const pkg1 = join(scene.exportRoot, 'A', syncFileName('', h1.id))
  const pkg2 = join(scene.exportRoot, 'A', syncFileName('', h2.id))
  const args = { workspaceId: 'ws-1', nodeId: 'folder-a' }

  // 文件 mtime 故意设成与内容时间相反：本机 h1 文件最新，但它的真实内容时间比包 h2 早。
  await setTime(scene.logs.get(h1.id), T + 9000)
  await setTime(pkg1, T)
  await setTime(scene.logs.get(h2.id), T + 3000)
  await setTime(pkg2, T + 4000)
  const importPlan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(importPlan.summary.direction, 'import', '方向看真实内容时间，不看文件 mtime')
  const h1Import = importPlan.entries.find((item) => item.sessionId === h1.id)
  const h2Import = importPlan.entries.find((item) => item.sessionId === h2.id)
  assert.equal(h1Import.status, 'local-newer')
  assert.equal(h1Import.local.contentTimeMs, T + 1000)
  assert.equal(h1Import.action, 'import', '默认动作跟整体方向走，不因本机较新而单独写包')
  assert.equal(h2Import.status, 'package-newer')
  assert.equal(h2Import.package.contentTimeMs, T + 5000)
  assert.equal(h2Import.action, 'import')

  // 指定整体方向 → 覆盖自动判断的默认方向。
  const forced = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, { ...args, direction: 'export' })
  assert.equal(forced.summary.direction, 'export')
  assert.equal(forced.summary.suggested, 'import')
  assert.equal(forced.entries.find((item) => item.sessionId === h1.id).action, 'export')
  assert.equal(forced.entries.find((item) => item.sessionId === h2.id).action, 'export')

  // 本机 h1 真的追加了更晚的内容事件 → 默认方向回到写包。
  await writeLog(scene.home, h1, [
    event(0, 'user/message', { text: 'a' }, T),
    event(1, 'assistant/message', { text: 'b' }, T + 1000),
    event(2, 'user/message', { text: 'c' }, T + 9000),
  ])
  const exportPlan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(exportPlan.summary.direction, 'export')
  assert.equal(exportPlan.entries.find((item) => item.sessionId === h2.id).action, 'export')
})

test('同步计划：只有单边项时按最新真实内容时间定方向；同分固定写包', async () => {
  const T = 1764800100000
  const scene = await makeScene('sync-one-sided-direction', {
    local: [{ header: h2, events: [event(0, 'user/message', { text: 'only local' }, T)] }],
    packages: [{ header: h3, events: [event(0, 'user/message', { text: 'only package' }, T + 5000)] }],
  })
  const pkg3 = join(scene.exportRoot, 'A', syncFileName('', h3.id))
  const args = { workspaceId: 'ws-1', nodeId: 'folder-a' }

  // 同样把文件 mtime 设成相反的：方向必须按内容事件时间走。
  await setTime(scene.logs.get(h2.id), T + 9000)
  await setTime(pkg3, T)
  const importPlan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(importPlan.summary.direction, 'import')
  const localOnly = importPlan.entries.find((item) => item.sessionId === h2.id)
  assert.equal(localOnly.action, 'skip', '导回方向下仅本地没有可导的包，默认不动')
  assert.equal(localOnly.defaultAction, 'skip')
  assert.equal(importPlan.entries.find((item) => item.sessionId === h3.id).action, 'import')

  await writePackage(pkg3, h3, [event(0, 'user/message', { text: 'only package' }, T)])
  const tiePlan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(tiePlan.summary.direction, 'export', '内容时间相同固定写包')
  assert.equal(tiePlan.entries.find((item) => item.sessionId === h2.id).action, 'export')
  assert.equal(tiePlan.entries.find((item) => item.sessionId === h3.id).action, 'drop-package')
})

test('同步计划：查看会话追加的 session/end-seed 恢复标记不算内容变化，也不改默认方向', async () => {
  const T = 1764800100000
  const scene = await makeScene('sync-resume-marker', {
    local: [
      {
        header: h1,
        events: [
          event(0, 'user/message', { text: 'a' }, T),
          event(1, 'assistant/message', { text: 'b' }, T + 1000),
          event(2, 'session/end-seed', {}, T + 90000),
        ],
      },
      { header: h2, events: [event(0, 'user/message', { text: 'x' }, T)] },
    ],
    packages: [
      {
        header: h1,
        events: [
          event(0, 'user/message', { text: 'a' }, T),
          event(1, 'assistant/message', { text: 'b' }, T + 1000),
        ],
      },
      {
        header: h2,
        events: [
          event(0, 'user/message', { text: 'x' }, T),
          event(1, 'assistant/message', { text: 'y' }, T + 5000),
        ],
      },
    ],
  })
  await setTime(scene.logs.get(h1.id), T + 90000)
  const plan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, {
    workspaceId: 'ws-1',
    nodeId: 'folder-a',
  })
  const h1Entry = plan.entries.find((item) => item.sessionId === h1.id)
  assert.equal(h1Entry.status, 'same', '只比包多出恢复标记 → 仍判一致')
  assert.equal(h1Entry.local.contentTimeMs, T + 1000, '本地时间取最后真实内容事件，不取恢复标记')
  assert.equal(h1Entry.action, 'skip')
  assert.equal(plan.summary.direction, 'import', '查看 h1 后仍由 h2 的真实内容变化决定方向')
})

test('同步计划：全一致时 direction 为 none，不显示待定', async () => {
  const scene = await makeScene('sync-all-same', {
    local: [{ header: h2, events: [event(0, 'user/message', { text: 'same' })] }],
    packages: [{ header: h2, events: [event(0, 'user/message', { text: 'same' })] }],
  })
  const plan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, { workspaceId: 'ws-1', nodeId: 'folder-a' })
  assert.equal(plan.summary.direction, 'none')
  assert.equal(plan.summary.pending, 0)
})

test('同步执行：导回方向下仅本地默认不动，只导回包侧', async () => {
  const T = 1764800100000
  const scene = await makeScene('sync-import-skip-local', {
    local: [{ header: h2, events: [event(0, 'user/message', { text: 'only local' }, T)] }],
    packages: [{ header: h3, events: [event(0, 'user/message', { text: 'only package' }, T + 5000)] }],
  })
  const result = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, {
    workspaceId: 'ws-1',
    nodeId: 'folder-a',
  })
  assert.equal(result.failures.length, 0, JSON.stringify(result.failures, null, 2))
  assert.equal(result.imported.length, 1)
  assert.equal(result.exported.length, 0, '导回方向下仅本地不写包')
  assert.equal(result.skipped.some((item) => item.id === h2.id), true)
})

/** 历史里带两张图（一条用户消息 + 一条工具结果）的原始日志。 */
function imageHistory() {
  const attachment = (name) => ({ attachmentId: `sha256:${'a'.repeat(64)}`, mediaType: 'image/png', bytes: 1, width: 1, height: 1, name })
  return [
    event(0, 'turn/start', { turn: 1 }),
    { ...event(1, 'user/message', { role: 'user', content: [{ type: 'image', attachment: attachment('upload.png') }, { type: 'text', text: '看图' }] }), surfaceOp: 'append' },
    { ...event(2, 'assistant/message', { turn: 1, step: 1, message: { role: 'assistant', id: 'msg-a', content: [{ type: 'tool-call', id: 'call-1', name: 'read_image', arguments: '{}' }] } }), surfaceOp: 'append' },
    { ...event(3, 'tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'call-1', content: [{ type: 'text', text: '读到了图' }, { type: 'image', attachment: attachment('preview.png') }] } }), surfaceOp: 'append' },
    { ...event(4, 'assistant/message', { turn: 1, step: 1, message: { role: 'assistant', id: 'msg-b', content: [{ type: 'text', text: '完成' }] } }), surfaceOp: 'append' },
    event(5, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ]
}

test('同步导回：历史图片全部追加原生省略标记，原事件不动；写包后两边规范一致', async () => {
  const raw = imageHistory()
  const scene = await makeScene('sync-image-import', {
    local: [],
    packages: [{ header: h2, events: raw }],
  })
  const args = { workspaceId: 'ws-1', nodeId: 'folder-a' }
  const plan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(plan.entries.find((item) => item.sessionId === h2.id).status, 'package-only')

  const imported = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, args)
  assert.equal(imported.failures.length, 0, JSON.stringify(imported.failures, null, 2))
  assert.equal(imported.imported.length, 1)
  assert.equal(imported.imported[0].imagesOffloaded, 2)
  assert.equal(imported.imported[0].imageMarkerSeq, raw.length)

  const local = parseLog(await readFile(scene.logs.get(h2.id)))
  assert.deepEqual(local.events.slice(0, raw.length), raw, '原事件必须逐项保持不变')
  assert.equal(local.events.length, raw.length + 1)
  const marker = local.events.at(-1)
  assert.equal(marker.type, 'image/offload')
  assert.equal(marker.seq, raw.length)
  assert.deepEqual(marker.data, { targets: [{ seq: 1, imageIndexes: [0] }, { seq: 3, imageIndexes: [0] }] })
  assert.equal(local.events[1].data.content[0].type, 'image', '持久化的用户图片块仍在')
  assert.equal(local.events[3].data.message.content[1].type, 'image', '持久化的工具结果图片块仍在')

  const packageRaw = parseLog(await readFile(join(scene.exportRoot, 'A', syncFileName('', h2.id))))
  assert.equal(packageRaw.events.length, raw.length, '导回本身不改源包')
  const afterImport = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(afterImport.entries.find((item) => item.sessionId === h2.id).status, 'local-newer', '本地 = 原包 + 追加上标记，前缀关系仍成立')

  const exported = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, { ...args, direction: 'export' })
  assert.equal(exported.failures.length, 0, JSON.stringify(exported.failures, null, 2))
  assert.equal(exported.exported.length, 1)
  const packageFinal = parseLog(await readFile(exported.exported[0].file))
  assert.deepEqual(packageFinal.events, local.events, '写包后包与本地逐事件一致且带省略标记')
  const settled = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(settled.entries[0].status, 'same')
})

test('同步写包：旧本地会话的历史图片先追加省略标记，再写规范包；重复写包不再追加', async () => {
  const raw = imageHistory()
  const scene = await makeScene('sync-image-export', {
    local: [{ header: h2, events: raw }],
    packages: [],
  })
  const args = { workspaceId: 'ws-1', nodeId: 'folder-a' }
  const result = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, args)
  assert.equal(result.failures.length, 0, JSON.stringify(result.failures, null, 2))
  assert.equal(result.exported.length, 1)
  assert.equal(result.exported[0].imagesOffloaded, 2)

  const localBytes = await readFile(scene.logs.get(h2.id))
  assert.equal(localBytes.equals(await readFile(result.exported[0].file)), true, '包与本地字节一致')
  const local = parseLog(localBytes)
  assert.deepEqual(local.events.slice(0, raw.length), raw)
  assert.equal(local.events.at(-1).type, 'image/offload')
  assert.deepEqual(local.events.at(-1).data.targets, [{ seq: 1, imageIndexes: [0] }, { seq: 3, imageIndexes: [0] }])

  // 继续对话只追加普通事件；包仍是前缀，写包不会重复插标记。
  const extra = { ...event(raw.length + 1, 'turn/start', { turn: 2 }), surfaceOp: undefined }
  delete extra.surfaceOp
  await writeFile(scene.logs.get(h2.id), encodeLog(local.header, [...local.events, extra]))
  const nextPlan = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(nextPlan.entries[0].status, 'local-newer')
  const next = await executeCapability(scene.registry.get('backup.sync-apply'), scene.ctx, args)
  assert.equal(next.failures.length, 0, JSON.stringify(next.failures, null, 2))
  assert.equal(next.exported.length, 1)
  assert.equal(next.exported[0].imagesOffloaded, 0)
  const packageFinal = parseLog(await readFile(next.exported[0].file))
  assert.equal(packageFinal.events.length, raw.length + 2)
  assert.equal(packageFinal.events.filter((item) => item.type === 'image/offload').length, 1)
  const settled = await executeCapability(scene.registry.get('backup.sync-plan'), scene.ctx, args)
  assert.equal(settled.entries[0].status, 'same')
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
