/**
 * 路径解析（地基 L0）。
 *
 * 只认 `DSH_HOME` 与约定目录，不写死盘符；会话目录布局由持久化后端决定，
 * 这里只处理「已知的 DSH 侧文件」：workspace.json、投影缓存、导出目录。
 */

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/**
 * DSH home：环境变量优先，否则 `~/.dsh`。
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function dshHome(env = process.env) {
  const fromEnv = typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : ''
  return resolve(fromEnv.length > 0 ? fromEnv : join(homedir(), '.dsh'))
}

/** 工作区登记表（归档/置顶集合与工作区→会话表）。 */
export function workspaceFile() {
  return join(dshHome(), 'storages', 'workspace.json')
}

/** 单个会话的投影缓存文件。 */
export function projcacheFile(id) {
  return join(dshHome(), 'storages', 'session_projcache', 'sessions', `${id}.json`)
}

/** 会话转录根目录（幽灵扫描用）。 */
export function sessionsRoot() {
  return join(dshHome(), 'sessions')
}

/**
 * 导出目录：工作区下的 `SessionsExport/`。
 * 与旧工具用的 `会话导出/` **互不兼容**；两者之间转换靠「导入再导出」。
 * @param {string} cwd 工作区目录
 */
export function exportDir(cwd) {
  return join(cwd, 'SessionsExport')
}

/** 标题里 Windows 不允许的字符换成空格。 */
export function sanitizeTitle(title) {
  return String(title || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 60)
}

/** 会话 id 的短形式（去掉 `session-` 前缀，取前 8 位）。 */
export function shortId(id) {
  return String(id || '').replace(/^session-/, '').slice(0, 8)
}

/**
 * 导出文件名：`<标题>-<YYYYMMDD-HHmm>.jsonl.zstd`。
 * @param {string} title 会话标题
 * @param {string} id 会话 id（标题为空时用它兜底）
 * @param {number} [stampAt] 时间（毫秒），一般传最后使用时间
 */
export function exportFileName(title, id, stampAt) {
  const base = sanitizeTitle(title) || shortId(id)
  const stamp = formatStamp(stampAt)
  return `${base}${stamp ? `-${stamp}` : ''}.jsonl.zstd`
}

/** `YYYYMMDD-HHmm`。 */
export function formatStamp(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return ''
  const date = new Date(value)
  const pad = (number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
}

/** 路径等价比较（Windows 不区分大小写、忽略尾部分隔符）。 */
export function samePath(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  const norm = (value) => value.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase()
  return norm(left) === norm(right)
}
