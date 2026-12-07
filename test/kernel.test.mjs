import test from 'node:test'
import assert from 'node:assert/strict'

import { splitFrames, decodeLog, parseLog, parseLogText, encodeLog } from '../src/kernel/codec.js'
import { validateHeader, normalizeHeader, rewriteHeader, isAbsolutePath } from '../src/kernel/header.js'
import { checkDenseSeq, computeCut, computeSeed, checkSeededInvariant, checkLog } from '../src/kernel/seed.js'
import { createMarker, listMarkers, validateMarkerEnvelope } from '../src/kernel/markers.js'

const header = {
  type: 'session',
  version: 4,
  id: 'session-test-0001',
  createdAt: 1764800000000,
  isSeeded: false,
  delegationDepth: 0,
  cwd: 'E:\\%DSH-workspace',
}

const events = [
  { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
  { type: 'user/message', seq: 1, time: 2, data: { role: 'user', content: [{ type: 'text', text: '你好' }] } },
  { type: 'turn/end', seq: 2, time: 3, data: { turn: 1, reason: { kind: 'completed' } } },
]

test('codec: 编码后再解码得到同一头行与事件', () => {
  const buffer = encodeLog(header, events)
  const frames = splitFrames(buffer)
  assert.equal(frames.length, 2, '必须写成两帧：帧1=头行，帧2+=事件')

  const decoded = decodeLog(buffer)
  assert.equal(decoded.frameCount, 2)
  assert.equal(decoded.skipped, 0)

  const parsed = parseLogText(decoded.text)
  assert.deepEqual(parsed.header, header)
  assert.deepEqual(parsed.events, events)

  const reparsed = parseLog(buffer)
  assert.deepEqual(reparsed.header, header)
})

test('codec: 只有头行时只写一帧', () => {
  const buffer = encodeLog(header, [])
  assert.equal(splitFrames(buffer).length, 1)
  assert.equal(parseLog(buffer).events.length, 0)
})

test('codec: 空日志与坏头行给出明确错误', () => {
  assert.throws(() => parseLogText(''), /会话日志为空/)
  assert.throws(() => parseLogText('{"type":"not-session"}\n'), /不是 session 头/)
})

test('header: 合法头通过并只保留白名单字段', () => {
  const result = validateHeader(header)
  assert.equal(result.ok, true, result.errors.join('；'))
  assert.deepEqual(normalizeHeader(header), header)
})

test('header: 白名单外字段、退役字段、相对 cwd、非法 origin 都被拒', () => {
  assert.equal(validateHeader({ ...header, extra: 1 }).ok, false)
  assert.equal(validateHeader({ ...header, sandboxMode: 'full' }).ok, false)
  assert.equal(validateHeader({ ...header, cwd: 'relative/path' }).ok, false)
  assert.equal(validateHeader({ ...header, origin: 'side' }).ok, false)
  assert.equal(validateHeader({ ...header, isSeeded: 'yes' }).ok, false)
})

test('header: 改写保留白名单字段', () => {
  const patched = rewriteHeader({ ...header, parentSession: 'session-parent', agentPreset: 'sambanks' }, { id: 'session-new' })
  assert.equal(patched.id, 'session-new')
  assert.equal(patched.parentSession, 'session-parent')
  assert.equal(patched.agentPreset, 'sambanks')
})

test('paths: 绝对路径判定覆盖 Windows/UNC/POSIX', () => {
  assert.equal(isAbsolutePath('E:\\x'), true)
  assert.equal(isAbsolutePath('\\\\server\\share'), true)
  assert.equal(isAbsolutePath('/home/x'), true)
  assert.equal(isAbsolutePath('x/y'), false)
  assert.equal(isAbsolutePath(''), false)
})

test('seed: cut 取最后一条 inherited 的 end-seed', () => {
  const seeded = [
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
    { type: 'session/end-seed', seq: 1, time: 2, data: { inherited: true } },
    { type: 'turn/start', seq: 2, time: 3, data: { turn: 2 } },
  ]
  assert.equal(computeCut(seeded), 1)
  assert.equal(computeCut([]), -1)
  assert.equal(computeCut([{ type: 'session/end-seed', seq: 0, time: 1, data: {} }]), -1)
})

test('seed: 种子必须稠密', () => {
  assert.equal(checkDenseSeq(events).ok, true)
  const gap = [events[0], { ...events[2], seq: 5 }]
  const result = checkDenseSeq(gap)
  assert.equal(result.ok, false)
  assert.match(result.errors.join(), /seq 不稠密/)
  assert.throws(() => computeSeed(gap, 6), /不稠密/)
  assert.equal(computeSeed(events, 2).seed.length, 2)
})

test('seed: isSeeded 与 inherited 标记必须一致', () => {
  const seededEvents = [
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
    { type: 'session/end-seed', seq: 1, time: 2, data: { inherited: true } },
  ]
  assert.equal(checkSeededInvariant({ ...header, isSeeded: true }, seededEvents).ok, true)
  const multiSeeded = [...seededEvents, { type: 'session/end-seed', seq: 2, time: 3, data: { inherited: true } }]
  assert.equal(checkSeededInvariant({ ...header, isSeeded: true }, multiSeeded).ok, true)
  assert.equal(computeCut(multiSeeded), 2)
  assert.equal(checkSeededInvariant(header, seededEvents).ok, false)
  assert.equal(checkSeededInvariant({ ...header, isSeeded: true }, events).ok, false)
  assert.equal(checkLog(header, events).ok, true)
})

test('markers: 标记必须带 ignorable 信封', () => {
  const marker = createMarker('branch', { sessionId: 'session-child' })
  assert.equal(marker.type, 'session-manager/branch')
  assert.equal(marker.ignorable, true)
  assert.equal(marker.data.schemaVersion, 1)
  assert.equal(validateMarkerEnvelope(marker).ok, true)
  assert.equal(validateMarkerEnvelope({ ...marker, ignorable: undefined }).ok, false)
  assert.throws(() => createMarker('nope', {}), /未知标记种类/)

  const listed = listMarkers([...events, { ...marker, seq: 3, time: 4 }])
  assert.equal(listed.length, 1)
  assert.equal(listed[0].data.sessionId, 'session-child')
})
