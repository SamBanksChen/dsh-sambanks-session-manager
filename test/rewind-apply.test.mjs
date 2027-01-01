/**
 * 回溯执行（L2）回归：用假服务按 DSH 0.4 的建会话口径跑 fork 路径。
 * 重点：带 seed 的新会话必须走 sessionData.create + agents.createFromData；
 * 旧版没有 sessionData 服务时仍退回 agents.create({ seed, ... })。
 *
 * 这里是手写假宿主：DSH 升级后先跑 scripts/host-contract.cjs 对齐当前宿主，再跑本文件。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'

import { createRegistry, executeCapability } from '../src/capabilities/registry.js'
import { rewindCapabilities } from '../src/capabilities/rewind.js'

const sessionId = 'session-aaaaaaaa-0000-0000-0000-000000000001'
const header = {
  type: 'session',
  version: 4,
  id: sessionId,
  createdAt: 1764800000000,
  cwd: 'D:/ws',
  isSeeded: false,
  delegationDepth: 0,
}

/** 两轮完整会话：turn 1 = seq 0..3，turn 2 = seq 4..7。 */
const events = [
  { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
  {
    type: 'user/message', seq: 1, time: 2,
    data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '第一问' }] },
  },
  {
    type: 'assistant/message', seq: 2, time: 3,
    data: { turn: 1, step: 1, message: { role: 'assistant', id: 'msg-1', content: [{ type: 'text', text: '答一' }] } },
  },
  { type: 'turn/end', seq: 3, time: 4, data: { turn: 1, reason: { kind: 'completed' } } },
  { type: 'turn/start', seq: 4, time: 5, data: { turn: 2 } },
  {
    type: 'user/message', seq: 5, time: 6,
    data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '第二问' }] },
  },
  {
    type: 'assistant/message', seq: 6, time: 7,
    data: { turn: 2, step: 1, message: { role: 'assistant', id: 'msg-2', content: [{ type: 'text', text: '答二' }] } },
  },
  { type: 'turn/end', seq: 7, time: 8, data: { turn: 2, reason: { kind: 'completed' } } },
]

async function runFork({ legacy = false } = {}) {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  process.env.DSH_HOME = await mkdtemp(join(base, 'rewind-apply-'))
  const calls = { sessionDataCreate: [], createFromData: [], legacyCreate: [], emitted: [] }
  const live = { header, snapshotEvents: () => events, running: false }
  const handle = {
    agent: { session: { id: '' }, followup() { throw new Error('defer=true 时不应 followup') } },
    dispose: async () => {},
  }
  const dataSentinel = { kind: 'fake-session-data' }
  const services = {
    sessions: {
      get: (id) => (id === sessionId ? live : handle.agent.session.id === id ? handle.agent.session : undefined),
      flush: async () => true,
    },
    agents: {
      get: () => undefined,
      create: async (options) => {
        calls.legacyCreate.push(options)
        if (!legacy) throw new Error('DSH 0.4 不允许带 seed 调用 agents.create')
        handle.agent.session.id = options.sessionId
        return handle
      },
      createFromData: async (data, options) => {
        if (legacy) throw new Error('旧宿主不应走 createFromData')
        calls.createFromData.push({ data, options })
        return handle
      },
    },
    sessionQuery: { listSessions: async () => [{ header, live: true }] },
  }
  if (!legacy) {
    services.sessionData = {
      create: async (sessionHeader, options) => {
        calls.sessionDataCreate.push({ header: sessionHeader, options })
        handle.agent.session.id = sessionHeader.id
        return dataSentinel
      },
    }
  }
  const ctx = { get: (key) => services[key], emit: (name, payload) => calls.emitted.push({ name, payload }) }
  const registry = createRegistry()
  for (const capability of rewindCapabilities()) registry.register(capability)
  const result = await executeCapability(registry.get('rewind.apply'), ctx, {
    id: sessionId,
    mode: 'fork',
    defer: true,
    provider: 'deepseek',
    model: 'deepseek-chat',
  })
  return { result, calls, dataSentinel, handle }
}

test('回溯执行（DSH 0.4）：sessionData.create + agents.createFromData 建分支，不用带 seed 的 agents.create', async () => {
  const { result, calls, dataSentinel } = await runFork()
  assert.equal(result.ok, true)
  assert.equal(result.mode, 'fork')
  assert.equal(result.deferred, true)
  assert.equal(result.draftText, '第二问')
  assert.equal(calls.legacyCreate.length, 0, '不应调用只建空会话的 agents.create')
  assert.equal(calls.sessionDataCreate.length, 1)
  assert.equal(calls.createFromData.length, 1)
  assert.equal(calls.createFromData[0].data, dataSentinel, 'createFromData 应收到 sessionData.create 产出的可写数据')

  const { header: created, options } = calls.sessionDataCreate[0]
  assert.equal(created.version, 4)
  assert.equal(created.id, result.sessionId)
  assert.match(created.id, /^session-[0-9a-f-]{36}$/)
  assert.equal(typeof created.createdAt, 'number')
  assert.equal(created.isSeeded, true)
  assert.equal(created.cwd, 'D:/ws')
  assert.equal(created.delegationDepth, 0)
  assert.equal('type' in created, false, 'SessionHeader 不带日志行包装字段 type')
  assert.equal('parentSession' in created, false, '分支是独立根会话')
  assert.equal('origin' in created, false)

  assert.equal(options.inheritedEventCount, 4, '目标轮 startSeq=4，继承前缀长度 4')
  assert.equal(options.seed.length, 6, '前缀 4 + 继承 cut + 回溯标记')
  assert.deepEqual(options.seed.slice(0, 4), events.slice(0, 4), '前缀事件原样保留')
  assert.deepEqual(options.seed[4], {
    type: 'session/end-seed', seq: 4, time: options.seed[4].time, data: { inherited: true },
  })
  assert.equal(options.seed[5].type, 'session-manager/rewind')
  assert.equal(options.seed[5].ignorable, true)
  assert.equal(options.seed[5].seq, 5)
  assert.equal(options.seed[5].data.kind, 'fork')

  const passed = calls.createFromData[0].options
  assert.equal(typeof passed.setup, 'function')
  assert.equal(passed.agentOptions.provider, 'deepseek')
  assert.equal(passed.agentOptions.model, 'deepseek-chat')
  assert.ok(calls.emitted.some((item) => item.name === 'api-session/added' && item.payload.sessionId === result.sessionId))
})

test('回溯执行（旧宿主）：没有 sessionData 服务时退回 agents.create({ seed, ... })', async () => {
  const { result, calls } = await runFork({ legacy: true })
  assert.equal(result.ok, true)
  assert.equal(calls.sessionDataCreate.length, 0)
  assert.equal(calls.createFromData.length, 0)
  assert.equal(calls.legacyCreate.length, 1)
  const options = calls.legacyCreate[0]
  assert.equal(options.sessionId, result.sessionId)
  assert.equal(options.meta.isSeeded, true)
  assert.equal(options.meta.cwd, 'D:/ws')
  assert.equal(options.inheritedEventCount, 4)
  assert.equal(options.seed.length, 6)
})
