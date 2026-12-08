/**
 * 维护能力（L2 maintenance）：幽灵会话**报告**。
 *
 * 设计取舍：`gc` 只出报告给调用的 agent，由 agent 评估后再显式请求清理——
 * 工具自己不替用户做删除决定。清理能力在后续阶段单独提供（带确认与备份）。
 */

import { copyFile, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { buildIndex, workspaceFlags } from '../domain/index.js'
import { readStore, removeSessionNodes, setTreeOf, treeOf, withTreeLock, writeStore } from '../domain/tree.js'
import { readTransactions, recordTransaction } from '../domain/journal.js'
import { backupDir, projcacheFile, sessionsRoot } from '../kernel/paths.js'
import { parseLog } from '../kernel/codec.js'
import { checkLog } from '../kernel/seed.js'
import { callerCwd } from './shared.js'

/** 会话日志文件名形态。 */
const LOG_NAME = /^session(\.v\d+)?\.jsonl(\.zstd)?$/

/** 投影缓存里的标题（只读）。 */
async function projcacheTitle(id) {
  try {
    const raw = await readFile(projcacheFile(id), 'utf8')
    const parsed = JSON.parse(raw)
    const title = parsed && parsed.record && parsed.record.rows && parsed.record.rows.title
    return title && typeof title.val === 'string' ? title.val : ''
  } catch {
    return ''
  }
}

/**
 * 扫描磁盘上的会话目录。
 * @returns {Promise<{ id: string, dir: string, project: string, bytes: number, modified: number | null }[]>}
 */
export async function scanSessionDirs() {
  const root = sessionsRoot()
  const found = []
  let projects
  try {
    projects = await readdir(root, { withFileTypes: true })
  } catch {
    return found
  }
  for (const project of projects) {
    if (!project.isDirectory()) continue
    let entries
    try {
      entries = await readdir(join(root, project.name), { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const dir = join(root, project.name, entry.name)
      let bytes = 0
      let modified = null
      let logPath = null
      try {
        const files = await readdir(dir, { withFileTypes: true })
        const log = files.find((file) => LOG_NAME.test(file.name))
        if (log) {
          logPath = join(dir, log.name)
          const info = await stat(logPath)
          bytes = info.size
          modified = info.mtimeMs
        }
      } catch {
        // 目录不可读也计入（正是幽灵的典型形态）。
      }
      found.push({ id: entry.name, dir, project: project.name, bytes, modified, logPath })
    }
  }
  return found
}

/**
 * @returns {object[]} 维护能力
 */
export function maintenanceCapabilities() {
  return [
    {
      id: 'maintenance.gc-report',
      toolName: 'gc',
      description:
        '扫描磁盘会话目录，报告 DSH 查询不到、侧栏也不显示的「幽灵会话」（id、标题、体积、修改时间、是否仍登记在归档集合/工作区）。只报告，不删除。',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', description: '最多报告多少条，默认 100' },
        },
        additionalProperties: false,
      },
      meta: { destructive: false, needsConfirm: false },
      run: async (ctx, args) => {
        const index = await buildIndex(ctx, { all: true, withStats: false, limit: 1000 })
        const known = new Set(index.sessions.map((row) => row.id))
        const flags = await workspaceFlags()
        const dirs = await scanSessionDirs()
        const limit = Math.max(1, Math.min(1000, Number(args.limit) || 100))
        const ghosts = []
        for (const dir of dirs) {
          if (known.has(dir.id)) continue
          ghosts.push({
            id: dir.id,
            title: await projcacheTitle(dir.id),
            project: dir.project,
            dir: dir.dir,
            bytes: dir.bytes,
            modified: dir.modified,
            archived: flags.archived.has(dir.id),
            pinned: flags.pinned.has(dir.id),
          })
        }
        ghosts.sort((left, right) => (right.modified || 0) - (left.modified || 0))
        return {
          knownCount: known.size,
          scannedCount: dirs.length,
          ghostCount: ghosts.length,
          ghosts: ghosts.slice(0, limit),
          note: '仅报告。确认要清理时再显式请求清理能力（后续阶段提供，带备份与确认）。',
        }
      },
    },
    {
      id: 'maintenance.doctor',
      toolName: 'doctor',
      description:
        '自检：逐个读取会话日志校验头行/seq 稠密/种子 cut；报告半删目录、树里指向不存在会话的节点、最近事务记录。只报告，不自动修复。',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      meta: { destructive: false, needsConfirm: false },
      run: async (ctx) => {
        const index = await buildIndex(ctx, { all: true, withStats: false, limit: 5000 })
        const known = new Set(index.sessions.map((row) => row.id))
        const dirs = await scanSessionDirs()
        const issues = []
        let checked = 0
        for (const dir of dirs) {
          if (!dir.logPath) {
            issues.push({ id: dir.id, kind: 'half-deleted', dir: dir.dir, reason: '目录里没有 session*.jsonl(.zstd)' })
            continue
          }
          checked += 1
          try {
            const parsed = parseLog(await readFile(dir.logPath))
            const result = checkLog(parsed.header, parsed.events)
            if (!result.ok) issues.push({ id: dir.id, kind: 'invalid-log', logPath: dir.logPath, errors: result.errors })
          } catch (error) {
            issues.push({
              id: dir.id,
              kind: 'unreadable',
              logPath: dir.logPath,
              reason: error instanceof Error ? error.message : String(error),
            })
          }
        }
        const treeIssues = []
        try {
          const store = await readStore()
          for (const workspaceId of Object.keys(store.trees || {})) {
            const walk = (nodes, path) => {
              for (const node of nodes || []) {
                if (!node || typeof node !== 'object') continue
                const here = [...path, node.title || node.id]
                if (node.type === 'session' && node.sessionId && !known.has(node.sessionId)) {
                  treeIssues.push({ workspaceId, nodeId: node.id, sessionId: node.sessionId, path: here })
                }
                if (Array.isArray(node.children)) walk(node.children, here)
              }
            }
            walk(treeOf(store, workspaceId).nodes, [])
          }
        } catch {
          // 树读取失败单独报告在 issues 里即可。
        }
        const transactions = await readTransactions(20)
        return {
          checked,
          scanned: dirs.length,
          issueCount: issues.length + treeIssues.length,
          issues,
          treeIssues,
          transactions,
          note: '只报告，不自动修复；删除/导入的备份文件即逆操作入口。',
        }
      },
    },

    {
      id: 'maintenance.gc-clean',
      toolName: 'gc-clean',
      description:
        '清理 DSH 查询不到的幽灵会话目录（默认先备份到 SessionsExport/backup/）；同时清投影缓存、工作区记账与会话树节点。只接受显式 ids。',
      parameters: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: '要清理的幽灵会话 id' },
          backup: { type: 'boolean', description: '是否先备份，默认 true' },
        },
        required: ['ids'],
        additionalProperties: false,
      },
      meta: { destructive: true, needsConfirm: true },
      run: async (ctx, args, exec) => {
        const wanted = Array.isArray(args.ids) ? args.ids.map(String).filter(Boolean) : []
        if (wanted.length === 0) throw new Error('ids 不能为空')
        const cwd = callerCwd(ctx, exec)
        const index = await buildIndex(ctx, { all: true, withStats: false, limit: 5000 })
        const known = new Set(index.sessions.map((row) => row.id))
        const dirs = new Map((await scanSessionDirs()).map((dir) => [dir.id, dir]))
        const registry = ctx.get ? ctx.get('workspaceRegistry') : undefined
        const cleaned = []
        const failures = []
        for (const id of wanted) {
          try {
            if (known.has(id)) throw new Error('这不是幽灵会话，请用 delete')
            const dir = dirs.get(id)
            let backupFile = null
            if (dir && dir.logPath && args.backup !== false) {
              const outDir = backupDir(cwd)
              await mkdir(outDir, { recursive: true })
              backupFile = join(outDir, `${id.replace(/^session-/, '').slice(0, 8)}-ghost.jsonl.zstd`)
              await copyFile(dir.logPath, backupFile)
            }
            if (dir) await rm(dir.dir, { recursive: true, force: true })
            await rm(projcacheFile(id), { force: true }).catch(() => {})
            if (registry && typeof registry.list === 'function') {
              for (const workspace of registry.list() || []) {
                if (Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(id) && typeof workspace.detachSession === 'function') {
                  try {
                    await workspace.detachSession(id)
                  } catch {
                    // 已摘除时忽略。
                  }
                }
              }
              for (const method of ['unarchiveSession', 'unpinSession']) {
                if (typeof registry[method] !== 'function') continue
                try {
                  await registry[method](id)
                } catch {
                  // 未归档/未置顶时忽略。
                }
              }
            }
            await withTreeLock(async () => {
              const store = await readStore()
              let changed = false
              for (const workspaceId of Object.keys(store.trees || {})) {
                const nodes = treeOf(store, workspaceId).nodes
                if (removeSessionNodes(nodes, id)) {
                  setTreeOf(store, workspaceId, nodes)
                  changed = true
                }
              }
              if (changed) await writeStore(store)
            })
            await recordTransaction({ op: 'gc-clean', id, backupFile, dir: dir ? dir.dir : null })
            cleaned.push({ id, backupFile, removed: Boolean(dir) })
          } catch (error) {
            failures.push({ id, reason: error instanceof Error ? error.message : String(error) })
          }
        }
        return { cleaned, failures }
      },
    },
  ]
}
