/**
 * 读模型（领域模型 L1）：一次扫描得出会话清单。
 *
 * 数据来源固定为三个公开面，不碰磁盘上的日志文件：
 *   - sessionQuery.listSessions()      → 头行 + live/persisted
 *   - sessionQuery.readTitleSnapshots() → 标题
 *   - sessionPersistence.stat()        → 体积/事件数（可选）
 * 归档集合直接读 `workspace.json` 的 global 段（只读）。
 */

import { readFile } from 'node:fs/promises'
import { samePath, workspaceFile } from '../kernel/paths.js'

/** 取服务，缺失就抛一句人话。 */
export function requireService(ctx, key) {
  const value = typeof ctx.get === 'function' ? ctx.get(key) : undefined
  if (!value) throw new Error(`缺少 Host 服务 ${key}，无法完成该操作`)
  return value
}

/** 取可选服务。 */
export function optionalService(ctx, key) {
  return typeof ctx.get === 'function' ? ctx.get(key) : undefined
}

/**
 * 归档 / 置顶集合（只读 workspace.json）。
 * @returns {Promise<{ archived: Set<string>, pinned: Set<string> }>}
 */
export async function workspaceFlags() {
  try {
    const raw = await readFile(workspaceFile(), 'utf8')
    const parsed = JSON.parse(raw)
    const global = parsed && parsed.global ? parsed.global : {}
    return {
      archived: new Set(Array.isArray(global.archivedSessionIds) ? global.archivedSessionIds : []),
      pinned: new Set(Array.isArray(global.pinnedSessionIds) ? global.pinnedSessionIds : []),
    }
  } catch {
    return { archived: new Set(), pinned: new Set() }
  }
}

/**
 * 工作区登记表里的会话归属（只读）。
 * @returns {Promise<Map<string, { workspaceId: string, path: string }>>}
 */
export async function sessionPlacement() {
  const map = new Map()
  try {
    const raw = await readFile(workspaceFile(), 'utf8')
    const parsed = JSON.parse(raw)
    const table = parsed && parsed.tables && parsed.tables.workspaces ? parsed.tables.workspaces : {}
    for (const [workspaceId, record] of Object.entries(table)) {
      const path = record && typeof record.path === 'string' ? record.path : ''
      const ids = record && Array.isArray(record.sessionIds) ? record.sessionIds : []
      for (const id of ids) {
        if (typeof id === 'string' && !map.has(id)) map.set(id, { workspaceId, path })
      }
    }
  } catch {
    // 登记表不可读就当作没有归属信息。
  }
  return map
}

/**
 * 批量取标题。
 * @param {object} ctx 插件上下文
 * @param {string[]} ids 会话 id
 * @returns {Promise<Map<string, string>>}
 */
export async function titlesOf(ctx, ids) {
  const map = new Map()
  if (ids.length === 0) return map
  const query = optionalService(ctx, 'sessionQuery')
  if (!query || typeof query.readTitleSnapshots !== 'function') return map
  try {
    const results = await query.readTitleSnapshots(ids)
    for (const item of results || []) {
      if (item && item.status === 'fulfilled' && item.value && item.value.title) {
        map.set(item.sessionId, item.value.title.title)
      }
    }
  } catch {
    // 标题只是展示信息，失败留空。
  }
  return map
}

/**
 * 批量取体积与事件数。
 * @param {object} ctx 插件上下文
 * @param {string[]} ids 会话 id
 * @returns {Promise<Map<string, { bytes: number | null, events: number | null }>>}
 */
export async function statsOf(ctx, ids) {
  const map = new Map()
  const persistence = optionalService(ctx, 'sessionPersistence')
  if (!persistence || typeof persistence.stat !== 'function') return map
  for (const id of ids) {
    try {
      const snapshot = await persistence.stat(id)
      if (!snapshot) continue
      map.set(id, {
        bytes: typeof snapshot.sizeBytes === 'number' ? snapshot.sizeBytes : null,
        events: typeof snapshot.eventCount === 'number' ? snapshot.eventCount : null,
      })
    } catch {
      // 不可读的会话跳过统计。
    }
  }
  return map
}

/**
 * 批量取「空白会话」标记（无标题、还没发出首轮对话的草稿）。
 * DSH 的 `sessionController.list()` 自带 `blank` 字段；拿不到时退回逐会话扫事件。
 * @param {object} ctx 插件上下文
 * @param {string[]} ids 会话 id
 * @returns {Promise<Set<string>>}
 */
export async function blankIds(ctx, ids) {
  const blanks = new Set()
  const controller = optionalService(ctx, 'sessionController')
  if (controller && typeof controller.list === 'function') {
    try {
      const value = await controller.list({})
      for (const item of (value && value.items) || []) {
        if (item && item.blank === true && item.sessionId) blanks.add(item.sessionId)
      }
      return blanks
    } catch {
      // 退回下面的逐会话扫描。
    }
  }
  const query = optionalService(ctx, 'sessionQuery')
  if (!query || typeof query.listEvents !== 'function') return blanks
  for (const id of ids) {
    try {
      const events = await query.listEvents(id)
      const hasUserMessage = (events || []).some((event) => event && event.type === 'user/message')
      if (!hasUserMessage) blanks.add(id)
    } catch {
      // 读不出来就不当作空白，避免误判。
    }
  }
  return blanks
}

/**
 * 构建读模型。
 * @param {object} ctx 插件上下文
 * @param {{ cwd?: string, all?: boolean, includeArchived?: boolean, limit?: number, withStats?: boolean, excludeBlank?: boolean }} [options]
 * @returns {Promise<{ workspace: string | null, total: number, sessions: object[] }>}
 */
export async function buildIndex(ctx, options = {}) {
  const query = requireService(ctx, 'sessionQuery')
  const records = await query.listSessions()
  const rows = Array.isArray(records) ? records : []
  const cwd = typeof options.cwd === 'string' && options.cwd.length > 0 ? options.cwd : null
  const all = options.all === true
  const includeArchived = options.includeArchived !== false
  const limit = Math.max(1, Math.min(1000, Number(options.limit) || 200))

  const headers = rows.map((record) => (record && record.header ? record.header : record)).filter(Boolean)
  const scoped = all || !cwd ? headers : headers.filter((header) => samePath(header.cwd, cwd))
  const ids = scoped.map((header) => header.id)

  const [titles, flags, placement, stats, blanks] = await Promise.all([
    titlesOf(ctx, ids),
    workspaceFlags(),
    sessionPlacement(),
    options.withStats === false ? Promise.resolve(new Map()) : statsOf(ctx, ids),
    blankIds(ctx, ids),
  ])

  const sessions = []
  for (const header of scoped) {
    const archived = flags.archived.has(header.id)
    if (archived && !includeArchived) continue
    const blank = blanks.has(header.id)
    if (blank && options.excludeBlank === true) continue
    const record = rows.find((item) => (item && item.header ? item.header.id : item && item.id) === header.id)
    const stat = stats.get(header.id)
    const place = placement.get(header.id)
    sessions.push({
      id: header.id,
      title: titles.get(header.id) || '',
      blank,
      createdAt: header.createdAt,
      cwd: header.cwd ?? null,
      parentSession: header.parentSession ?? null,
      origin: header.origin ?? null,
      isSeeded: header.isSeeded === true,
      delegationDepth: header.delegationDepth ?? 0,
      agentPreset: header.agentPreset ?? null,
      formatStatus: record && record.formatStatus ? record.formatStatus : 'current',
      live: record ? record.live === true : false,
      archived,
      pinned: flags.pinned.has(header.id),
      workspaceId: place ? place.workspaceId : null,
      bytes: stat ? stat.bytes : null,
      events: stat ? stat.events : null,
    })
  }
  sessions.sort((left, right) => (right.createdAt || 0) - (left.createdAt || 0))
  return { workspace: all ? null : cwd, total: sessions.length, sessions: sessions.slice(0, limit) }
}

/**
 * 按「完整 id / 唯一前缀」解析会话 id。
 * @param {string[]} ids 候选 id
 * @param {string} input 用户输入
 * @returns {string}
 */
export function resolveId(ids, input) {
  const wanted = String(input ?? '').trim()
  if (wanted.length === 0) throw new Error('会话 id 不能为空')
  if (ids.includes(wanted)) return wanted
  const matches = ids.filter((id) => id.startsWith(wanted))
  if (matches.length === 1) return matches[0]
  if (matches.length === 0) throw new Error(`找不到会话 ${wanted}`)
  throw new Error(`会话 id 前缀 ${wanted} 不唯一：${matches.slice(0, 5).join(', ')}`)
}
