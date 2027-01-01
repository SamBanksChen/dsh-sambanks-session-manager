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

/**
 * 常规备份目录：`SessionsExport/backup/`。
 * 常规导出、删除前备份、幽灵清理备份都落这里；`SessionsExport/` 根层只放
 * 同步包，避免备份文件被同步当成「包」再导回去。
 * @param {string} cwd 工作区目录
 */
export function backupDir(cwd) {
  return join(exportDir(cwd), 'backup')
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
 * 同步包文件名：`<标题>-<id8>.jsonl.zstd`（无标题时用 `子会话` / `id8` 兜底）。
 * 名字对同一会话稳定，重导出直接覆盖同一个文件；id8 保证同文件夹里同标题的
 * 多个会话不会互相覆盖。改名后名字会变，配对仍以包内 header.id 为准。
 * @param {string} title 会话标题
 * @param {string} id 会话 id
 * @param {{ subagent?: boolean }} [options]
 */
export function syncFileName(title, id, options = {}) {
  const short = shortId(id)
  const base = sanitizeTitle(title) || (options.subagent === true ? '子会话' : short)
  return base === short ? `${short}.jsonl.zstd` : `${base}-${short}.jsonl.zstd`
}

/**
 * 导出的备份文件名：`<标题>-<YYYYMMDD-HHmm>.jsonl.zstd`。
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

/**
 * 工作区主目录（兼容 DSH 0.4 前后的两种 Workspace 形态）。
 *
 * DSH 0.4 起 `Workspace` 不再带 `path` 字段：主目录挂在它默认的 environment 上，
 * 用 `registry.environments.mainDirectory(workspace.defaultEnvironmentId)` 取；
 * 旧宿主仍直接给 `workspace.path`。两处都拿不到就返回空串，由调用方报不可用。
 *
 * @param {object|undefined} registry workspaceRegistry 服务
 * @param {object|null|undefined} workspace 工作区实体
 * @returns {string}
 */
export function workspacePathOf(registry, workspace) {
  if (!workspace) return ''
  if (typeof workspace.path === 'string' && workspace.path.length > 0) return workspace.path
  const environments = registry && registry.environments
  if (!environments || typeof environments.mainDirectory !== 'function') return ''
  const id = workspace.defaultEnvironmentId
  if (typeof id !== 'string' || id.length === 0) return ''
  try {
    const path = environments.mainDirectory(id)
    return typeof path === 'string' ? path : ''
  } catch {
    return ''
  }
}
