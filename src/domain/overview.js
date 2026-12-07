/**
 * 总览读模型（L1）：工作区 → 会话，含归档标记。
 *
 * 供 GUI 与将来的树视图使用：一次给出「工作区列表 + 每个工作区的会话」，
 * 不再让界面自己拼 cwd / 归档集合。
 */

import { buildIndex, optionalService } from './index.js'
import { readStore, sessionColors, treeOf, viewOf } from './tree.js'
import { samePath } from '../kernel/paths.js'

/**
 * 会话是否该出现在「工作区 / 会话」列表里。
 *
 * 子智能体会话（`header.origin === 'subagent'`）只应通过主会话的子智能体面板进入，
 * 不是独立会话行；即便旧数据把它挂进了工作区树，这里也一律不列。
 * 注意只按 origin 过滤：回溯/分叉产生的普通父子分支（parentSession 非空）照常显示。
 */
export function isSessionTreeRow(row) {
  return Boolean(row) && row.origin !== 'subagent'
}

/**
 * 构建总览。
 * @param {object} ctx 插件上下文
 * @returns {Promise<{ workspaces: object[], ungrouped: object[], counts: object, colors: object, trees: object, view: object }>}
 */
export async function buildOverview(ctx) {
  const registry = optionalService(ctx, 'workspaceRegistry')
  const workspaces = registry && typeof registry.list === 'function' ? registry.list() || [] : []
  const index = await buildIndex(ctx, { all: true, withStats: true, limit: 5000 })
  const store = await readStore()

  // 先剔掉子智能体会话，再算可见行与计数：侧栏、设置页列表、统计都不该把它们当普通会话。
  const rows = index.sessions.filter(isSessionTreeRow)
  // 无标题草稿（还没发出首轮对话的会话）是 DSH 的「新会话占位」，不进管理器：
  // 既不显示，也不允许在这里归档/删除。
  const blankCount = rows.filter((row) => row.blank).length
  const visible = rows.filter((row) => !row.blank)

  const used = new Set()
  const grouped = workspaces.map((workspace) => {
    const path = typeof workspace.path === 'string' ? workspace.path : ''
    const sessions = visible.filter((row) => {
      if (row.workspaceId && workspace.id && row.workspaceId === workspace.id) return true
      return samePath(row.cwd, path)
    })
    for (const row of sessions) used.add(row.id)
    return {
      id: workspace.id,
      title: typeof workspace.title === 'string' ? workspace.title : path,
      path,
      sessions: sessions.map(pick),
      archivedCount: sessions.filter((row) => row.archived).length,
      live: workspace.live === true,
    }
  })

  const ungrouped = visible.filter((row) => !used.has(row.id)).map(pick)
  const counts = {
    sessions: visible.length,
    archived: visible.filter((row) => row.archived).length,
    blank: blankCount,
    workspaces: grouped.length,
  }
  const trees = Object.fromEntries(grouped.map((workspace) => [workspace.id, treeOf(store, workspace.id).nodes]))
  return { workspaces: grouped, ungrouped, counts, colors: sessionColors(store), trees, view: viewOf(store) }
}

/** 只保留界面需要的字段，避免把整份索引塞进响应。 */
function pick(row) {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.createdAt,
    parentSession: row.parentSession,
    isSeeded: row.isSeeded,
    origin: row.origin,
    live: row.live,
    archived: row.archived,
    blank: row.blank,
    bytes: row.bytes,
    cwd: row.cwd,
  }
}
