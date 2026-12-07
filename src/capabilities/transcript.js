/**
 * 转录读取（L2 辅助）：优先复制持久化文件，文件不存在时从**内存活会话**编码。
 *
 * 背景：刚 fork / 刚创建还没落盘的会话只有内存事件，`sessionPersistence.stat()`
 * 没有 `location`；导出/删除备份如果只看文件，就会把它们判成「没有可导出的会话」。
 * 这里用 `sessionQuery.readSession()` 取到事件后，按 DSH 的多帧 zstd 布局重新编码，
 * 得到的字节仍可被 DSH 原样导入。
 */

import { readFile, stat } from 'node:fs/promises'
import { encodeLog } from '../kernel/codec.js'
import { normalizeHeader } from '../kernel/header.js'
import { optionalService, requireService } from '../domain/index.js'

/**
 * 把 `SessionHeader` 补成日志头行（白名单 + `type:"session"`）。
 * @param {object} session SessionHeader
 */
function logHeader(session) {
  const header = {
    type: 'session',
    version: session.version,
    id: session.id,
    createdAt: session.createdAt,
    isSeeded: session.isSeeded === true,
    delegationDepth: Number.isInteger(session.delegationDepth) ? session.delegationDepth : 0,
  }
  if (typeof session.cwd === 'string' && session.cwd.length > 0) header.cwd = session.cwd
  if (typeof session.parentSession === 'string' && session.parentSession.length > 0) header.parentSession = session.parentSession
  if (session.origin === 'subagent') header.origin = 'subagent'
  if (typeof session.agentPreset === 'string' && session.agentPreset.length > 0) header.agentPreset = session.agentPreset
  return normalizeHeader(header)
}

/**
 * 读取一份可导出的转录字节。
 *
 * @param {object} ctx 插件上下文
 * @param {string} id 会话 id
 * @returns {Promise<{ buffer: Buffer, bytes: number, source: 'file'|'memory', mtimeMs: number } | null>}
 *   文件、内存都没有时返回 null；其它读取错误抛出。
 */
export async function readTranscript(ctx, id) {
  const persistence = requireService(ctx, 'sessionPersistence')
  try {
    const snapshot = await persistence.stat(id)
    const location = snapshot && snapshot.location
    if (location && typeof location.path === 'string' && location.path.length > 0) {
      const buffer = await readFile(location.path)
      const info = await stat(location.path)
      return { buffer, bytes: buffer.length, source: 'file', mtimeMs: info.mtimeMs }
    }
  } catch {
    // 没有文件位置时继续尝试内存。
  }

  const query = optionalService(ctx, 'sessionQuery')
  if (!query || typeof query.readSession !== 'function') return null
  const snapshot = await query.readSession(id)
  const events = Array.isArray(snapshot && snapshot.events) ? snapshot.events : []
  const header = logHeader(snapshot && snapshot.session ? snapshot.session : {})
  const buffer = encodeLog(header, events)
  return { buffer, bytes: buffer.length, source: 'memory', mtimeMs: Date.now() }
}
