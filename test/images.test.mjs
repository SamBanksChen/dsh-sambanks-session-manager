/**
 * 历史图片省略：原生 image/offload 规划 + 冷/活会话追加。
 * 纯函数不碰 DSH；追加测试用假 Session/句柄与临时 DSH_HOME。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'

import { currentSurfaceNodes, existingImageOffloads, planImageOffload } from '../src/domain/images.js'
import { offloadSessionImages, imageCapabilities } from '../src/capabilities/image-offload.js'
import { createRegistry } from '../src/capabilities/registry.js'
import { buildInPlaceTail, buildRewindSeed } from '../src/domain/rewind.js'
import { checkDenseSeq, computeCut } from '../src/kernel/seed.js'

function attachment(name) {
  return { attachmentId: `sha256:${'b'.repeat(64)}`, mediaType: 'image/jpeg', bytes: 10, width: 2, height: 3, name }
}

function baseEvents() {
  return [
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 1, time: 2, data: { role: 'user', content: [{ type: 'text', text: '看' }, { type: 'image', attachment: attachment('a.jpg') }] }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 2, time: 3, data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '好' }] } }, surfaceOp: 'append' },
    { type: 'tool/result', seq: 3, time: 4, data: { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', content: [{ type: 'image', attachment: attachment('b.jpg') }, { type: 'image', attachment: attachment('c.jpg') }, { type: 'text', text: '两张' }] } }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 4, time: 5, data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '完' }] } }, surfaceOp: 'append' },
    { type: 'turn/end', seq: 5, time: 6, data: { turn: 1, reason: { kind: 'completed' } } },
  ]
}

test('图片省略规划：当前 surface 的用户/工具图片全部按序号列为目标，追加一条原生事件', () => {
  const events = baseEvents()
  const plan = planImageOffload(events, { now: 777 })
  assert.equal(plan.totalImages, 3)
  assert.equal(plan.alreadyOffloaded, 0)
  assert.equal(plan.newlyOffloaded, 3)
  assert.deepEqual(plan.targets, [{ seq: 1, imageIndexes: [0] }, { seq: 3, imageIndexes: [0, 1] }])
  assert.deepEqual(plan.marker, {
    type: 'image/offload',
    seq: 6,
    time: 777,
    data: { targets: [{ seq: 1, imageIndexes: [0] }, { seq: 3, imageIndexes: [0, 1] }] },
  })
  assert.equal(plan.marker.ignorable, undefined, '原生事件不是插件 ignorable 标记')
  assert.equal(plan.marker.surfaceOp, undefined, '投影事件不是 surface 消息节点')
})

test('图片省略规划：已有标记不重复，只补未省略的；再规划一次为空（幂等）', () => {
  const events = baseEvents()
  const once = planImageOffload(events, { now: 777 })
  const after = [...events, once.marker]
  const again = planImageOffload(after, { now: 888 })
  assert.equal(again.marker, null)
  assert.equal(again.totalImages, 3)
  assert.equal(again.alreadyOffloaded, 3)
  assert.equal(again.newlyOffloaded, 0)

  const partial = [...events, { type: 'image/offload', seq: 6, time: 7, data: { targets: [{ seq: 3, imageIndexes: [1] }] } }]
  const rest = planImageOffload(partial, { now: 999 })
  assert.deepEqual(rest.targets, [{ seq: 1, imageIndexes: [0] }, { seq: 3, imageIndexes: [0] }])
  assert.equal(rest.alreadyOffloaded, 1)
  assert.equal(rest.newlyOffloaded, 2)
  assert.equal(rest.marker.seq, 7)
  assert.equal(existingImageOffloads(partial).get(3).has(1), true)
})

test('图片省略规划：只看当前 surface，已被 replace 遮蔽的节点不作为目标', () => {
  const events = baseEvents()
  // 一条替换节点遮住带图的工具结果 seq 3；它自己带文本，不产生新图片目标。
  events.push({
    type: 'user/message', seq: 6, time: 7, surfaceOp: { op: 'replace', startSeq: 3, endSeq: 3 },
    data: { role: 'user', content: [{ type: 'text', text: '压缩摘要' }] },
  })
  const nodes = currentSurfaceNodes(events)
  assert.equal(nodes.has(3), false)
  assert.equal(nodes.has(1), true)
  assert.equal(nodes.has(6), true)
  const plan = planImageOffload(events, { now: 777 })
  assert.equal(plan.totalImages, 1)
  assert.deepEqual(plan.targets, [{ seq: 1, imageIndexes: [0] }])
  assert.equal(plan.marker.seq, 7)
})

test('图片省略执行：冷会话用持久化 write 句柄追加、flush；随后报告幂等', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  process.env.DSH_HOME = await mkdtemp(join(base, 'images-home-'))
  const id = 'session-images-cold'
  const original = baseEvents()
  const stored = original.map((item) => structuredClone(item))
  const calls = { append: [], flush: 0, close: 0 }
  const ctx = {
    get: (key) => {
      if (key === 'sessions') return { get: () => undefined }
      if (key === 'sessionPersistence') {
        return {
          open: async (openId, access) => {
            assert.equal(openId, id)
            assert.equal(access, 'write')
            return {
              read: async () => ({ events: stored.map((item) => structuredClone(item)) }),
              append: async (batch) => {
                calls.append.push(...batch)
                stored.push(...structuredClone(batch))
              },
              flush: async () => { calls.flush += 1 },
              close: async () => { calls.close += 1 },
            }
          },
        }
      }
      return undefined
    },
  }
  const first = await offloadSessionImages(ctx, id)
  assert.equal(first.ok, true)
  assert.equal(first.mode, 'disk')
  assert.equal(first.addedEvents, 1)
  assert.equal(first.markerSeq, original.length)
  assert.equal(first.totalImages, 3)
  assert.equal(first.newlyOffloaded, 3)
  assert.equal(first.remainingImages, 0)
  assert.equal(calls.append.length, 1)
  assert.equal(calls.append[0].type, 'image/offload')
  assert.equal(calls.flush, 1)
  assert.equal(calls.close, 1)
  assert.deepEqual(stored.slice(0, original.length), original, '旧事件未改写')
  assert.deepEqual(stored.at(-1).data, { targets: [{ seq: 1, imageIndexes: [0] }, { seq: 3, imageIndexes: [0, 1] }] })

  const second = await offloadSessionImages(ctx, id)
  assert.equal(second.addedEvents, 0)
  assert.equal(second.markerSeq, null)
  assert.equal(second.newlyOffloaded, 0)
  assert.equal(second.alreadyOffloaded, 3)
  assert.equal(second.remainingImages, 0)
  assert.equal(calls.append.length, 1, '第二次不再追加')
  assert.equal(calls.flush, 1)
  assert.equal(calls.close, 2)
})

test('图片省略执行：活会话走 Session.append 并等待 flush，不打开磁盘句柄', async () => {
  process.env.DSH_HOME = await mkdtemp(join(process.cwd(), '.build', 'tmp', 'images-live-'))
  const id = 'session-images-live'
  const events = baseEvents().map((item) => structuredClone(item))
  let flushed = 0
  let opened = 0
  const sessions = {
    get: (lookup) => (lookup === id ? live : undefined),
    flush: async (session) => { assert.equal(session, live); flushed += 1; return true },
  }
  const live = {
    running: false,
    readEvents: async () => events.map((item) => structuredClone(item)),
    append: (type, data) => {
      assert.equal(type, 'image/offload')
      const event = { type, seq: events.length, time: 12345, data: structuredClone(data) }
      events.push(event)
      return event
    },
  }
  const ctx = {
    get: (key) => {
      if (key === 'sessions') return sessions
      if (key === 'sessionPersistence') return { open: async () => { opened += 1; throw new Error('活会话不应走 open') } }
      return undefined
    },
  }
  const result = await offloadSessionImages(ctx, id)
  assert.equal(result.mode, 'live')
  assert.equal(result.addedEvents, 1)
  assert.equal(result.markerSeq, 6)
  assert.equal(result.newlyOffloaded, 3)
  assert.equal(result.remainingImages, 0)
  assert.equal(flushed, 1)
  assert.equal(opened, 0)
  assert.equal(events.at(-1).type, 'image/offload')
  assert.deepEqual(events.at(-1).data.targets, [{ seq: 1, imageIndexes: [0] }, { seq: 3, imageIndexes: [0, 1] }])
  assert.equal((await offloadSessionImages(ctx, id)).addedEvents, 0)
  assert.equal(flushed, 1)
})

/** 第 1 轮带图（seq 0..5），第 2 轮纯文本（seq 6..9）。 */
function twoTurns() {
  return [
    ...baseEvents(),
    { type: 'turn/start', seq: 6, time: 7, data: { turn: 2 } },
    { type: 'user/message', seq: 7, time: 8, data: { role: 'user', content: [{ type: 'text', text: '第二轮' }] }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 8, time: 9, data: { turn: 2, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '答' }] } }, surfaceOp: 'append' },
    { type: 'turn/end', seq: 9, time: 10, data: { turn: 2, reason: { kind: 'completed' } } },
  ]
}

test('回溯 seed：截掉尾部图片省略标记时，为保留的历史图片补一条原生省略', () => {
  const raw = twoTurns()
  const repaired = [...raw, planImageOffload(raw, { now: 100 }).marker]
  assert.equal(repaired.at(-1).type, 'image/offload')
  const plan = buildRewindSeed({
    events: repaired,
    target: { turn: 2, startSeq: 6, endSeq: 9 },
    targetEventSeq: 7,
    mode: 'replace',
    count: 1,
    removedTurns: 1,
    sourceSessionId: 'session-old',
    replaces: 'session-old',
    now: 999,
  })
  assert.equal(plan.prefixLength, 6)
  assert.equal(plan.markerSeq, 7)
  assert.equal(plan.imageMarkerSeq, 8, '原生标记接在 end-seed 与回溯标记之后')
  assert.equal(plan.seed.length, 9)
  assert.deepEqual(plan.seed.slice(0, 6), raw.slice(0, 6), '保留前缀原样不动，被删区的旧图片标记不保留')
  assert.equal(plan.seed[6].type, 'session/end-seed')
  assert.equal(plan.seed[7].type, 'session-manager/rewind')
  assert.equal(plan.seed[8].type, 'image/offload')
  assert.deepEqual(plan.seed[8].data.targets, [{ seq: 1, imageIndexes: [0] }, { seq: 3, imageIndexes: [0, 1] }])
  assert.equal(checkDenseSeq(plan.seed).ok, true)
  assert.equal(computeCut(plan.seed), 6)
  assert.equal(planImageOffload(plan.seed).marker, null, '新 seed 已全部省略，再次回溯不会叠标记')
})

test('回溯 seed：保留前缀里已有省略标记时不重复补', () => {
  const raw = twoTurns()
  const canonical = [...raw, planImageOffload(raw, { now: 100 }).marker]
  // 已带标记的规范日志继续长出新的一轮（seq 11..14）。
  canonical.push(
    { type: 'turn/start', seq: 11, time: 12, data: { turn: 3 } },
    { type: 'user/message', seq: 12, time: 13, data: { role: 'user', content: [{ type: 'text', text: '第三轮' }] }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 13, time: 14, data: { turn: 3, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: '答' }] } }, surfaceOp: 'append' },
    { type: 'turn/end', seq: 14, time: 15, data: { turn: 3, reason: { kind: 'completed' } } },
  )
  const plan = buildRewindSeed({
    events: canonical,
    target: { turn: 3, startSeq: 11, endSeq: 14 },
    targetEventSeq: 12,
    mode: 'fork',
    count: 0,
    removedTurns: 1,
    now: 999,
  })
  assert.equal(plan.imageMarkerSeq, null)
  assert.equal(plan.seed.length, 13, '前缀 11 + end-seed + rewind 标记，不再多一条')
  assert.equal(plan.seed.some((item) => item.type === 'image/offload'), true)
  assert.equal(plan.seed.filter((item) => item.type === 'image/offload').length, 1)
})

test('原地回溯：保留的图片有省略标记时照常追加，旧标记被截掉也能补回', () => {
  const raw = twoTurns()
  const repaired = [...raw, planImageOffload(raw, { now: 100 }).marker]
  const tail = buildInPlaceTail({
    events: repaired,
    target: { turn: 2, startSeq: 6, endSeq: 9 },
    targetEventSeq: 7,
    count: 1,
    removedTurns: 1,
    sessionId: 'session-in-place',
    now: 999,
  })
  assert.equal(tail.boundary, 6, 'boundary 仍指向回溯标记')
  assert.equal(tail.markerSeq, 6)
  assert.equal(tail.imageMarkerSeq, 7)
  assert.equal(tail.events.length, 8)
  assert.deepEqual(tail.events.slice(0, 6), raw.slice(0, 6))
  assert.equal(tail.events[6].type, 'session-manager/rewind')
  assert.equal(tail.events[7].type, 'image/offload')
  assert.deepEqual(tail.events[7].data.targets, [{ seq: 1, imageIndexes: [0] }, { seq: 3, imageIndexes: [0, 1] }])
  assert.equal(checkDenseSeq(tail.events).ok, true)
  assert.equal(planImageOffload(tail.events).marker, null)

  // 保留前缀里已经带有原生标记（没有落在被删区）：原地截断不重复追加。
  const firstTurn = raw.slice(0, 6)
  const canonical = [
    ...firstTurn,
    planImageOffload(firstTurn, { now: 100 }).marker,
    { type: 'turn/start', seq: 7, time: 8, data: { turn: 2 } },
    { type: 'user/message', seq: 8, time: 8, data: { role: 'user', content: [{ type: 'text', text: '第二轮' }] }, surfaceOp: 'append' },
    { type: 'turn/end', seq: 9, time: 9, data: { turn: 2, reason: { kind: 'completed' } } },
  ]
  const keep = buildInPlaceTail({
    events: canonical,
    target: { turn: 2, startSeq: 7, endSeq: 9 },
    targetEventSeq: 8,
    count: 1,
    removedTurns: 1,
    now: 999,
  })
  assert.equal(keep.imageMarkerSeq, null)
  assert.equal(keep.events.filter((item) => item.type === 'image/offload').length, 1)
  assert.equal(keep.events.at(-1).type, 'session-manager/rewind')
  assert.equal(checkDenseSeq(keep.events).ok, true)
})

test('显式修复工具已注册，空 id 拒绝', async () => {
  const registry = createRegistry()
  for (const capability of imageCapabilities()) registry.register(capability)
  assert.ok(registry.get('maintenance.offload-images'))
  assert.equal(registry.get('maintenance.offload-images').toolName, 'offload-images')
  await assert.rejects(() => offloadSessionImages({ get: () => undefined }, '  '), /id 不能为空/)
})
