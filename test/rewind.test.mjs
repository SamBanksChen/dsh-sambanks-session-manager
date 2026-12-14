import test from 'node:test'
import assert from 'node:assert/strict'

import { buildInPlaceTail, buildRewindSeed, countPriorRewinds } from '../src/domain/rewind.js'
import { checkDenseSeq, computeCut } from '../src/kernel/seed.js'

/** 两轮完整会话：turn 1 = seq 0..2，turn 2 = seq 3..5。 */
const events = [
  { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
  { type: 'user/message', seq: 1, time: 2, data: { role: 'user', content: [{ type: 'text', text: '第一问' }] } },
  { type: 'turn/end', seq: 2, time: 3, data: { turn: 1, reason: { kind: 'completed' } } },
  { type: 'turn/start', seq: 3, time: 4, data: { turn: 2 } },
  { type: 'user/message', seq: 4, time: 5, data: { role: 'user', content: [{ type: 'text', text: '第二问' }] } },
  { type: 'turn/end', seq: 5, time: 6, data: { turn: 2, reason: { kind: 'completed' } } },
]

const turn2 = { turn: 2, startSeq: 3, endSeq: 5 }

test('原地回溯：保留前缀原 seq，只在末尾追加一条标记', () => {
  const tail = buildInPlaceTail({
    events,
    target: turn2,
    targetEventSeq: 4,
    count: 1,
    removedTurns: 1,
    sessionId: 'session-test-0001',
    now: 999,
  })
  assert.deepEqual(tail.events.slice(0, 3), events.slice(0, 3), '前缀必须逐字节保留（含 seq / time）')
  assert.equal(tail.events.length, 4)
  assert.equal(tail.boundary, 3)
  assert.equal(tail.markerSeq, 3)

  const marker = tail.events[3]
  assert.equal(marker.type, 'session-manager/rewind')
  assert.equal(marker.ignorable, true, '自定义事件必须带 ignorable，否则 DSH 拒绝整份日志')
  assert.equal(marker.seq, 3, '标记接在前缀之后，seq 才能保持稠密')
  assert.equal(marker.data.kind, 'replace')
  assert.equal(marker.data.inPlace, true)
  assert.equal(marker.data.count, 1)
  assert.equal(marker.data.targetTurn, 2)
  assert.equal(marker.data.targetEventSeq, 4)
  assert.equal(marker.data.removedTurns, 1)
  assert.equal(marker.data.removedEvents, 3)
  assert.equal(marker.data.source, 'ui')

  // 不写 replaces / sourceSessionId：同 id 指向自己会被轮次图当成 ghost 分支。
  assert.equal('replaces' in marker.data, false)
  assert.equal('sourceSessionId' in marker.data, false)

  assert.equal(checkDenseSeq(tail.events).ok, true, '截断后的日志必须 seq 稠密')
  assert.equal(computeCut(tail.events), -1, '非 seeded 会话不该出现 inherited 切点')
})

test('原地回溯：第 1 轮 → 前缀为空，只剩一条标记', () => {
  const tail = buildInPlaceTail({
    events,
    target: { turn: 1, startSeq: 0, endSeq: 2 },
    targetEventSeq: 1,
    count: 1,
    removedTurns: 2,
    now: 999,
  })
  assert.equal(tail.events.length, 1)
  assert.equal(tail.events[0].seq, 0)
  assert.equal(tail.events[0].data.removedTurns, 2)
  assert.equal(tail.events[0].data.removedEvents, 6)
  assert.equal(checkDenseSeq(tail.events).ok, true)
})

test('原地回溯：同一会话重复截断时计数递增', () => {
  const first = buildInPlaceTail({ events, target: turn2, count: 1, removedTurns: 1, now: 1 })
  // 原地标记正好落在 target.startSeq 上，所以上界要 +1 才数得到它。
  const count = countPriorRewinds(first.events, turn2.startSeq + 1) + 1
  assert.equal(count, 2, '第二次原地回溯要数到已有 replace 标记')

  const second = buildInPlaceTail({ events: first.events, target: turn2, count, removedTurns: 0, now: 2 })
  assert.equal(second.events.at(-1).data.count, 2)
  assert.equal(checkDenseSeq(second.events).ok, true)
})

test('原地回溯：前缀不连续直接拒绝', () => {
  const broken = events.map((event) => (event.seq === 2 ? { ...event, seq: 7 } : event))
  assert.throws(
    () => buildInPlaceTail({ events: broken, target: turn2, count: 1, removedTurns: 1 }),
    /不是连续事件/,
  )
})

test('对照：新 id 的 seed 会插继承 cut 并重排 seq，原地回溯不会', () => {
  const seedPlan = buildRewindSeed({
    events,
    target: turn2,
    targetEventSeq: 4,
    mode: 'replace',
    count: 1,
    removedTurns: 1,
    sourceSessionId: 'session-source',
    replaces: 'session-source',
    now: 999,
  })
  assert.equal(seedPlan.seed.length, 5, '前缀 3 + 继承 cut + 标记')
  assert.equal(seedPlan.seed[3].type, 'session/end-seed')
  assert.equal(seedPlan.inheritedEventCount, 3)
  assert.equal(seedPlan.seed.at(-1).data.replaces, 'session-source')

  const tail = buildInPlaceTail({ events, target: turn2, count: 1, removedTurns: 1, now: 999 })
  assert.equal(tail.events.length, 4, '原地截断不插继承 cut')
  assert.equal(tail.events.some((event) => event.type === 'session/end-seed'), false)
})
