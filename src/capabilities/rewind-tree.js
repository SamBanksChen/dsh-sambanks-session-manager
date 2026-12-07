/**
 * 轮次图数据（L3/L2 边界的只读能力）：把家族会话投影成 turn DAG。
 *
 * 只读；不写日志、不移动树。GUI 轮次图与后续 agent 工具共用这一份投影。
 */

import { computeCut } from '../kernel/seed.js'
import { buildTurnTree } from '../domain/turn-tree.js'
import { closedTurns } from '../domain/rewind.js'
import { optionalService, requireService, resolveId } from '../domain/index.js'

async function eventsOf(ctx, id) {
  const live = optionalService(ctx, 'sessions')?.get?.(id)
  if (live) {
    return {
      events: typeof live.snapshotEvents === 'function' ? live.snapshotEvents() : live.events,
      cut: Number.isInteger(live.inheritedEventCount) ? live.inheritedEventCount : computeCut(live.events),
    }
  }
  const query = requireService(ctx, 'sessionQuery')
  const snapshot = await query.readSession(id)
  const events = Array.isArray(snapshot?.events) ? snapshot.events : []
  return { events, cut: computeCut(events) }
}

function rootOf(header, byId) {
  let current = header
  const seen = new Set()
  while (current && typeof current.parentSession === 'string' && !seen.has(current.id)) {
    seen.add(current.id)
    const parent = byId.get(current.parentSession)
    if (!parent) break
    current = parent
  }
  return current?.id
}

function ownMarker(events, cut) {
  const markers = events.filter((event) => event.type === 'session-manager/rewind'
    && typeof event.seq === 'number' && (cut < 0 || event.seq > cut))
  const event = markers.at(-1)
  if (!event) return null
  return { ...(event.data || {}), time: event.time }
}

async function turnTree(ctx, args) {
  const wanted = String(args.id || '').trim()
  if (!wanted) throw new Error('id 不能为空')
  const query = requireService(ctx, 'sessionQuery')
  const records = await query.listSessions()
  const headers = (Array.isArray(records) ? records : [])
    .map((record) => (record && record.header ? record.header : record))
    .filter((header) => header && typeof header.id === 'string')
  const byId = new Map(headers.map((header) => [header.id, header]))
  const id = resolveId([...byId.keys()], wanted)
  const target = byId.get(id)
  if (!target) throw new Error(`找不到会话 ${id}`)
  const rootId = rootOf(target, byId)
  const family = headers.filter((header) => rootOf(header, byId) === rootId)
  if (family.length > 200) throw new Error(`家族会话过多（${family.length}），轮次图暂不展开`)

  const sessions = []
  for (const header of family) {
    const { events, cut } = await eventsOf(ctx, header.id)
    const marker = ownMarker(events, cut)
    sessions.push({
      id: header.id,
      parentSession: header.parentSession ?? null,
      createdAt: header.createdAt ?? 0,
      ghost: false,
      marker,
      turns: closedTurns(events).map((turn) => ({
        turn: turn.turn,
        startSeq: turn.startSeq,
        endSeq: turn.endSeq,
        startedAt: turn.startedAt,
        askedAt: turn.askedAt,
        endedAt: turn.endedAt,
        user: turn.user,
        assistant: turn.assistant,
        endReason: turn.endReason,
      })),
    })
  }

  const known = new Set(sessions.map((session) => session.id))
  const ghosts = new Set()
  for (const session of sessions) {
    if (session.parentSession && !known.has(session.parentSession)) ghosts.add(session.parentSession)
    if (session.marker?.replaces && !known.has(session.marker.replaces)) ghosts.add(session.marker.replaces)
  }
  for (const ghost of ghosts) {
    sessions.push({
      id: ghost,
      parentSession: null,
      createdAt: 0,
      ghost: true,
      marker: null,
      turns: [],
    })
  }

  return buildTurnTree({ rootId, currentSessionId: id, sessions })
}

/** @returns {object[]} 轮次图能力 */
export function rewindTreeCapabilities() {
  return [
    {
      id: 'rewind.tree',
      toolName: 'turn-tree',
      description: '读一个会话的家族轮次图：session 前缀去重、分叉轮次、回溯 ghost、当前路径与点阵计数。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '会话 id（完整 id 或唯一前缀）' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      run: turnTree,
    },
  ]
}
