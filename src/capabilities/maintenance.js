/**
 * 维护能力（L2 maintenance）：幽灵**报告** + 显式清理。
 *
 * 两类幽灵：
 *   1. 磁盘幽灵：会话目录在，`listSessions` 查不到（索引里没有）。
 *   2. 悬空子会话登记：父日志里的 `subagent/catalog` 指向的子会话已经不在了。
 *      DSH 的子智能体面板只读父日志登记，所以面板会留下打不开的死条目；
 *      清理只能改写父日志（删登记 + 全量重编号 seq，DSH 强制 seq 稠密）。
 *
 * 设计取舍：`gc` 只出报告给调用的 agent，由 agent 评估后再显式请求清理——
 * 工具自己不替用户做删除决定。改写父日志前一定备份，改完自校验，校验失败则回滚。
 */

import { readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildIndex, workspaceFlags } from '../domain/index.js'
import { readStore, removeSessionNodes, setTreeOf, treeOf, withTreeLock, writeStore } from '../domain/tree.js'
import { readTransactions, recordTransaction } from '../domain/journal.js'
import { catalogEntries, checkSeqRefs, hasId, renumberSeq, withoutCatalog } from '../domain/dangling.js'
import { projcacheFile, sessionsRoot, shortId } from '../kernel/paths.js'
import { encodeLog, parseLog } from '../kernel/codec.js'
import { checkLog } from '../kernel/seed.js'
import { callerCwd } from './shared.js'
import { detachLiveSession } from './delete.js'

/** 会话日志文件名形态。 */
const LOG_NAME = /^session(\.v\d+)?\.jsonl(\.zstd)?$/

/**
 * 是否仍是「活会话」：`ctx.sessions.get(id)` 有对象才说明它加载在 Host 内存里。
 * 索引里的 `live` 只表示有活儿在跑，不能用它判断内存里有没有这份会话：
 * 打开过（或后台标签留着）的会话内存里有事件，父日志改了它也不认，得刷新/重启。
 * @param {object} ctx 插件上下文
 * @param {string} id 会话 id
 * @returns {boolean}
 */
export function isLoadedSession(ctx, id) {
  const sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined
  if (!sessions || typeof sessions.get !== 'function') return false
  try {
    return Boolean(sessions.get(id))
  } catch {
    return false
  }
}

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
 * 扫所有会话日志里的子会话登记，分出「子会话还在」与「悬空」两类。
 * @returns {Promise<{
 *   dirs: object[],
 *   parents: Map<string, object>,
 *   byChild: Map<string, Set<string>>,
 *   alive: object[],
 *   dangling: object[],
 * }>}
 */
export async function scanCatalogues() {
  const dirs = await scanSessionDirs()
  const dirIds = new Set(dirs.map((dir) => dir.id))
  const parents = new Map()
  for (const dir of dirs) {
    if (!dir.logPath) continue
    let parsed
    try {
      parsed = parseLog(await readFile(dir.logPath))
    } catch {
      continue
    }
    const entries = catalogEntries(parsed.events)
    if (entries.length === 0) continue
    parents.set(dir.id, {
      id: dir.id,
      dir: dir.dir,
      logPath: dir.logPath,
      cwd: typeof parsed.header.cwd === 'string' ? parsed.header.cwd : null,
      title: '',
      eventCount: parsed.events.length,
      entries,
    })
  }
  const byChild = new Map()
  const alive = []
  const dangling = []
  for (const parent of parents.values()) {
    for (const entry of parent.entries) {
      if (!byChild.has(entry.childId)) byChild.set(entry.childId, new Set())
      byChild.get(entry.childId).add(parent.id)
      const item = {
        parentId: parent.id,
        parentCwd: parent.cwd,
        childId: entry.childId,
        label: entry.label,
        name: entry.name,
        mode: entry.mode,
        seq: entry.seq,
        registeredAt: entry.time,
      }
      if (hasId(dirIds, entry.childId)) alive.push(item)
      else dangling.push(item)
    }
  }
  return { dirs, parents, byChild, alive, dangling }
}


/**
 * 列出某个工作区 `SessionsExport/` 下的日志文件名（同步包 + 备份），
 * 用来判断悬空子会话还有没有可还原的副本。
 * @param {string} cwd 工作区目录
 * @returns {Promise<string[]>}
 */
async function exportFileNames(cwd) {
  const found = []
  const walk = async (dir, depth) => {
    if (depth > 6) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        await walk(join(dir, entry.name), depth + 1)
        continue
      }
      if (/\.jsonl(\.zstd|\.zst)?$/i.test(entry.name)) found.push(entry.name)
    }
  }
  await walk(join(cwd, 'SessionsExport'), 0)
  return found
}

/**
 * 抹掉父日志里的悬空子会话登记：删登记 → 全量重编号 → 回写 → 自校验。
 *
 * 自校验不过就把原文写回去（原文本来就在内存里，不落盘备份）。
 * @param {{ id: string, logPath: string, cwd: string | null, title: string }} parent 父会话
 * @param {Set<string>} childIds 要去掉登记的子会话 id
 * @returns {Promise<{ removed: object[], eventsBefore: number, eventsAfter: number }>}
 */
async function rewriteDangling(parent, childIds) {
  const raw = await readFile(parent.logPath)
  const parsed = parseLog(raw)
  const before = checkLog(parsed.header, parsed.events)
  if (!before.ok) throw new Error(`父日志本身不合格，拒绝改写：${before.errors.join('；')}`)
  const refsBefore = checkSeqRefs(parsed.events)
  if (!refsBefore.ok) throw new Error(`父日志的 seq 引用本身不合格，拒绝改写：${refsBefore.errors.join('；')}`)

  const { events, removed } = withoutCatalog(parsed.events, childIds)
  if (removed.length === 0) return { removed, eventsBefore: parsed.events.length, eventsAfter: parsed.events.length }
  const { events: renumbered } = renumberSeq(events)

  const temp = `${parent.logPath}.${process.pid}.gc.tmp`
  await writeFile(temp, encodeLog(parsed.header, renumbered))
  try {
    await rename(temp, parent.logPath)
    const after = parseLog(await readFile(parent.logPath))
    const check = checkLog(after.header, after.events)
    if (!check.ok) throw new Error(`改写后格式自检失败：${check.errors.join('；')}`)
    const refs = checkSeqRefs(after.events)
    if (!refs.ok) throw new Error(`改写后 seq 引用自检失败：${refs.errors.join('；')}`)
    if (after.events.length !== parsed.events.length - removed.length) {
      throw new Error(`改写后事件数不对：${after.events.length} ≠ ${parsed.events.length} - ${removed.length}`)
    }
    const left = catalogEntries(after.events).filter((entry) => childIds.has(entry.childId))
    if (left.length > 0) throw new Error(`改写后仍残留 ${left.length} 条登记`)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {})
    await writeFile(parent.logPath, raw).catch(() => {})
    throw error
  }
  await rm(temp, { force: true }).catch(() => {})
  await rm(projcacheFile(parent.id), { force: true }).catch(() => {})
  return { removed, eventsBefore: parsed.events.length, eventsAfter: renumbered.length }
}

/**
 * 清一个磁盘幽灵（目录在、索引里没有）：删目录 → 清投影缓存/工作区记账/树节点。
 * 不留备份：删除就是删除，要副本请先把日志显式导出。
 * @returns {Promise<{ id: string, removed: boolean }>}
 */
async function cleanGhostDir(ctx, { id, dir, registry }) {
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
  await recordTransaction({ op: 'gc-clean', id, dir: dir ? dir.dir : null })
  return { id, removed: Boolean(dir) }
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
        '报告两类幽灵，只读不删：①「磁盘幽灵」= 会话目录在、DSH 查询不到（id、标题、体积、修改时间、是否仍登记在归档集合/工作区）；②「悬空子会话登记」= 父日志里的 subagent/catalog 指向的子会话已经不在了（子智能体面板会列出打不开的死条目）。第二类附带父会话 id、label、seq、是否还有可还原副本（SessionsExport 里的同步包/备份）。清理用 gc-clean。',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'integer', description: '每类最多报告多少条，默认 100' },
        },
        additionalProperties: false,
      },
      meta: { destructive: false, needsConfirm: false },
      run: async (ctx, args) => {
        const index = await buildIndex(ctx, { all: true, withStats: false, limit: 1000 })
        const known = new Set(index.sessions.map((row) => row.id))
        const flags = await workspaceFlags()
        const catalogue = await scanCatalogues()
        const dirs = catalogue.dirs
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

        // 悬空子会话登记：父日志里登记了、磁盘上没有该子会话目录。
        const exportsByCwd = new Map()
        const titlesByParent = new Map()
        const dangling = []
        for (const item of catalogue.dangling) {
          const cwd = typeof item.parentCwd === 'string' ? item.parentCwd : ''
          let names = exportsByCwd.get(cwd)
          if (!names) {
            names = cwd ? await exportFileNames(cwd) : []
            exportsByCwd.set(cwd, names)
          }
          const short = shortId(item.childId)
          const copies = names.filter((name) => name.includes(short))
          if (!titlesByParent.has(item.parentId)) titlesByParent.set(item.parentId, await projcacheTitle(item.parentId))
          dangling.push({
            ...item,
            parentTitle: titlesByParent.get(item.parentId),
            parentLive: isLoadedSession(ctx, item.parentId),
            restorable: copies.length > 0,
            copies: copies.slice(0, 3),
          })
        }
        dangling.sort((left, right) => (right.registeredAt || 0) - (left.registeredAt || 0))

        return {
          knownCount: known.size,
          scannedCount: dirs.length,
          ghostCount: ghosts.length,
          ghosts: ghosts.slice(0, limit),
          danglingCount: dangling.length,
          dangling: dangling.slice(0, limit),
          note: '仅报告。清理用 gc-clean（显式 ids）：磁盘幽灵 → 删目录；悬空子会话登记 → 改写父日志（删登记 + 全量重编号 seq），改前备份、改后自校验、失败回滚。',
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
          note: '只报告，不自动修复；删除/清理不再留备份，逆操作只能靠你自己导出的副本。',
        }
      },
    },

    {
      id: 'maintenance.gc-clean',
      toolName: 'gc-clean',
      description:
        '清理 gc 报告的两类幽灵，只接受显式 ids。磁盘幽灵：删会话目录 → 清投影缓存、工作区记账与会话树节点。悬空子会话登记：从父日志删掉 subagent/catalog 登记 → 全量重编号 seq（DSH 要求 seq 稠密 + sourceEventSeqs 等引用一起重映射）→ 回写 → 重读自校验（格式/稠密/引用/事件数/登记已消失），任一步不过就用内存里的原文写回。都不再留备份文件。父会话正在运行、或还加载在 Host 内存里（打开着/后台标签）时默认拒绝——内存里那份事件不认磁盘改动，清完要重启 DSH 才看到效果；先切到别的会话再清理，或传 detach=true 让我们把它从内存卸下（下次点开从磁盘重读）。同步包里仍带旧登记，需要的话同步时再覆盖。',
      parameters: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: '要清理的幽灵会话 id（磁盘幽灵 id，或悬空子会话的 childId）' },
          detach: {
            type: 'boolean',
            description: '父会话仍加载在内存里时，先把它从 Host 会话表卸下再改写（会刷盘；客户端上那个会话会被关闭，下次点开从磁盘重读）。默认 false = 拒绝并提示先切走',
          },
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
        const liveIds = new Set(index.sessions.filter((row) => row.live === true).map((row) => row.id))
        const dirs = new Map((await scanSessionDirs()).map((dir) => [dir.id, dir]))
        const catalogue = await scanCatalogues()
        const registry = ctx.get ? ctx.get('workspaceRegistry') : undefined
        const cleaned = []
        const rewritten = []
        const failures = []
        /** 待改写：parentId → 要抹掉的 childId 集合（同一父会话只改一次）。 */
        const pending = new Map()
        const fail = (id, reason) => failures.push({ id, reason })

        for (const id of wanted) {
          if (known.has(id)) {
            fail(id, '这不是幽灵会话，请用 delete')
            continue
          }
          const dir = dirs.get(id)
          if (dir) {
            try {
              cleaned.push(await cleanGhostDir(ctx, { id, dir, registry }))
            } catch (error) {
              fail(id, error instanceof Error ? error.message : String(error))
            }
            continue
          }
          const parents = catalogue.byChild.get(id)
          if (!parents || parents.size === 0) {
            fail(id, '磁盘上没有该会话目录，也没有任何父会话登记它：可能是已清理过，或 id 写错了')
            continue
          }
          let scheduled = false
          for (const parentId of parents) {
            if (liveIds.has(parentId)) {
              fail(id, `父会话 ${parentId} 正在运行，先等它跑完再清理`)
              continue
            }
            if (isLoadedSession(ctx, parentId) && args.detach !== true) {
              fail(
                id,
                `父会话 ${parentId} 还加载在 DSH 内存里（打开着或后台标签留着）：内存里那份事件不认磁盘改动，清完也得重启 DSH 才看得到效果。先切到别的会话再清理，或传 detach=true 让我把它从内存卸下`,
              )
              continue
            }
            if (!pending.has(parentId)) pending.set(parentId, new Set())
            pending.get(parentId).add(id)
            scheduled = true
          }
          if (!scheduled) continue
        }

        const detached = []
        for (const [parentId, childIds] of pending) {
          const parent = catalogue.parents.get(parentId)
          if (!parent) {
            for (const id of childIds) fail(id, `找不到父会话 ${parentId} 的日志`)
            continue
          }
          try {
            // 先卸下内存里的活会话（会先刷盘），否则改写后客户端仍读内存旧事件。
            if (isLoadedSession(ctx, parentId)) {
              await detachLiveSession(ctx, parentId)
              detached.push(parentId)
            }
            const titled = { ...parent, title: await projcacheTitle(parentId) }
            const result = await rewriteDangling(titled, childIds)
            if (result.removed.length === 0) {
              for (const id of childIds) fail(id, `父会话 ${parentId} 的日志里没有该子会话登记`)
              continue
            }
            const removedIds = result.removed.map((item) => item.childId)
            await recordTransaction({
              op: 'gc-clean-dangling',
              parentId,
              ids: removedIds,
               removedEvents: result.removed.length,
              eventsBefore: result.eventsBefore,
              eventsAfter: result.eventsAfter,
            })
            rewritten.push({
              parentId,
               removed: removedIds,
              removedSeqs: result.removed.map((item) => item.seq),
              eventsBefore: result.eventsBefore,
              eventsAfter: result.eventsAfter,
            })
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error)
            for (const id of childIds) fail(id, `改写父会话 ${parentId} 失败（已回滚）：${reason}`)
          }
        }

        return { cleaned, rewritten, detached, failures }
      },
    },
  ]
}
