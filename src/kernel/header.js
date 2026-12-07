/**
 * 会话头校验与改写（地基 L0）。
 *
 * DSH 对头行做**白名单**判定：多一个字段整份日志判 corrupt 直接打不开，
 * 退役字段出现即拒读。所以这里只认白名单，并给出可读的错误。
 */

/** 必填字段。 */
export const REQUIRED_FIELDS = Object.freeze(['type', 'version', 'id', 'createdAt', 'isSeeded', 'delegationDepth'])

/** 可选字段（出现时必须合法）。 */
export const OPTIONAL_FIELDS = Object.freeze(['cwd', 'parentSession', 'origin', 'agentPreset'])

/** 退役字段：出现即拒绝。 */
export const RETIRED_FIELDS = Object.freeze(['sandboxMode', 'approvalPolicy'])

/**
 * 校验一个会话头。
 * @param {unknown} header 解析出来的头对象
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateHeader(header) {
  const errors = []
  if (!header || typeof header !== 'object' || Array.isArray(header)) {
    return { ok: false, errors: ['会话头不是对象'] }
  }
  if (header.type !== 'session') errors.push(`type 必须是 "session"，实际是 ${JSON.stringify(header.type)}`)

  for (const field of RETIRED_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(header, field)) errors.push(`出现退役字段 ${field}，DSH 会拒绝该日志`)
  }
  for (const field of REQUIRED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(header, field)) errors.push(`缺少必填字段 ${field}`)
  }

  if (typeof header.version !== 'number') errors.push('version 必须是数字')
  if (typeof header.id !== 'string' || header.id.length === 0) errors.push('id 必须是非空字符串')
  if (typeof header.createdAt !== 'number' || !Number.isFinite(header.createdAt)) errors.push('createdAt 必须是有限数字')
  if (typeof header.isSeeded !== 'boolean') errors.push('isSeeded 必须是布尔值')
  if (typeof header.delegationDepth !== 'number' || !Number.isInteger(header.delegationDepth) || header.delegationDepth < 0) {
    errors.push('delegationDepth 必须是非负整数')
  }

  if (header.cwd !== undefined) {
    if (typeof header.cwd !== 'string' || header.cwd.length === 0) errors.push('cwd 出现时必须是非空字符串')
    else if (!isAbsolutePath(header.cwd)) errors.push('cwd 必须是绝对路径')
  }
  if (header.parentSession !== undefined && (typeof header.parentSession !== 'string' || header.parentSession.length === 0)) {
    errors.push('parentSession 出现时必须是非空字符串')
  }
  if (header.origin !== undefined && header.origin !== 'subagent') {
    errors.push(`origin 只允许 "subagent"，实际是 ${JSON.stringify(header.origin)}`)
  }
  if (header.agentPreset !== undefined && (typeof header.agentPreset !== 'string' || header.agentPreset.length === 0)) {
    errors.push('agentPreset 出现时必须是非空字符串')
  }

  const allowed = new Set([...REQUIRED_FIELDS, ...OPTIONAL_FIELDS])
  for (const key of Object.keys(header)) {
    if (!allowed.has(key)) errors.push(`头行多出字段 ${key}（白名单外，DSH 会判 corrupt）`)
  }
  return { ok: errors.length === 0, errors }
}

/**
 * 校验失败即抛错；通过则返回只含白名单字段的克隆。
 * @param {object} header 会话头
 * @returns {object}
 */
export function normalizeHeader(header) {
  const result = validateHeader(header)
  if (!result.ok) throw new Error(`会话头不合法：${result.errors.join('；')}`)
  const clone = {}
  for (const field of REQUIRED_FIELDS) clone[field] = header[field]
  for (const field of OPTIONAL_FIELDS) {
    if (header[field] !== undefined) clone[field] = header[field]
  }
  return clone
}

/**
 * 改写头行（保留白名单字段，只替换给定字段）。
 * @param {object} header 原头行
 * @param {object} patch 要替换的字段
 * @returns {object}
 */
export function rewriteHeader(header, patch) {
  return normalizeHeader({ ...normalizeHeader(header), ...patch })
}

/** 绝对路径判定（Windows 盘符、UNC、POSIX 均支持）。 */
export function isAbsolutePath(value) {
  if (typeof value !== 'string' || value.length === 0) return false
  if (value.startsWith('/')) return true
  if (/^[A-Za-z]:[\\/]/.test(value)) return true
  if (value.startsWith('\\\\')) return true
  return false
}
