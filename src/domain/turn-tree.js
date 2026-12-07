/**
 * 家族 turn DAG 投影（L1，纯函数）。
 *
 * 输入是一次扫描到的家族会话（含 ghost），输出轮次节点与父子关系。
 * 子会话只保留分叉点之后的新轮次；前缀轮次不重复画。
 */

import { clip } from './turns.js'

function nodeId(sessionId, turn) {
  return `${sessionId}#t${turn}`
}

function ghostId(sessionId) {
  return `ghost:${sessionId}`
}

function clampTurn(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback
}

/**
 * @param {object} input
 * @param {string} input.rootId
 * @param {string} input.currentSessionId
 * @param {object[]} input.sessions [{ id, parentSession, createdAt, ghost, turns, marker }]
 * @returns {{ rootId, currentSessionId, nodes, sessions }}
 */
export function buildTurnTree({ rootId, currentSessionId, sessions }) {
  const byId = new Map((sessions || []).map((session) => [session.id, session]))
  const nodes = []
  const nodeMap = new Map()

  const add = (node) => {
    if (nodeMap.has(node.id)) return nodeMap.get(node.id)
    const copy = {
      prompt: '',
      response: '',
      askedAt: null,
      startedAt: null,
      endedAt: null,
      endReason: null,
      count: 0,
      removedTurns: 0,
      branchKind: null,
      deleted: false,
      ...node,
    }
    nodes.push(copy)
    nodeMap.set(copy.id, copy)
    return copy
  }

  const root = byId.get(rootId)
  let previous = null
  for (const turn of root?.turns || []) {
    const node = add({
      id: nodeId(rootId, turn.turn),
      sessionId: rootId,
      turn: turn.turn,
      parentId: previous,
      lane: rootId,
      prompt: clip(turn.user || '', 240),
      response: clip((turn.assistant || []).join('\n'), 400),
      askedAt: turn.askedAt ?? null,
      startedAt: turn.startedAt ?? null,
      endedAt: turn.endedAt ?? null,
      endReason: turn.endReason ?? null,
      current: rootId === currentSessionId,
      count: 0,
      removedTurns: 0,
      branchKind: null,
      deleted: false,
    })
    previous = node.id
  }

  const branches = (sessions || [])
    .filter((session) => session && !session.ghost && session.marker && session.id !== rootId)
    .sort((left, right) => (left.createdAt || 0) - (right.createdAt || 0))

  for (const session of branches) {
    const marker = session.marker
    const startTurn = clampTurn(marker.targetTurn, 1)
    const attachId = typeof session.parentSession === 'string' ? session.parentSession : rootId
    let parentId = null
    if (startTurn > 1) {
      parentId = nodeId(attachId, startTurn - 1)
      if (!nodeMap.has(parentId)) {
        const fallback = nodes.find((node) => node.sessionId === attachId && node.turn < startTurn)
        parentId = fallback?.id ?? null
      }
    }
    const replaces = typeof marker.replaces === 'string'
      ? marker.replaces
      : marker.kind === 'replace' && typeof marker.sourceSessionId === 'string' ? marker.sourceSessionId : undefined
    const lane = replaces || session.id

    if (replaces && !byId.has(replaces) && !nodeMap.has(ghostId(replaces))) {
      add({
        id: ghostId(replaces),
        sessionId: replaces,
        ghostSessionId: replaces,
        turn: startTurn,
        parentId,
        lane: replaces,
        prompt: '已删除的会话节点',
        response: '',
        endReason: null,
        count: marker.count || 0,
        removedTurns: marker.removedTurns || 0,
        branchKind: 'replace',
        deleted: true,
      })
    }

    let chainParent = parentId
    let first = true
    for (const turn of session.turns || []) {
      if (turn.turn < startTurn) continue
      const node = add({
        id: nodeId(session.id, turn.turn),
        sessionId: session.id,
        turn: turn.turn,
        parentId: chainParent,
        lane,
        prompt: clip(turn.user || '', 240),
        response: clip((turn.assistant || []).join('\n'), 400),
        askedAt: turn.askedAt ?? null,
        startedAt: turn.startedAt ?? null,
        endedAt: turn.endedAt ?? null,
        endReason: turn.endReason ?? null,
        current: session.id === currentSessionId,
        count: first ? marker.count || 0 : 0,
        removedTurns: first ? marker.removedTurns || 0 : 0,
        branchKind: marker.kind || null,
        deleted: false,
      })
      chainParent = node.id
      first = false
    }
  }

  const currentNodes = nodes.filter((node) => node.sessionId === currentSessionId)
  const onPath = new Set()
  let cursor = currentNodes.at(-1)
  while (cursor) {
    if (onPath.has(cursor.id)) break
    onPath.add(cursor.id)
    cursor = cursor.parentId ? nodeMap.get(cursor.parentId) : undefined
  }
  for (const node of nodes) {
    node.onPath = onPath.has(node.id)
    node.current = node.sessionId === currentSessionId
  }

  return {
    rootId,
    currentSessionId,
    nodes,
    sessions: (sessions || []).map((session) => ({
      id: session.id,
      parentSession: session.parentSession ?? null,
      createdAt: session.createdAt ?? 0,
      ghost: session.ghost === true,
      marker: session.marker ?? null,
    })),
  }
}
