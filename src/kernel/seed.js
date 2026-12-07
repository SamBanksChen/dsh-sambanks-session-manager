/**
 * 种子与继承切点（地基 L0）。
 *
 * DSH 的「分支/回溯」= 新会话 + 一段**稠密连续**的种子事件（0..n）。
 * 继承切点（cut）不写在头行里，而是由日志推导：
 *   位置 = 最后一条 `session/end-seed { inherited: true }` 的 seq。
 * 约束：
 *   - isSeeded=true  ⇒ 至少有一条该标记，cut 取最后一条（DSH 连续 fork 会留下多条）；
 *   - isSeeded=false ⇒ 不允许出现该标记。
 * 恢复 seeded 会话必须显式给 cut（inheritedEventCount），否则构造/持久化会抛错。
 */

import { validateHeader } from './header.js'

/**
 * 事件 seq 是否稠密（0..n 连续、无重复、升序）。
 * @param {object[]} events 事件数组
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function checkDenseSeq(events) {
  const errors = []
  let expected = 0
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index]
    if (!event || typeof event !== 'object') {
      errors.push(`第 ${index} 条事件不是对象`)
      continue
    }
    if (typeof event.seq !== 'number' || !Number.isInteger(event.seq)) {
      errors.push(`第 ${index} 条事件缺少整数 seq`)
      continue
    }
    if (event.seq !== expected) {
      errors.push(`seq 不稠密：期望 ${expected}，实际 ${event.seq}`)
      break
    }
    expected += 1
  }
  return { ok: errors.length === 0, errors }
}

/**
 * 继承切点：最后一条 `session/end-seed {inherited:true}` 的 seq。
 * @param {object[]} events 事件数组
 * @returns {number} 没有该标记时返回 -1
 */
export function computeCut(events) {
  let cut = -1
  for (const event of events) {
    if (event && event.type === 'session/end-seed' && event.data && event.data.inherited === true) {
      if (typeof event.seq === 'number') cut = event.seq
    }
  }
  return cut
}

/**
 * 取 `[0, boundaryExclusive)` 的种子，并校验稠密。
 * @param {object[]} events 事件数组
 * @param {number} boundaryExclusive 排他上界（回溯到第几轮之前就传那一轮之前的 seq 上界）
 * @returns {{ seed: object[], cut: number }}
 */
export function computeSeed(events, boundaryExclusive) {
  if (!Number.isInteger(boundaryExclusive) || boundaryExclusive < 0) {
    throw new Error('boundaryExclusive 必须是非负整数')
  }
  const seed = events.filter((event) => typeof event.seq === 'number' && event.seq < boundaryExclusive)
  const dense = checkDenseSeq(seed)
  if (!dense.ok) throw new Error(`种子事件不稠密，拒绝构造分支：${dense.errors.join('；')}`)
  return { seed, cut: computeCut(seed) }
}

/**
 * 校验 isSeeded 与继承标记是否一致。
 * @param {object} header 会话头
 * @param {object[]} events 事件数组
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function checkSeededInvariant(header, events) {
  const errors = []
  const markers = events.filter(
    (event) => event && event.type === 'session/end-seed' && event.data && event.data.inherited === true,
  )
  if (header && header.isSeeded === true) {
    if (markers.length === 0) errors.push('isSeeded=true 但日志里没有 inherited 的 session/end-seed 标记')
    // DSH 连续 fork 会在子会话里留下多条 inherited 标记；cut 取最后一条即可。
  } else if (markers.length > 0) {
    errors.push('isSeeded=false 却出现 inherited 的 session/end-seed 标记')
  }
  return { ok: errors.length === 0, errors }
}

/**
 * 一次性做头行 + 稠密 + 种子一致性检查。
 * @param {object} header 会话头
 * @param {object[]} events 事件数组
 * @returns {{ ok: boolean, errors: string[], cut: number }}
 */
export function checkLog(header, events) {
  const errors = []
  const headerResult = validateHeader(header)
  errors.push(...headerResult.errors)
  const dense = checkDenseSeq(events)
  errors.push(...dense.errors)
  const seeded = checkSeededInvariant(header, events)
  errors.push(...seeded.errors)
  return { ok: errors.length === 0, errors, cut: computeCut(events) }
}
