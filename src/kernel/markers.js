/**
 * 自有日志标记（地基 L0）。
 *
 * 自定义事件类型**必须**带信封 `ignorable: true`，否则 DSH 读取端会拒绝解释
 * 整份日志（会话直接打不开）。这是「分支归属」这类事实能写进日志的唯一机制。
 *
 * 命名空间统一为 `session-manager/*`；`sambanks` 只出现在插件名里。
 */

/** 事件类型命名空间。 */
export const MARKER_NAMESPACE = 'session-manager'

/** 已知标记类型。 */
export const MARKER_TYPES = Object.freeze({
  branch: `${MARKER_NAMESPACE}/branch`,
  rewind: `${MARKER_NAMESPACE}/rewind`,
})

/** 当前 schema 版本。 */
export const MARKER_SCHEMA_VERSION = 1

/**
 * 构造一个标记事件（不含 seq/time，由写入方补）。
 * @param {'branch'|'rewind'} kind 标记种类
 * @param {object} data 标记内容
 * @returns {{ type: string, ignorable: true, data: object }}
 */
export function createMarker(kind, data) {
  const type = MARKER_TYPES[kind]
  if (!type) throw new Error(`未知标记种类 ${kind}`)
  return {
    type,
    ignorable: true,
    data: { schemaVersion: MARKER_SCHEMA_VERSION, ...data },
  }
}

/**
 * 读出日志里的自有标记。
 * @param {object[]} events 事件数组
 * @returns {{ event: object, type: string, data: object }[]}
 */
export function listMarkers(events) {
  const found = []
  for (const event of events) {
    if (!event || typeof event.type !== 'string') continue
    if (!event.type.startsWith(`${MARKER_NAMESPACE}/`)) continue
    found.push({ event, type: event.type, data: event.data && typeof event.data === 'object' ? event.data : {} })
  }
  return found
}

/**
 * 标记信封是否合规（ignorable 必须为 true）。
 * @param {object} event 事件
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateMarkerEnvelope(event) {
  const errors = []
  if (!event || typeof event !== 'object') return { ok: false, errors: ['标记不是对象'] }
  if (typeof event.type !== 'string' || !event.type.startsWith(`${MARKER_NAMESPACE}/`)) {
    errors.push('标记类型不在 session-manager 命名空间内')
  }
  if (event.ignorable !== true) errors.push('标记缺少 ignorable: true，DSH 会拒绝整份日志')
  return { ok: errors.length === 0, errors }
}
