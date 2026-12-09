/**
 * 维护能力测试：幽灵报告（磁盘幽灵 + 悬空子会话登记）与显式清理。
 *
 * 全部在临时 DSH_HOME 里造真 zstd 日志跑，不碰本机真实会话。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { encodeLog, parseLog } from '../src/kernel/codec.js'
import { catalogEntries, checkSeqRefs, renumberSeq, withoutCatalog } from '../src/domain/dangling.js'
import { createRegistry, executeCapability } from '../src/capabilities/registry.js'
import { maintenanceCapabilities } from '../src/capabilities/maintenance.js'

const T0 = 1764800000000
const PARENT = 'session-parent-0001'
const ALIVE_CHILD = 'aaaa1111-2222-3333-4444-555566667777'
const DEAD_CHILD = 'bbbb1111-2222-3333-4444-555566667777'

/** 只含白名单字段的头行（多一个字段 DSH 就判 corrupt）。 */
function headerOf(id, extra = {}) {
  return { type: 'session', version: 4, id, createdAt: T0, isSeeded: false, delegationDepth: 0, ...extra }
}

/**
 * 造一份带子会话登记的父日志事件流（seq 稠密）。
 * 故意塞进三类跨事件 seq 引用（sourceEventSeqs / messageSeqs / requestSeq）：
 * 重编号必须一起改，否则 DSH 读的时候判 `corrupt session log`。
 */
function parentEvents() {
  const events = []
  const push = (type, data, extra = {}) => events.push({ type, seq: events.length, time: T0 + events.length, ...extra, data })
  push('user/message', { message: { id: 'm-1' } }) // 0
  push('session/title', { title: '父会话', messageSeqs: [0] }) // 1
  push('subagent/catalog', { version: 3, childId: ALIVE_CHILD, childCreatedAt: T0, mode: 'continuable', label: '还活着的子会话', name: 'agent-1' }) // 2
  push('tool/call', { toolCallId: 'c-1', name: 'read' }) // 3
  push('tool/result', { toolCallId: 'c-1' }, { sourceEventSeqs: [3] }) // 4
  push('subagent/catalog', { version: 3, childId: DEAD_CHILD, childCreatedAt: T0, mode: 'continuable', label: '已删除的子会话', name: 'agent-2' }) // 5 ← 要删的
  push('plugin:translator/request', { purpose: 'translate' }) // 6（request 自己不写 requestSeq）
  push('plugin:translator/result', { requestSeq: 6 }) // 7
  push('step/start', { step: 1 }) // 8
  push('turn/end', { turn: 1 }) // 9
  return events
}

/** 造一个临时 DSH_HOME + 工作区，返回路径与造会话的助手。 */
async function makeScene({ parentLive = false, loaded = false } = {}) {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  const root = await mkdtemp(join(base, 'session-manager-gc-'))
  const home = join(root, 'dsh-home')
  const workspace = join(root, 'workspace')
  const project = join(home, 'sessions', '--D-~0025workspace--')
  const parentDir = join(project, PARENT)
  const aliveDir = join(project, ALIVE_CHILD)
  await mkdir(parentDir, { recursive: true })
  await mkdir(aliveDir, { recursive: true })
  await mkdir(workspace, { recursive: true })
  const parentLog = join(parentDir, 'session.v4.jsonl.zstd')
  const parentBuffer = encodeLog(headerOf(PARENT, { cwd: workspace }), parentEvents())
  await writeFile(parentLog, parentBuffer)
  await writeFile(
    join(aliveDir, 'session.v4.jsonl.zstd'),
    encodeLog(headerOf(ALIVE_CHILD, { parentSession: PARENT, origin: 'subagent', delegationDepth: 1 }), [
      { type: 'user/message', seq: 0, time: T0, data: { message: { id: 'm-2' } } },
    ]),
  )
  const detached = []
  const ctx = {
    get: (key) =>
      ({
        sessionQuery: {
          listSessions: async () => [
            { header: headerOf(PARENT, { cwd: workspace }), live: parentLive, persisted: true },
            {
              header: headerOf(ALIVE_CHILD, { parentSession: PARENT, origin: 'subagent', delegationDepth: 1 }),
              live: false,
              persisted: true,
            },
          ],
        },
        sessions: {
          get: (id) => (loaded && id === PARENT ? { id: PARENT } : undefined),
          flush: async () => {},
          liveEntryFor: (session) => session,
          detachEntered: (entry) => detached.push(entry.id),
        },
        workingDirectory: { defaultDirectory: workspace },
      })[key],
  }
  const registry = createRegistry()
  for (const capability of maintenanceCapabilities()) registry.register(capability)
  return { root, home, workspace, parentDir, parentLog, parentBuffer, ctx, registry, detached }
}

/** 在临时 DSH_HOME 下跑一段测试。 */
async function withHome(home, task) {
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    return await task()
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
}

test('dangling：剔除登记后重编号，跨事件 seq 引用一起改，压缩块/未知字段直接拒绝', () => {
  const events = parentEvents()
  const { events: kept, removed } = withoutCatalog(events, [DEAD_CHILD])
  assert.equal(removed.length, 1)
  assert.equal(removed[0].seq, 5)
  const { events: renumbered, changed } = renumberSeq(kept)
  assert.equal(changed, true)
  assert.deepEqual(
    renumbered.map((event) => event.seq),
    renumbered.map((_, index) => index),
  )
  assert.deepEqual(
    catalogEntries(renumbered).map((entry) => entry.childId),
    [ALIVE_CHILD],
  )
  // tool/result 仍指向它自己的 tool/call（删掉的事件在它前面，引用要跟着前移）
  const result = renumbered.find((event) => event.type === 'tool/result')
  assert.equal(result.seq, 4)
  assert.deepEqual(result.sourceEventSeqs, [3])
  // plugin 结果里的 requestSeq 指向被删事件之后的那条 request（旧 6 → 新 5）
  const pluginResult = renumbered.find((event) => event.type === 'plugin:translator/result')
  assert.equal(pluginResult.seq, 6)
  assert.equal(pluginResult.data.requestSeq, 5)
  assert.deepEqual(renumbered.find((event) => event.type === 'session/title').data.messageSeqs, [0])
  assert.equal(checkSeqRefs(renumbered).ok, true)

  assert.throws(() => renumberSeq([{ type: 'assistant/chunk', firstSeq: 0, eventCount: 3 }]), /压缩块/)
  assert.throws(() => renumberSeq([{ type: 'x', seq: 0, data: { otherSeq: 0 } }]), /未识别的 seq 引用字段/)
  // 引用指向被剔除的事件：无法保持语义，拒绝
  const withRef = parentEvents().concat([{ type: 'note/ref', seq: 10, data: {}, sourceEventSeqs: [5] }])
  const trimmed = withoutCatalog(withRef, [DEAD_CHILD])
  assert.throws(() => renumberSeq(trimmed.events), /指向已剔除的事件/)
})

test('gc：报告悬空子会话登记，并标出是否还有可还原副本', async () => {
  const scene = await makeScene()
  await withHome(scene.home, async () => {
    const backup = join(scene.workspace, 'SessionsExport', 'backup', `${DEAD_CHILD.slice(0, 8)}-20261209-1200.jsonl.zstd`)
    await mkdir(join(scene.workspace, 'SessionsExport', 'backup'), { recursive: true })
    await writeFile(backup, Buffer.from('backup-bytes'))

    const report = await executeCapability(scene.registry.get('maintenance.gc-report'), scene.ctx, {})
    assert.equal(report.ghostCount, 0)
    assert.equal(report.danglingCount, 1)
    const item = report.dangling[0]
    assert.equal(item.childId, DEAD_CHILD)
    assert.equal(item.parentId, PARENT)
    assert.equal(item.label, '已删除的子会话')
    assert.equal(item.restorable, true)
    assert.deepEqual(item.copies, [`${DEAD_CHILD.slice(0, 8)}-20261209-1200.jsonl.zstd`])
  })
})

test('gc-clean：删掉悬空登记、全量重编号、备份原日志，再扫就干净了', async () => {
  const scene = await makeScene()
  await withHome(scene.home, async () => {
    const before = parseLog(scene.parentBuffer)
    const result = await executeCapability(scene.registry.get('maintenance.gc-clean'), scene.ctx, { ids: [DEAD_CHILD] })
    assert.deepEqual(result.failures, [])
    assert.equal(result.cleaned.length, 0)
    assert.equal(result.rewritten.length, 1)
    assert.deepEqual(result.rewritten[0].removed, [DEAD_CHILD])
    assert.equal(result.rewritten[0].eventsBefore, before.events.length)
    assert.equal(result.rewritten[0].eventsAfter, before.events.length - 1)

    const after = parseLog(await readFile(scene.parentLog))
    assert.deepEqual(
      after.events.map((event) => event.seq),
      after.events.map((_, index) => index),
      'seq 必须重新稠密',
    )
    assert.deepEqual(
      catalogEntries(after.events).map((entry) => entry.childId),
      [ALIVE_CHILD],
    )
    // 除被删的登记外，其余事件的内容与顺序都不变（seq 与 seq 引用重排不算）。
    const shape = (events) =>
      events.map(({ seq, sourceEventSeqs, ...rest }) => {
        const data = rest.data && typeof rest.data === 'object' ? { ...rest.data } : rest.data
        if (data && typeof data === 'object') {
          delete data.requestSeq
          delete data.messageSeqs
        }
        return { ...rest, data }
      })
    const keptBefore = shape(before.events.filter((event) => event.data?.childId !== DEAD_CHILD))
    assert.deepEqual(shape(after.events), keptBefore)

    const backupNames = await readdir(join(scene.workspace, 'SessionsExport', 'backup')).catch(() => [])
    assert.deepEqual(backupNames, [], '改写不再留备份文件')

    const again = await executeCapability(scene.registry.get('maintenance.gc-report'), scene.ctx, {})
    assert.equal(again.danglingCount, 0)
    const twice = await executeCapability(scene.registry.get('maintenance.gc-clean'), scene.ctx, { ids: [DEAD_CHILD] })
    assert.equal(twice.rewritten.length, 0)
    assert.match(twice.failures[0].reason, /没有该会话目录/)
  })
})

test('gc-clean：父会话正在运行时拒绝改写日志', async () => {
  const scene = await makeScene({ parentLive: true })
  await withHome(scene.home, async () => {
    const result = await executeCapability(scene.registry.get('maintenance.gc-clean'), scene.ctx, { ids: [DEAD_CHILD] })
    assert.equal(result.rewritten.length, 0)
    assert.equal(result.failures.length, 1)
    assert.match(result.failures[0].reason, /正在运行/)
    assert.deepEqual(await readFile(scene.parentLog), scene.parentBuffer, '日志必须原样不动')
  })
})

test('gc-clean：父会话还加载在内存里时拒绝改写（清完也要重启才生效）', async () => {
  const scene = await makeScene({ loaded: true })
  await withHome(scene.home, async () => {
    const report = await executeCapability(scene.registry.get('maintenance.gc-report'), scene.ctx, {})
    assert.equal(report.dangling[0].parentLive, true)

    const result = await executeCapability(scene.registry.get('maintenance.gc-clean'), scene.ctx, { ids: [DEAD_CHILD] })
    assert.equal(result.rewritten.length, 0)
    assert.match(result.failures[0].reason, /加载在 DSH 内存里/)
    assert.deepEqual(await readFile(scene.parentLog), scene.parentBuffer, '日志必须原样不动')

    // detach=true 时先卸载再改写
    const forced = await executeCapability(scene.registry.get('maintenance.gc-clean'), scene.ctx, {
      ids: [DEAD_CHILD],
      detach: true,
    })
    assert.deepEqual(forced.failures, [])
    assert.deepEqual(forced.detached, [PARENT])
    assert.deepEqual(scene.detached, [PARENT])
    assert.equal(forced.rewritten.length, 1)
    const after = parseLog(await readFile(scene.parentLog))
    assert.deepEqual(catalogEntries(after.events).map((entry) => entry.childId), [ALIVE_CHILD])
  })
})

test('gc-clean：磁盘幽灵这条老路径删目录且不留备份', async () => {
  const scene = await makeScene()
  const ghost = 'cccc9999-8888-7777-6666-555544443333'
  await withHome(scene.home, async () => {
    const ghostDir = join(scene.home, 'sessions', '--D-~0025workspace--', ghost)
    await mkdir(ghostDir, { recursive: true })
    await writeFile(join(ghostDir, 'session.v4.jsonl.zstd'), Buffer.from('ghost-bytes'))

    const result = await executeCapability(scene.registry.get('maintenance.gc-clean'), scene.ctx, { ids: [ghost] })
    assert.deepEqual(result.failures, [])
    assert.equal(result.cleaned.length, 1)
    assert.equal(result.cleaned[0].removed, true)
    await assert.rejects(() => stat(ghostDir))
    const names = await readdir(join(scene.workspace, 'SessionsExport', 'backup')).catch(() => [])
    assert.deepEqual(names, [], '幽灵清理不再写备份')
  })
})
