/**
 * 同步测试：包命名、计划状态（一致 / 本地较新 / 包较新 / 仅本地 / 仅包）与执行方向。
 * 用假服务 + 临时目录，不碰真实会话与 profile。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, stat, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { createRegistry, executeCapability } from '../src/capabilities/registry.js'
import { importCapabilities } from '../src/capabilities/import.js'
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
        },
      ],
    },
    agents: { get: () => undefined },
    sessions: { get: () => undefined },
  }
  return {
    get: (key) => services[key],
    emit: () => {},
  }
}

async function writeLog(dir, header, events, mtimeMs) {
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'session.v4.jsonl.zstd')
  await writeFile(file, encodeLog(header, events))
  if (typeof mtimeMs === 'number') {
    const at = new Date(mtimeMs / 1000)
    await utimes(file, at, at)
  }
  return file
}

async function writePackage(file, header, events, mtimeMs) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, encodeLog({ ...header, cwd: undefined }, events))
  if (typeof mtimeMs === 'number') {
    const at = new Date(mtimeMs / 1000)
    await utimes(file, at, at)
  }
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

test('同步计划：按 id 配对、hash/mtime 判新旧、含子会话与仅包', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = await mkdtemp(join(base, 'sync-home-'))
  const workspacePath = await mkdtemp(join(base, 'sync-ws-'))
  process.env.DSH_HOME = home

  const old = Date.parse('2026-12-01T00:00:00Z')
  const newer = Date.parse('2026-12-08T00:00:00Z')
  const logs = new Map()
  const local1 = await writeLog(join(home, 'sessions', 'p1', h1.id), h1, [event(0, 'user/message', { text: 'new local' })], newer)
  const local1sub = await writeLog(join(home, 'sessions', 'p1', h1sub.id), h1sub, [event(0, 'user/message', { text: 'sub' })], newer)
  const local2 = await writeLog(join(home, 'sessions', 'p1', h2.id), h2, [event(0, 'user/message', { text: 'local only' })], newer)
  logs.set(h1.id, local1)
  logs.set(h1sub.id, local1sub)
  logs.set(h2.id, local2)

  const exportRoot = join(workspacePath, 'SessionsExport')
  // 包比本地旧：本地较新 → 下次同步导出。
  await writePackage(join(exportRoot, 'A', 'old-name.jsonl.zstd'), h1, [event(0, 'user/message', { text: 'old package' })], old)
  // 子会话包也比本地旧。
  await writePackage(join(exportRoot, 'A', 'sub-old.jsonl.zstd'), h1sub, [event(0, 'user/message', { text: 'sub old' })], old)
  // 只存在于包里的会话。
  await writePackage(join(exportRoot, 'A', 'restored.jsonl.zstd'), h3, [event(0, 'user/message', { text: 'from package' })], newer)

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
            children: [
              { id: `node-${h1.id}`, type: 'session', sessionId: h1.id },
              { id: `node-${h2.id}`, type: 'session', sessionId: h2.id },
            ],
          },
        ],
      },
    },
  })

  const ctx = fakeContext({ root: home, workspacePath, logs, created: [] })
  const registry = createRegistry()
  for (const capability of syncCapabilities()) registry.register(capability)
  const plan = await executeCapability(registry.get('backup.sync-plan'), ctx, {
    workspaceId: 'ws-1',
    nodeId: 'folder-a',
  })

  const byId = new Map(plan.entries.map((entry) => [entry.sessionId, entry]))
  assert.equal(byId.get(h1.id).status, 'local-newer')
  assert.equal(byId.get(h1.id).children.length, 1, '应包含子智能体')
  assert.equal(byId.get(h1.id).children[0].status, 'local-newer')
  assert.equal(byId.get(h2.id).status, 'local-only')
  assert.equal(byId.get(h3.id).status, 'package-only')
  assert.equal(plan.summary.localNewer >= 1, true)
  assert.equal(plan.summary.localOnly, 1)
  assert.equal(plan.summary.packageOnly, 1)
  assert.equal(plan.summary.subagents, 1)
})

test('同步执行：包较新时覆盖本地、先备份旧日志，且之后判为一致', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = await mkdtemp(join(base, 'sync-overwrite-home-'))
  const workspacePath = await mkdtemp(join(base, 'sync-overwrite-ws-'))
  process.env.DSH_HOME = home

  const old = Date.parse('2026-12-01T00:00:00Z')
  const newer = Date.parse('2026-12-08T00:00:00Z')
  const logs = new Map()
  const created = []
  const local2 = await writeLog(join(home, 'sessions', 'p1', h2.id), h2, [event(0, 'user/message', { text: 'old local' })], old)
  logs.set(h2.id, local2)

  const exportRoot = join(workspacePath, 'SessionsExport')
  const packageFile = join(exportRoot, 'A', 'newer.jsonl.zstd')
  await writePackage(packageFile, h2, [event(0, 'user/message', { text: 'new package' })], newer)
  assert.ok(packageFile)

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
            children: [{ id: `node-${h2.id}`, type: 'session', sessionId: h2.id }],
          },
        ],
      },
    },
  })

  const ctx = fakeContext({ root: home, workspacePath, logs, created, headerList: [h2] })
  const registry = createRegistry()
  for (const capability of syncCapabilities()) registry.register(capability)

  const result = await executeCapability(registry.get('backup.sync-apply'), ctx, {
    workspaceId: 'ws-1',
    nodeId: 'folder-a',
  })
  assert.equal(result.failures.length, 0, JSON.stringify(result.failures, null, 2))
  assert.equal(result.imported.length, 1)
  assert.equal(result.imported[0].overwritten, true)
  assert.equal(created.includes(h2.id), true)

  const backupFiles = await readFile(join(workspacePath, 'SessionsExport', 'backup', `${shortId(h2.id)}.jsonl.zstd`)).catch(() => null)
  assert.ok(backupFiles, '覆盖前应把旧日志备份到 SessionsExport/backup')

  const plan = await executeCapability(registry.get('backup.sync-plan'), ctx, {
    workspaceId: 'ws-1',
    nodeId: 'folder-a',
  })
  assert.equal(plan.entries[0].status, 'same', '导入后内容一致，不应再来回同步')
  assert.equal(plan.summary.pending, 0)
})

test('单文件导入：保留 id/谱系并挂回工作区（GUI 导入仍可用）', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = await mkdtemp(join(base, 'import-home-'))
  const workspacePath = await mkdtemp(join(base, 'import-ws-'))
  process.env.DSH_HOME = home

  const sourceDir = await mkdtemp(join(base, 'import-src-'))
  const source = join(sourceDir, 'incoming.jsonl.zstd')
  await writeFile(source, encodeLog({ ...h1, cwd: workspacePath }, [event(0, 'user/message', { text: 'hello' })]))

  const logs = new Map()
  const created = []
  const ctx = fakeContext({ root: home, workspacePath, logs, created, headerList: [] })
  const registry = createRegistry()
  for (const capability of importCapabilities()) registry.register(capability)
  const result = await executeCapability(registry.get('backup.import'), ctx, {
    path: source,
    workspace: workspacePath,
  })

  assert.equal(result.importedCount, 1, JSON.stringify(result.failures, null, 2))
  assert.equal(result.imported[0].id, h1.id, '应保留原 id')
  assert.equal(created.includes(h1.id), true)
})

test('同步执行：本地较新写包并清旧包，仅包导回成会话', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const home = await mkdtemp(join(base, 'sync-apply-home-'))
  const workspacePath = await mkdtemp(join(base, 'sync-apply-ws-'))
  process.env.DSH_HOME = home

  const old = Date.parse('2026-12-01T00:00:00Z')
  const newer = Date.parse('2026-12-08T00:00:00Z')
  const logs = new Map()
  const created = []
  const local1 = await writeLog(join(home, 'sessions', 'p1', h1.id), h1, [event(0, 'user/message', { text: 'new local' })], newer)
  logs.set(h1.id, local1)

  const exportRoot = join(workspacePath, 'SessionsExport')
  const stalePackage = join(exportRoot, 'A', 'old-name.jsonl.zstd')
  await writePackage(stalePackage, h1, [event(0, 'user/message', { text: 'old package' })], old)
  await writePackage(join(exportRoot, 'A', 'restored.jsonl.zstd'), h3, [event(0, 'user/message', { text: 'from package' })], newer)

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
            children: [{ id: `node-${h1.id}`, type: 'session', sessionId: h1.id }],
          },
        ],
      },
    },
  })

  const ctx = fakeContext({ root: home, workspacePath, logs, created, headerList: [h1] })
  const registry = createRegistry()
  for (const capability of syncCapabilities()) registry.register(capability)
  const result = await executeCapability(registry.get('backup.sync-apply'), ctx, {
    workspaceId: 'ws-1',
    nodeId: 'folder-a',
  })

  assert.equal(result.failures.length, 0, JSON.stringify(result.failures, null, 2))
  assert.equal(result.exported.length, 1)
  assert.equal(result.imported.length, 1)

  const exportedFile = result.exported[0].file
  assert.ok(exportedFile.endsWith('11111111.jsonl.zstd'), `包名不对：${exportedFile}`)
  assert.equal((await readFile(exportedFile)).equals(await readFile(local1)), true, '包应与本地日志逐字节一致')
  await assert.rejects(() => stat(stalePackage), '改名前的旧包应被清理')
  assert.equal(created.includes(h3.id), true, '仅包会话应导回')
})
