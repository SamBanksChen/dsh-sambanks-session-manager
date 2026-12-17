/**
 * 回溯/分叉的纯规划（L1）：只做边界、计数、seed 组装，不碰 DSH 服务。
 */

import { blocksText, extractTurns } from './turns.js'
import { planImageOffload } from './images.js'
import { createMarker } from '../kernel/markers.js'

/** 已结束轮次（有 turn/start 与 turn/end）。 */
export function closedTurns(events) {
  return extractTurns(events).filter((turn) => turn.startSeq !== null && turn.endSeq !== null)
}

/**
 * 找到目标轮：优先 turn，其次 eventSeq，否则最后一轮。
 * @param {object[]} turns closedTurns 结果
 * @param {{ turn?: number, eventSeq?: number }} target
 */
export function findTargetTurn(turns, target = {}) {
  if (Number.isInteger(target.turn) && target.turn > 0) {
    const found = turns.find((turn) => turn.turn === target.turn)
    if (!found) throw new Error(`找不到第 ${target.turn} 轮`)
    return found
  }
  if (Number.isInteger(target.eventSeq) && target.eventSeq >= 0) {
    const found = turns.find((turn) => target.eventSeq >= turn.startSeq && target.eventSeq <= turn.endSeq)
    if (!found) throw new Error('eventSeq 不属于已结束轮次')
    return found
  }
  if (turns.length === 0) throw new Error('会话没有已结束轮次')
  return turns[turns.length - 1]
}

/** 目标轮的第一条用户消息（source.kind === 'user'）。 */
export function targetUserMessage(events, target) {
  return events.find((event) => event.type === 'user/message'
    && event.seq >= target.startSeq && event.seq <= target.endSeq
    && event.data?.source?.kind === 'user')
}

/**
 * 按助手消息 id 找回它所属的已结束轮次。
 *
 * `conversation.chat.assistant-actions` 只给 messageId，不给 turn；这里从
 * assistant/message 事件反查 turn，再交给同一套 findTargetTurn。
 */
export function findTargetByMessageId(events, turns, messageId) {
  const id = typeof messageId === 'string' ? messageId.trim() : ''
  if (id.length === 0) throw new Error('messageId 不能为空')
  const hit = events.findLast((event) => event.type === 'assistant/message'
    && (event.data?.message?.id === id || event.data?.id === id))
  if (!hit) throw new Error('找不到这条助手消息')
  const turn = hit.data && typeof hit.data.turn === 'number' ? hit.data.turn : undefined
  if (Number.isInteger(turn)) return findTargetTurn(turns, { turn })
  const found = turns.findLast((item) => item.startSeq !== null && item.endSeq !== null
    && hit.seq >= item.startSeq && hit.seq <= item.endSeq)
  if (!found) throw new Error('这条消息不属于已结束轮次')
  return found
}

/** 是否是旧版回溯写下的、会出现在对话/版本树里的 user/message 提示。 */
export function isRewindNotice(event) {
  return event?.type === 'user/message'
    && event.data?.source?.kind === 'session-manager/rewind'
    && event.data?.source?.form === 'notice'
}

/**
 * 把前缀里的旧 notice 事件换成可忽略标记，保留 seq 稠密。
 *
 * 旧版本把提示写成 user/message，第二次回溯会把它当前缀带进新分支，
 * 于是同一分支里堆出两条冲突提示。新分支只需要一条系统提示，旧事件
 * 在 seed 里降级成标记即可；源会话本身不改。
 */
export function sanitizeRewindNotices(events) {
  return events.map((event) => {
    if (!isRewindNotice(event)) return event
    return {
      ...createMarker('rewind', { kind: 'notice', convertedFrom: 'user/message' }),
      seq: event.seq,
      ...(typeof event.time === 'number' ? { time: event.time } : {}),
    }
  })
}

/**
 * 旧式“子分支”会话：只按 parentSession 找，且排除子智能体。
 *
 * 新版本的回溯/分叉不再写 parentSession（和 DSH 原生 fork 一样独立），
 * 这里只用于给旧数据提示“还有几个旧分支不会被删”，不再作为删除前置条件。
 */
export function branchChildren(headers, id) {
  return (Array.isArray(headers) ? headers : [])
    .map((record) => (record && record.header ? record.header : record))
    .filter((header) => header && header.parentSession === id && header.origin !== 'subagent')
    .map((header) => header.id)
}

/** 用户消息纯文本。 */
export function targetUserText(message) {
  return blocksText(message?.data?.content)
}

/** 是否含非文本内容（图片/文件等）。v1 不支持附件回溯。 */
export function hasUnsupportedContent(message) {
  const content = message?.data?.content
  return Array.isArray(content) && content.some((block) => block && block.type !== 'text')
}

/** 目标轮之前已有的回溯次数（只数 replace；fork 标记不计入）。 */
export function countPriorRewinds(events, beforeSeq) {
  return events.filter((event) => event.type === 'session-manager/rewind'
    && event.data?.kind === 'replace'
    && typeof event.seq === 'number' && event.seq < beforeSeq).length
}

/** 不可逆回溯的固定提示（写进新分支的系统提示，不写 user/message）。 */
export function rewindNotice(targetTurn, removedTurns) {
  return [
    '本会话是从更早的会话回溯建立的分支。',
    `用户已删除第 ${targetTurn} 轮及之后的提问与回复（共 ${removedTurns} 轮）。`,
    '工作区文件变更不会被回滚；继续前请检查相关文件，不要假设之前的操作没有发生。',
  ].join('\n')
}

/**
 * 构造 seed：prefix + inherited cut + marker。
 *
 * 不再写 user/message notice：提示由 `rewind.apply` 注册到新 agent 的
 * systemPrompt.section。前缀里旧版 notice 会被降级成可忽略标记，避免
 * 二次回溯把历史冲突提示继续带进新分支。
 *
 * 历史图片的原生 `image/offload` 也是追加在日志尾部的；截断到较早轮次时，
 * 它可能落在被删区间里，而保留的轮次仍有图片。这里在前缀 + 标记之后再规划
 * 一条原生省略（已省略的不重复），新分支不会因为截掉旧标记而重新读取缺图。
 *
 * @param {object} input
 * @param {object[]} input.events 源事件
 * @param {object} input.target 目标轮
 * @param {number} [input.targetEventSeq] 目标用户消息 seq；缺省用 turn/start
 * @param {'replace'|'fork'} input.mode
 * @param {number} input.count 本次计数（replace 已 +1；fork 为当前值）
 * @param {number} input.removedTurns 删除轮数
 * @param {string} [input.sourceSessionId] 源会话 id（写入标记）
 * @param {string} [input.replaces] replace 顶替的源会话 id
 * @param {number} [input.now] 时间戳
 */
export function buildRewindSeed({
  events, target, targetEventSeq, mode, count, removedTurns,
  sourceSessionId, replaces, now = Date.now(),
}) {
  const prefix = sanitizeRewindNotices(events.slice(0, target.startSeq))
  if (prefix.length !== target.startSeq
    || (prefix.length > 0 && prefix.at(-1)?.seq !== target.startSeq - 1)) {
    throw new Error('目标轮之前的日志前缀不是连续事件')
  }
  const seed = [...prefix, {
    type: 'session/end-seed',
    seq: prefix.length,
    time: now,
    data: { inherited: true },
  }]
  const markerSeq = seed.length
  seed.push({
    ...createMarker('rewind', {
      kind: mode,
      count,
      targetTurn: target.turn,
      targetEventSeq: Number.isInteger(targetEventSeq) ? targetEventSeq : target.startSeq,
      removedTurns: mode === 'replace' ? removedTurns : 0,
      removedEvents: mode === 'replace' ? events.length - target.startSeq : 0,
      ...(typeof sourceSessionId === 'string' ? { sourceSessionId } : {}),
      ...(typeof replaces === 'string' ? { replaces } : {}),
      source: 'ui',
    }),
    seq: markerSeq,
    time: now,
  })
  const offload = planImageOffload(seed, { now })
  const imageMarkerSeq = offload.marker ? offload.marker.seq : null
  if (offload.marker) seed.push(offload.marker)
  return {
    seed,
    inheritedEventCount: prefix.length,
    prefixLength: prefix.length,
    markerSeq,
    imageMarkerSeq,
  }
}

/**
 * 原地回溯（冷会话同 id 截断）：保留目标轮之前的原始事件（seq 不变、不重新编号、
 * 不插 `session/end-seed`），在末尾追加一条 replace 标记；若保留的上下文里还有
 * 未省略的图片，再追加一条原生 `image/offload`（原标记落在被删区间时靠它兜底）。
 *
 * 与 `buildRewindSeed` 的差别：那条路给**新会话**造种子，所以要降级旧 notice、
 * 补继承 cut、把所有 seq 从 0 重排；同 id 原地截断保留的仍是同一份日志前缀，
 * 重排反而会破坏事件之间的引用关系。
 *
 * @param {object} input
 * @param {object[]} input.events 源事件（完整日志）
 * @param {object} input.target 目标轮
 * @param {number} [input.targetEventSeq] 目标用户消息 seq；缺省用目标轮 startSeq
 * @param {number} input.count 本次计数（replace 已 +1）
 * @param {number} input.removedTurns 删除轮数
 * @param {string} [input.sessionId] 会话 id（写进标记）
 * @param {number} [input.now] 时间戳
 * @returns {{ events: object[], boundary: number, markerSeq: number, imageMarkerSeq: number|null }}
 */
export function buildInPlaceTail({
  events, target, targetEventSeq, count, removedTurns, sessionId, now = Date.now(),
}) {
  const prefix = events.slice(0, target.startSeq)
  if (prefix.length !== target.startSeq
    || (prefix.length > 0 && prefix.at(-1)?.seq !== target.startSeq - 1)) {
    throw new Error('目标轮之前的日志前缀不是连续事件')
  }
  const markerSeq = prefix.length
  const next = [
    ...prefix,
    {
      ...createMarker('rewind', {
        kind: 'replace',
        count,
        targetTurn: target.turn,
        targetEventSeq: Number.isInteger(targetEventSeq) ? targetEventSeq : target.startSeq,
        removedTurns,
        removedEvents: events.length - target.startSeq,
        // 原地回溯不换 id：不写 `sourceSessionId` / `replaces`，否则会被
        // 轮次图与幽灵扫描当成「指向自己的分支」。
        ...(typeof sessionId === 'string' ? { inPlaceOf: sessionId } : {}),
        source: 'ui',
        inPlace: true,
      }),
      seq: markerSeq,
      time: now,
    },
  ]
  const offload = planImageOffload(next, { now })
  const imageMarkerSeq = offload.marker ? offload.marker.seq : null
  if (offload.marker) next.push(offload.marker)
  return {
    events: next,
    boundary: markerSeq,
    markerSeq,
    imageMarkerSeq,
  }
}
