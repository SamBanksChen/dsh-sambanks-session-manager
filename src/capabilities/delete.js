/**
 * 删除能力（L2 lifecycle）：单条 / 批量。
 *
 * 关键事实（DSH 0.2.x 内核）：
 *   - `sessionPersistence` **没有** delete 方法，只能删磁盘工件；
 *   - `sessions` 是内存会话表，`sessionController.list()` 会把**内存里的活会话**
 *     也列出来，只删文件不会让它从侧栏消失；
 *   - Host 的 `api-session/removed` 由 `session/disposed` 触发。
 * 所以顺序是：定位（header → locate）→ 删目录 → 从内存会话表卸载
 * （`sessions.liveEntryFor` + `sessions.detachEntered`，触发 disposed）→ 清理
 * 工作区记账/归档/投影缓存/同步包。只删文件不卸载，就是「提示成功但会话还在」。
 *
 * 删除就是删除：不再自动留 `SessionsExport/backup/` 副本。**同步目录里的包不连坐**——
 * 那是用户同步留下的备份，删会话不动它（下次同步会以「仅包」出现，是保留还是用
 * 同步面板的「删包」清掉，由用户当场决定）。唯一例外是会改写日志的回溯路径：
 * 截断后的日志和旧包对不上，那些路径显式传 `keepPackages: false` 顺手清掉。
 *
 * 不依赖 archive-manager 打到 registry 上的 deleteSession。
 */

import { rm, stat as fsStat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { optionalService, requireService } from '../domain/index.js'
import { readStore, removeSessionNodes, setTreeOf, treeOf, withTreeLock, writeStore } from '../domain/tree.js'
import { recordTransaction } from '../domain/journal.js'
import { exportDir, projcacheFile, shortId } from '../kernel/paths.js'
import { readdir, readFile } from 'node:fs/promises'
import { parseLog } from '../kernel/codec.js'

/** 会话日志文件名形态。 */
const LOG_NAME = /^session(?:\.v[1-9][0-9]*)?\.jsonl(?:\.zstd)?$/

/**
 * 清掉会话的投影缓存文件。
 *
 * 缓存服务订阅了 `session/disposed`（卸载活会话时触发）并在那里 `flushSoft` 写回一份，
 * 这次写回可能落在这行删除之后；所以删两次：立刻一次，250 ms 后再兜一次。
 *
 * @param {string} id 会话 id
 */
export async function dropProjectionCache(id) {
  const file = projcacheFile(id)
  await rm(file, { force: true }).catch(() => {})
  const timer = setTimeout(() => {
    void rm(file, { force: true }).catch(() => {})
  }, 250)
  if (typeof timer.unref === 'function') timer.unref()
}

/**
 * 取会话在磁盘上的工件位置。
 *
 * 优先用 jsonl 后端的 `locate(header)`（活会话没有 stat 快照也能算路径），
 * 退回 `stat(id).location`。两者都拿不到时返回 null，由调用方判定失败，
 * 绝不把「没找到文件」当成「已删除」。
 *
 * @param {object} persistence sessionPersistence 服务
 * @param {object|null} header 会话 header
 * @param {string} id 会话 id
 */
async function locate(persistence, header, id) {
  let location = null
  if (header && typeof persistence.locate === 'function') {
    try {
      location = persistence.locate(header)
    } catch {
      location = null
    }
  }
  if (!location && typeof persistence.stat === 'function') {
    try {
      const snapshot = await persistence.stat(id)
      if (snapshot && snapshot.header) header = snapshot.header
      location = snapshot && snapshot.location ? snapshot.location : null
    } catch {
      location = null
    }
  }
  if (!location || typeof location.path !== 'string' || location.path.length === 0) {
    return { file: null, dir: null, header }
  }
  const file = location.path
  const dir = sessionDirectory(persistence, header, location)
  return { file, dir: dir ?? (LOG_NAME.test(basename(file)) ? dirname(file) : null), header }
}

/** 路径编码与 jsonl 后端的 `projectDir`/`sessionDir` 保持一致。 */
function encodeSegment(text) {
  return String(text).replace(/[^A-Za-z0-9._-]/g, (ch) => `~${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
}

/**
 * 仅当 `<root>/<project>/<id>/<log>` 严格成立时才返回会话目录，
 * 避免把父目录或符号链接误删。
 */
function sessionDirectory(persistence, header, location) {
  if (!header || location.kind !== 'jsonl') return null
  const root = typeof persistence.root === 'string' ? persistence.root : persistence.config && persistence.config.root
  if (typeof root !== 'string' || !isAbsolute(root) || !isAbsolute(location.path)) return null
  if (!LOG_NAME.test(basename(location.path))) return null
  if (typeof header.id !== 'string' || header.id.length === 0) return null
  const segment = header.id === '.' ? '~002E' : header.id === '..' ? '~002E~002E' : encodeSegment(header.id)
  let project = '_no-cwd'
  if (header.cwd !== undefined) {
    if (typeof header.cwd !== 'string' || header.cwd.length === 0) return null
    const readable = encodeSegment(header.cwd.replace(/[\\/:]+/g, '-')).replace(/^-+/, '') || 'root'
    project = `--${readable.slice(0, 251)}--`
  }
  const dir = join(resolve(root), project, segment)
  if (resolve(location.path) !== resolve(join(dir, basename(location.path)))) return null
  return dir
}

async function pathExists(path) {
  try {
    await fsStat(path)
    return true
  } catch {
    return false
  }
}

/**
 * 计算要一起删的子代理会话（后代里 origin === 'subagent' 的侧链）。
 * @param {object} ctx 插件上下文
 * @param {string[]} roots 根会话 id
 * @returns {Promise<string[]>} 全部要删的 id（含根，去重）
 */
export async function collectTargets(ctx, roots) {
  const query = requireService(ctx, 'sessionQuery')
  const records = await query.listSessions()
  const headers = (Array.isArray(records) ? records : [])
    .map((record) => (record && record.header ? record.header : record))
    .filter(Boolean)
  const children = new Map()
  for (const header of headers) {
    if (typeof header.parentSession !== 'string' || header.parentSession.length === 0) continue
    if (!children.has(header.parentSession)) children.set(header.parentSession, [])
    children.get(header.parentSession).push(header)
  }
  const targets = []
  const seen = new Set()
  const queue = [...roots]
  while (queue.length > 0) {
    const current = queue.shift()
    if (seen.has(current)) continue
    seen.add(current)
    targets.push(current)
    for (const child of children.get(current) || []) queue.push(child.id)
  }
  return targets
}

/**
 * 把活会话的缓冲事件刷到磁盘；失败不阻断删除。
 * @param {object} ctx 插件上下文
 * @param {string} id 会话 id
 */
async function flushLiveSession(ctx, id) {
  const sessions = optionalService(ctx, 'sessions')
  if (!sessions || typeof sessions.get !== 'function' || typeof sessions.flush !== 'function') return
  const live = sessions.get(id)
  if (!live) return
  try {
    await sessions.flush(live)
  } catch {
    // 刷盘失败时仍继续：没落盘的事件还能从内存编码备份。
  }
}

/**
 * 把活会话从内存会话表卸载：这会触发 `session/disposed`，
 * Host 侧再发 `api-session/removed`，侧栏行才会消失。
 * @param {object} ctx 插件上下文
 * @param {string} id 会话 id
 * @param {{ flush?: boolean }} [options] flush=false 时不再刷盘（调用方已刷过）
 * @returns {Promise<boolean>} 是否确实卸载了一个活会话
 */
export async function detachLiveSession(ctx, id, options = {}) {
  const sessions = optionalService(ctx, 'sessions')
  if (!sessions || typeof sessions.get !== 'function') return false
  const live = sessions.get(id)
  if (!live) return false
  if (options.flush !== false && typeof sessions.flush === 'function') {
    try {
      await sessions.flush(live)
    } catch {
      // flush 失败不阻断删除；下面直接卸载。
    }
  }
  if (typeof sessions.liveEntryFor === 'function' && typeof sessions.detachEntered === 'function') {
    const entry = sessions.liveEntryFor(live)
    sessions.detachEntered(entry)
    return true
  }
  throw new Error('当前 DSH 版本的会话表不提供卸载入口；请重启 DSH 后再删除')
}

/**
 * 删掉某会话在工作区 `SessionsExport/` 下的同步包（含子目录里的）。
 * 先用 `-<id8>` 后缀粗筛，再读包内 header.id 确认，避免 id8 撞名误删；
 * `backup/` 是用户显式导出的地方，不动。
 *
 * 默认**不调用**（删会话不连坐备份）；只有回溯这类改写了日志、旧包已经对不上
 * 的路径才传 `keepPackages: false` 调一次。
 * @param {string} id 会话 id
 * @param {string} cwd 工作区目录
 * @returns {Promise<string[]>} 被删掉的包路径
 */
async function removeSyncPackages(id, cwd) {
  if (typeof cwd !== 'string' || cwd.length === 0) return []
  const root = exportDir(cwd)
  const backup = join(root, 'backup')
  const short = shortId(id)
  const suffix = new RegExp(`(?:^|[-~])${short}\\.jsonl(?:\\.zstd|\\.zst)?$`, 'i')
  const removed = []
  const walk = async (dir) => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (full !== backup) await walk(full)
        continue
      }
      if (!entry.isFile() || !suffix.test(entry.name)) continue
      try {
        if (parseLog(await readFile(full)).header.id !== id) continue
      } catch {
        continue
      }
      await rm(full, { force: true }).catch(() => {})
      removed.push(full)
    }
  }
  await walk(root)
  return removed
}

/**
 * 删一个会话（不再级联；级联在批量入口做）。
 * @param {object} ctx 插件上下文
 * @param {string} id 会话 id
 * @param {{ fallbackCwd?: string, header?: object, record?: object, keepPlacement?: boolean, keepPackages?: boolean, op?: string }} [options]
 *   keepPackages：默认 `true`（保留 `SessionsExport/` 里的同步包）；传 `false` 才顺手删包，
 *   只给回溯这种改写了日志的路径用。
 */
export async function deleteSession(ctx, id, options = {}) {
  const persistence = requireService(ctx, 'sessionPersistence')
  const registry = optionalService(ctx, 'workspaceRegistry')
  const agents = optionalService(ctx, 'agents')

  const agent = agents && typeof agents.get === 'function' ? agents.get(id) : undefined
  if (agent && (agent.busy === true || (agent.session && agent.session.running === true))) {
    throw new Error('会话正在运行，不能删除')
  }

  const place = await locate(persistence, options.header ?? null, id)
  const live = Boolean(optionalService(ctx, 'sessions')?.get?.(id))

  // 先刷盘再删；避免删完后 flush 又把日志写回来。
  if (live) await flushLiveSession(ctx, id)

  // 1. 删磁盘工件。文件被活句柄占用时先卸载再重试一次。
  const existed = place.dir ? await pathExists(place.dir) : place.file ? await pathExists(place.file) : false
  let detached = false
  const removeArtifact = async () => {
    if (place.dir) {
      await rm(place.dir, { recursive: true, force: true })
    } else if (place.file) {
      await rm(place.file, { force: true })
    }
  }
  if (place.dir || place.file) {
    try {
      await removeArtifact()
    } catch (error) {
      if (!live) throw error
      detached = await detachLiveSession(ctx, id, { flush: false })
      await removeArtifact()
    }
  }

  // 2. 卸载活会话（上面没卸载过的话）。这是侧栏立即消失的关键。
  if (live && !detached) {
    detached = await detachLiveSession(ctx, id, { flush: false })
  }

  // 3. 复核：磁盘上不能还有工件；stat 仍返回带 location 的快照也算失败。
  if (place.dir && (await pathExists(place.dir))) {
    throw new Error(`删除后会话目录仍然存在：${place.dir}`)
  }
  if (place.file && (await pathExists(place.file))) {
    throw new Error(`删除后会话文件仍然存在：${place.file}`)
  }
  if (!existed && !detached) {
    throw new Error(
      place.file
        ? '会话文件已不存在，且它不在内存中；未执行删除（可能已被清理过，请刷新后重试）'
        : '找不到这个会话的转录文件，未删除',
    )
  }
  try {
    const after = await persistence.stat(id)
    if (after && after.location && typeof after.location.path === 'string' && (await pathExists(after.location.path))) {
      throw new Error(`删除后会话仍在持久化中：${after.location.path}`)
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('删除后会话仍在持久化中')) throw error
  }

  // 4. 工作区记账、归档/置顶集合。同 id 重建时保留位置，由调用方接管。
  if (options.keepPlacement !== true && registry && typeof registry.list === 'function') {
    for (const workspace of registry.list() || []) {
      const listed = Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(id)
      if (!listed || typeof workspace.detachSession !== 'function') continue
      try {
        await workspace.detachSession(id)
      } catch {
        // 已摘除时忽略。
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

  // 5. 从所有工作区会话树里移除该会话节点，避免留下点不开的幽灵节点。
  //    同 id 重建时保留节点，等新会话写入后继续复用。
  if (options.keepPlacement !== true) {
    try {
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
    } catch {
      // 树清理失败不影响会话本身的删除；doctor 会报告残留。
    }
  }

  // 6. 投影缓存。
  //    DSH 0.3 的 `sessionProjectionCache` 只提供 write / checkpointRowsFor /
  //    checkpointRowsForHeader，没有删除接口（旧版的 requireTable 已移除），
  //    缓存本身仍是 `storages/session_projcache/sessions/<id>.json` 一个文件
  //    （2026-12-14 按实盘核对），所以直接删文件就是完整清理。
  await dropProjectionCache(id)

  // 7. 同步包：默认保留（`SessionsExport/` 里的包是用户的备份，删会话不连坐）。
  //    只有回溯这类日志被改写过的路径会传 keepPackages: false 清掉对不上的旧包。
  const workspaceCwd =
    typeof options.fallbackCwd === 'string' && options.fallbackCwd.length > 0
      ? options.fallbackCwd
      : place.header && typeof place.header.cwd === 'string' && place.header.cwd.length > 0
        ? place.header.cwd
        : typeof options.header === 'object' && options.header && typeof options.header.cwd === 'string' && options.header.cwd.length > 0
          ? options.header.cwd
          : process.cwd()
  const removedPackages = options.keepPackages === false ? await removeSyncPackages(id, workspaceCwd) : []

  // 8. 冷会话没有 disposed 事件，直接通知客户端移除行。
  if (!detached) {
    try {
      ctx.emit('api-session/removed', id)
    } catch {
      // 通知失败不影响删除本身。
    }
  }

  await recordTransaction({
    op: typeof options.op === 'string' && options.op.length > 0 ? options.op : 'delete',
    id,
    detached,
    removed: existed || detached,
    ...(removedPackages.length > 0 ? { syncPackages: removedPackages } : {}),
    ...(options.keepPlacement === true ? { keepPlacement: true } : {}),
  })
  return { id, removed: existed || detached, detached, removedPackages }
}

/**
 * @returns {object[]} 删除能力
 */
export function deleteCapabilities() {
  return [
    {
      id: 'lifecycle.delete',
      toolName: 'delete',
      description:
        '删除会话；子代理会话随上级一起删除。SessionsExport 里的同步包保留（备份不连坐），要清就用同步面板的「删包」。运行中的会话拒绝删除。ids 支持多个。',
      parameters: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: '要删除的会话 id（完整 id 或唯一前缀）' },
        },
        required: ['ids'],
        additionalProperties: false,
      },
      meta: { destructive: true, needsConfirm: true },
      run: async (ctx, args) => {
        const wanted = Array.isArray(args.ids) ? args.ids.map((value) => String(value)).filter(Boolean) : []
        if (wanted.length === 0) throw new Error('ids 不能为空')
        const query = requireService(ctx, 'sessionQuery')
        const records = await query.listSessions()
        const byId = new Map()
        for (const record of Array.isArray(records) ? records : []) {
          const header = record && record.header ? record.header : record
          if (header && typeof header.id === 'string') byId.set(header.id, { header, record })
        }
        const resolved = wanted.map((input) => {
          if (byId.has(input)) return input
          const matches = [...byId.keys()].filter((id) => id.startsWith(input))
          if (matches.length === 1) return matches[0]
          throw new Error(`找不到会话 ${input}`)
        })
        const targets = await collectTargets(ctx, resolved)
        const deleted = []
        const failures = []
        for (const id of targets) {
          const entry = byId.get(id)
          try {
            const result = await deleteSession(ctx, id, {
              fallbackCwd: entry && entry.header && entry.header.cwd ? entry.header.cwd : process.cwd(),
              header: entry ? entry.header : null,
              record: entry ? entry.record : null,
            })
            deleted.push(result)
          } catch (error) {
            failures.push({ id, reason: error instanceof Error ? error.message : String(error) })
          }
        }
        return { requested: resolved, deleted, failures }
      },
    },
  ]
}
