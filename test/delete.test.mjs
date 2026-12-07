/**
 * 删除管线测试：用假服务 + 临时目录跑「备份 → 删目录 → 清登记」，不碰真实会话。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { createRegistry, executeCapability } from '../src/capabilities/registry.js'
import { deleteCapabilities } from '../src/capabilities/delete.js'

const header = {
  type: 'session',
  version: 4,
  id: 'session-fake-0001',
  createdAt: 1764800000000,
  isSeeded: false,
  delegationDepth: 0,
}

/** 造一个最小上下文。 */
function fakeCtx({ cwd, logPath, headers, detached }) {
  const services = {
    sessionPersistence: {
      stat: async (id) => (id === header.id ? { location: { path: logPath }, sizeBytes: 10 } : undefined),
    },
    sessionQuery: {
      listSessions: async () => headers.map((item) => ({ header: item, live: false, persisted: true })),
    },
    workspaceRegistry: {
      list: () => [{ id: 'ws-1', path: cwd, sessionIds: [header.id], detachSession: async (id) => detached.push(id) }],
      unarchiveSession: async () => {},
      unpinSession: async () => {},
    },
    agents: { get: () => undefined },
  }
  return { get: (key) => services[key] }
}

test('删除：先备份、再删会话目录、并移出工作区登记', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const root = await mkdtemp(join(base, 'session-manager-test-'))
  const sessionDir = join(root, 'sessions', 'project-a', header.id)
  await mkdir(sessionDir, { recursive: true })
  const logPath = join(sessionDir, 'session.v4.jsonl.zstd')
  await writeFile(logPath, Buffer.from('fake'))

  const detached = []
  const ctx = fakeCtx({
    cwd: root,
    logPath,
    headers: [{ ...header, cwd: root }],
    detached,
  })

  const registry = createRegistry()
  for (const capability of deleteCapabilities()) registry.register(capability)
  const result = await executeCapability(registry.get('lifecycle.delete'), ctx, { ids: [header.id] })

  assert.equal(result.failures.length, 0, JSON.stringify(result.failures))
  assert.equal(detached.includes(header.id), true, '应从工作区摘除')
  await assert.rejects(() => stat(sessionDir), '会话目录应被删除')

  const backup = result.deleted[0].backupFile
  assert.ok(backup && backup.includes('SessionsExport'), `备份路径不对：${backup}`)
  assert.equal((await readFile(backup)).toString(), 'fake')
})

test('删除：运行中的会话拒绝删除', async () => {
  const registry = createRegistry()
  for (const capability of deleteCapabilities()) registry.register(capability)
  const services = {
    sessionPersistence: { stat: async () => ({ location: { path: join(process.cwd(), 'nope.zstd') } }) },
    sessionQuery: { listSessions: async () => [{ header: { ...header, id: 'session-busy' } }] },
    workspaceRegistry: { list: () => [] },
    agents: { get: () => ({ id: 'session-busy', busy: true }) },
  }
  const ctx = { get: (key) => services[key] }
  const result = await executeCapability(registry.get('lifecycle.delete'), ctx, { ids: ['session-busy'] })
  assert.equal(result.failures.length, 1, JSON.stringify(result))
  assert.match(result.failures[0].reason, /正在运行/)
})
