/**
 * 谱系（领域模型 L1，纯函数）。
 *
 * 谱系唯一真相是头行 `parentSession`；DSH 原生还有 `sessionQuery.traceSession`，
 * 这里只做本地索引上的轻量推算（用于列表归属与「同一家族」判断）。
 */

/**
 * 从一条记录往上走到根。
 * @param {string} id 起点会话
 * @param {Map<string, { parentSession?: string | null }>} byId 索引
 * @returns {{ id: string, parentSession: string | null }[]} 从根到起点的祖先链
 */
export function ancestorsOf(id, byId) {
  const chain = []
  const seen = new Set()
  let current = byId.get(id)
  if (!current) return chain
  chain.push({ id, parentSession: current.parentSession ?? null })
  while (current && typeof current.parentSession === 'string' && current.parentSession.length > 0) {
    if (seen.has(current.parentSession)) break
    seen.add(current.parentSession)
    const parent = byId.get(current.parentSession)
    if (!parent) {
      chain.push({ id: current.parentSession, parentSession: null, missing: true })
      break
    }
    chain.push({ id: current.parentSession, parentSession: parent.parentSession ?? null })
    current = parent
  }
  return chain.reverse()
}

/**
 * 同一家族（同根）的会话集合：根 + 所有后代。
 * @param {string} id 任一成员
 * @param {Map<string, { parentSession?: string | null }>} byId 索引
 * @returns {{ rootId: string, members: string[] }}
 */
export function familyOf(id, byId) {
  const chain = ancestorsOf(id, byId)
  const rootId = chain.length > 0 ? chain[0].id : id
  const members = []
  const children = new Map()
  for (const [childId, record] of byId.entries()) {
    const parent = record && typeof record.parentSession === 'string' ? record.parentSession : null
    if (!parent) continue
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(childId)
  }
  const queue = [rootId]
  const seen = new Set()
  while (queue.length > 0) {
    const current = queue.shift()
    if (seen.has(current)) continue
    seen.add(current)
    members.push(current)
    for (const child of children.get(current) || []) queue.push(child)
  }
  return { rootId, members }
}
