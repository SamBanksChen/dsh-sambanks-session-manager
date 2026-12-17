/**
 * 历史图片省略能力（L2）：用 DSH 原生 image/offload 事件把图片换成文字占位。
 *
 * 只追加标记，不改写原始消息事件。活会话（sessions.get 有对象）走 Session.append
 * 并等一次持久化 flush；冷会话用 sessionPersistence.open(id, 'write') 追加。
 * 导入、同步导出与显式修复工具共用同一份 planner 与执行函数。
 */

import { optionalService, requireService } from '../domain/index.js'
import { planImageOffload } from '../domain/images.js'
import { recordTransaction } from '../domain/journal.js'

function summaryOf(id, mode, plan, markerSeq) {
  const added = plan.marker !== null && markerSeq !== null
  return {
    ok: true,
    id,
    mode,
    addedEvents: added ? 1 : 0,
    markerSeq: added ? markerSeq : null,
    totalImages: plan.totalImages,
    alreadyOffloaded: plan.alreadyOffloaded,
    newlyOffloaded: added ? plan.newlyOffloaded : 0,
    remainingImages: added ? 0 : plan.totalImages - plan.alreadyOffloaded,
  }
}

async function liveEvents(live) {
  if (typeof live.readEvents === 'function') return await live.readEvents()
  if (typeof live.snapshotEvents === 'function') return live.snapshotEvents()
  throw new Error('活会话不支持读取事件，无法规划图片省略')
}

/** 目标会话是否正在跑一轮（此时不往它的日志里插事件）。 */
function isBusy(ctx, id, live) {
  if (live?.running === true) return true
  const agents = optionalService(ctx, 'agents')
  const agent = agents && typeof agents.get === 'function' ? agents.get(id) : undefined
  return Boolean(agent && (agent.busy === true || agent.status === 'running' || agent.session?.running === true))
}

/**
 * 给一个会话追加原生图片省略标记；已经全部省略时不写任何东西。
 *
 * @param {object} ctx 插件上下文
 * @param {string} id 会话 id
 * @returns {Promise<{
 *   ok: true, id: string, mode: 'live'|'disk', addedEvents: number, markerSeq: number|null,
 *   totalImages: number, alreadyOffloaded: number, newlyOffloaded: number, remainingImages: number,
 * }>}
 */
export async function offloadSessionImages(ctx, id) {
  const sessionId = String(id || '').trim()
  if (!sessionId) throw new Error('id 不能为空')
  const sessions = optionalService(ctx, 'sessions')
  let live
  try {
    live = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
  } catch {
    live = undefined
  }
  if (live) {
    if (isBusy(ctx, sessionId, live)) throw new Error('会话正在运行，稍后再省略历史图片')
    const events = await liveEvents(live)
    const plan = planImageOffload(events)
    if (!plan.marker) return summaryOf(sessionId, 'live', plan, null)
    const committed = live.append('image/offload', { targets: plan.targets })
    const markerSeq = Number.isSafeInteger(committed?.seq) ? committed.seq : plan.marker.seq
    if (sessions && typeof sessions.flush === 'function') await sessions.flush(live)
    await recordTransaction({
      op: 'image-offload',
      id: sessionId,
      mode: 'live',
      markerSeq,
      totalImages: plan.totalImages,
      newlyOffloaded: plan.newlyOffloaded,
    })
    return summaryOf(sessionId, 'live', plan, markerSeq)
  }

  const persistence = requireService(ctx, 'sessionPersistence')
  if (typeof persistence.open !== 'function') throw new Error('当前 DSH 的会话持久化服务不支持追加打开，无法修复冷会话')
  const handle = await persistence.open(sessionId, 'write')
  try {
    const read = await handle.read()
    const events = Array.isArray(read?.events) ? read.events : []
    const plan = planImageOffload(events)
    if (!plan.marker) return summaryOf(sessionId, 'disk', plan, null)
    await handle.append([plan.marker])
    await handle.flush()
    await recordTransaction({
      op: 'image-offload',
      id: sessionId,
      mode: 'disk',
      markerSeq: plan.marker.seq,
      totalImages: plan.totalImages,
      newlyOffloaded: plan.newlyOffloaded,
    })
    return summaryOf(sessionId, 'disk', plan, plan.marker.seq)
  } finally {
    await handle.close()
  }
}

/**
 * 显式修复历史会话的 agent 工具（session_offload-images）。
 * 新导入/同步已有自动路径；这个工具用于升级前已经落在本机的旧会话。
 * @returns {object[]} 能力列表
 */
export function imageCapabilities() {
  return [
    {
      id: 'maintenance.offload-images',
      toolName: 'offload-images',
      description:
        '给指定会话追加 DSH 原生 image/offload 标记：当前上下文里的历史图片以后只以文字占位发给模型，不再读取本地附件。只追加一条标记事件，不改写原始消息；省略永久生效，重复调用幂等。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '会话 id（完整 session-… id）' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      meta: { destructive: true, needsConfirm: false },
      run: async (ctx, args) => offloadSessionImages(ctx, args.id),
    },
  ]
}
