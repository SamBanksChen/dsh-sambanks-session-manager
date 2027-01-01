/**
 * 同步能力（L2 backup）：会话树范围 ↔ `SessionsExport/` 同步包，双向保持最新。
 *
 * 约定：
 *   - 包 = `SessionsExport/<树文件夹...>/<标题>-<id8>.jsonl.zstd`，一个会话一份；
 *     配对以**包内 header.id** 为准，标题/文件夹改名后仍能认出来。
 *   - 单项状态看内容：会话日志只追加，先去掉尾部 `session/end-seed` 恢复标记（DSH 打开/恢复
 *     会话时就会追加它，不代表内容变化），再比较两侧事件的前缀关系——
 *       包内容是本地前缀 → local-newer；本地内容是包前缀 → package-newer；
 *       互不为前缀 → conflict；内容指纹（事件 + 除 cwd 外的头字段）相同 → same。
 *   - 一次同步只有一个默认方向（写包 / 导回，不出现「混合」）：自动判断只定默认行为，
 *     单个会话/包与整体方向不符时只能由用户决定（显式 `direction` 或逐项 `overrides`）。
 *     directionOf() 用两侧最后一条真实内容事件的时间判断，不用文件 mtime；
 *     非一致项的默认动作全部跟方向走。
 *   - 动作：export 写包；import 覆盖本地；drop-package 直接删包；skip 不动。
 *     **所有动作都不再自己留备份**：删除就是删除，备份是用户显式「导出」的事。
 *   - 子会话不单独决策：父会话定了动作，子会话跟随（父会话一致时才用自己的动作）。
 *   - 只由 GUI 右键「同步…」调用，不注册成 agent 工具。
 */

import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { buildIndex, optionalService } from '../domain/index.js'
import { findNode, folderPathOfSession, readStore, treeOf } from '../domain/tree.js'
import { backupDir, exportDir, samePath, sanitizeTitle, shortId, syncFileName, workspacePathOf } from '../kernel/paths.js'
import { parseLog } from '../kernel/codec.js'
import { recordTransaction } from '../domain/journal.js'
import { readTranscript } from './transcript.js'
import { importSessionBuffer } from './import-core.js'
import { planImageOffload } from '../domain/images.js'
import { offloadSessionImages } from './image-offload.js'

const PKG_NAME = /\.jsonl(?:\.zstd|\.zst)?$/i

function hashOf(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

/**
 * 去掉尾部连续的 `session/end-seed`（恢复标记）。
 * DSH 打开/恢复会话（resume/restore）时会向日志追加一条这种标记，
 * 它不代表用户内容变化：同步比较、默认方向与时间显示都不能把它算进去。
 */
function withoutResumeMarkers(events) {
  if (!Array.isArray(events)) return events
  let end = events.length
  while (end > 0 && events[end - 1] && events[end - 1].type === 'session/end-seed') end -= 1
  return end === events.length ? events : events.slice(0, end)
}

/** 真实内容最后一条事件的时间（events 应已去掉尾部恢复标记）。 */
function contentTimeOf(events) {
  if (!Array.isArray(events) || events.length === 0) return 0
  const last = events[events.length - 1]
  return last && Number.isFinite(last.time) ? last.time : 0
}

/**
 * 内容指纹：事件 + 除 cwd 外的头字段。
 * 不用原始字节：导入会按目标工作区重写 cwd 并重新编码，字节必然不同，
 * 但内容其实一致；跨机器同步后不该继续显示「本地较新」。
 */
function contentHashOf(header, events) {
  return hashOf(
    Buffer.from(
      JSON.stringify({
        id: header.id,
        createdAt: header.createdAt,
        isSeeded: header.isSeeded === true,
        delegationDepth: Number.isInteger(header.delegationDepth) ? header.delegationDepth : 0,
        parentSession: header.parentSession || null,
        origin: header.origin === 'subagent' ? 'subagent' : null,
        agentPreset: header.agentPreset || null,
        events: withoutResumeMarkers(events),
      }),
    ),
  )
}

function safeFolders(titles) {
  return (titles || []).map((title) => sanitizeTitle(title) || '未命名文件夹')
}

/** 文件夹节点在树里的标题路径（含自己）。 */
function folderPathOfNode(nodes, nodeId, prefix = []) {
  for (const node of nodes || []) {
    if (!node || typeof node !== 'object') continue
    if (node.type !== 'folder') continue
    const here = [...prefix, typeof node.title === 'string' && node.title.length > 0 ? node.title : '未命名文件夹']
    if (node.id === nodeId) return here
    const found = folderPathOfNode(node.children, nodeId, here)
    if (found) return found
  }
  return null
}

/** 目录里相对路径的文件夹标题（用于「仅包」条目落回树）。 */
function foldersOfFile(root, file) {
  const rel = relative(root, file.replace(/[\\/][^\\/]+$/, ''))
  return rel.length > 0 ? rel.split(/[\\/]+/).filter(Boolean) : []
}

function isUnder(dir, file) {
  const base = resolve(dir)
  const target = resolve(file)
  return target === base || target.startsWith(`${base}${sep}`)
}

function assertNotBackup(dir, workspacePath) {
  const backup = resolve(backupDir(workspacePath))
  const target = resolve(dir)
  if (target === backup || target.startsWith(`${backup}${sep}`)) {
    throw new Error('这个位置就是 SessionsExport/backup（备份目录）；请在会话树里给文件夹改名后再同步')
  }
}

function titleFromPackageName(name, id) {
  const base = name.replace(PKG_NAME, '')
  const short = shortId(id)
  if (!base || base === short) return ''
  return base.replace(new RegExp(`-${short}$`, 'i'), '') || base
}

async function flushLive(ctx, id) {
  const sessions = optionalService(ctx, 'sessions')
  if (!sessions || typeof sessions.get !== 'function' || typeof sessions.flush !== 'function') return
  const live = sessions.get(id)
  if (!live) return
  try {
    await sessions.flush(live)
  } catch {
    // 刷盘失败不阻断同步；导出会退回内存编码。
  }
}

/** 只取文件时间/体积（读不到日志时的兜底；不参与默认方向判断）。 */
async function localStamp(ctx, id) {
  const persistence = optionalService(ctx, 'sessionPersistence')
  if (persistence && typeof persistence.stat === 'function') {
    try {
      const snapshot = await persistence.stat(id)
      const path = snapshot && snapshot.location && snapshot.location.path
      if (typeof path === 'string' && path.length > 0) {
        const info = await stat(path)
        return { mtimeMs: info.mtimeMs, bytes: info.size }
      }
    } catch {
      // 文件不可读时退回内存时间。
    }
  }
  await flushLive(ctx, id)
  return { mtimeMs: Date.now(), bytes: null }
}

/** 读完整字节（配对比较需要 hash）；`events` 只给前缀判定用，调用方用完即弃。 */
async function localBytes(ctx, id) {
  await flushLive(ctx, id)
  const transcript = await readTranscript(ctx, id)
  if (!transcript) return null
  let hash = null
  let events = null
  try {
    const parsed = parseLog(transcript.buffer)
    events = withoutResumeMarkers(parsed.events)
    hash = contentHashOf(parsed.header, events)
  } catch {
    // 坏日志不参与「内容一致」判定，按冲突处理。
  }
  return {
    mtimeMs: transcript.mtimeMs,
    contentTimeMs: contentTimeOf(events),
    bytes: transcript.bytes,
    hash,
    events,
    source: transcript.source,
  }
}

/** 递归扫描一个工作区的 SessionsExport（跳过 backup/）。 */
async function scanPackages(root) {
  const backup = resolve(join(root, 'backup'))
  const found = []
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
        if (resolve(full) !== backup) await walk(full)
        continue
      }
      if (!entry.isFile() || !PKG_NAME.test(entry.name)) continue
      try {
        const buffer = await readFile(full)
        const info = await stat(full)
        const parsed = parseLog(buffer)
        const header = parsed.header
        if (typeof header.id !== 'string' || header.id.length === 0) continue
        const content = withoutResumeMarkers(parsed.events)
        found.push({
          file: full,
          name: entry.name,
          folders: foldersOfFile(root, full),
          mtimeMs: info.mtimeMs,
          contentTimeMs: contentTimeOf(content),
          bytes: buffer.length,
          hash: contentHashOf(header, content),
          id: header.id,
          parentSession: typeof header.parentSession === 'string' && header.parentSession.length > 0 ? header.parentSession : null,
          origin: header.origin === 'subagent' ? 'subagent' : 'normal',
          title: titleFromPackageName(entry.name, header.id),
        })
      } catch {
        // 坏包 / 不可读：跳过，其它包照常比对。
      }
    }
  }
  await walk(root)
  return found
}

/**
 * 前缀判定：短的那份事件是不是长的那份的开头。
 * 会话日志只追加，所以这是「谁更新」的硬证据，不依赖文件 mtime。
 */
function isPrefixOf(shortEvents, longEvents) {
  if (!Array.isArray(shortEvents) || !Array.isArray(longEvents)) return false
  if (shortEvents.length === 0) return true
  if (shortEvents.length > longEvents.length) return false
  for (let at = 0; at < shortEvents.length; at += 1) {
    if (JSON.stringify(shortEvents[at]) !== JSON.stringify(longEvents[at])) return false
  }
  return true
}

/** 两侧都有内容时定状态：指纹相同 → same；一方是另一方前缀 → 谁长谁新；否则 conflict。 */
function decide(local, pkg, packageEvents) {
  if (local.hash && pkg.hash && local.hash === pkg.hash) return 'same'
  if (!local.hash || !pkg.hash || !Array.isArray(local.events) || !Array.isArray(packageEvents)) return 'conflict'
  if (isPrefixOf(packageEvents, local.events)) return 'local-newer'
  if (isPrefixOf(local.events, packageEvents)) return 'package-newer'
  return 'conflict'
}

/**
 * 每种状态可选的动作，列顺序固定：第一列写包（仅包项为删包——删除是写包的一种特定形式），
 * 第二列导回。默认动作不改变列序，由 `defaultAction` 字段另行给出：
 * 反向允许，但执行前要二次确认（GUI 负责）；内容已证明方向的项也给反向，用户说了算。
 */
const ACTIONS = {
  same: [],
  'local-only': [
    { action: 'export', label: '写包', tone: 'export' },
    // 包里没有这个会话：按钮照常可选（只为对齐），但选了就是不执行（noop）。
    { action: 'import', label: '导回', tone: 'import', noop: true },
  ],
  'local-newer': [
    { action: 'export', label: '写包', tone: 'export' },
    { action: 'import', label: '导回', tone: 'import' },
  ],
  'package-newer': [
    { action: 'export', label: '写包', tone: 'export' },
    { action: 'import', label: '导回', tone: 'import' },
  ],
  'package-only': [
    { action: 'drop-package', label: '删包', tone: 'drop' },
    { action: 'import', label: '导回', tone: 'import' },
  ],
  conflict: [
    { action: 'export', label: '写包', tone: 'export' },
    { action: 'import', label: '导回', tone: 'import' },
  ],
}

/** 这一项指向哪一侧更新，以及那次真实内容更新的时间（不含恢复标记与文件 mtime）。 */
function newerSideOf(item) {
  const localAt = Number.isFinite(item.local && item.local.contentTimeMs) ? item.local.contentTimeMs : 0
  const packageAt = Number.isFinite(item.package && item.package.contentTimeMs) ? item.package.contentTimeMs : 0
  if (item.status === 'local-only' || item.status === 'local-newer') return { side: 'export', at: localAt }
  if (item.status === 'package-only' || item.status === 'package-newer') return { side: 'import', at: packageAt }
  // conflict：内容上分不出谁新，按最后真实内容事件的时间取更晚的一侧；相同按写包。
  return packageAt > localAt ? { side: 'import', at: packageAt } : { side: 'export', at: localAt }
}

/** 候选里谁的真实内容事件时间最新就跟谁；时间相同（或读不到时间）固定写包。 */
function latestSideOf(items) {
  let best = null
  for (const item of items) {
    const candidate = newerSideOf(item)
    if (
      best === null ||
      candidate.at > best.at ||
      (candidate.at === best.at && candidate.side === 'export' && best.side !== 'export')
    ) {
      best = candidate
    }
  }
  return best ? best.side : 'none'
}

/**
 * 一个范围里的整体方向（只给默认动作的初始建议，不是硬规则；错了用户可在面板里改）。
 *   1. 两边都有内容且不一致的项（本地较新 / 包较新 / 冲突）：取其中最后真实内容事件时间最晚的一侧；
 *   2. 没有这类项（或它们全部一致）：看只有一边有的项（仅本地 / 仅包），同样取更晚的一侧；
 *   3. 什么都没有 → none（没有要同步的内容）。
 * 时间相同或读不到时间时固定写包。文件 mtime 与尾部 `session/end-seed` 恢复标记不参与。
 */
function directionOf(items) {
  const paired = items.filter(
    (item) => item.status === 'local-newer' || item.status === 'package-newer' || item.status === 'conflict',
  )
  if (paired.length > 0) return latestSideOf(paired)
  const single = items.filter((item) => item.status === 'local-only' || item.status === 'package-only')
  return latestSideOf(single)
}

/** 状态 + 整体方向 → 这一项的默认动作；非一致项全部跟整体方向走。 */
function defaultAction(status, direction) {
  if (status === 'same') return 'skip'
  // 仅本地在导回方向下没有包可导，默认不动（可手动改为写包）。
  if (status === 'local-only') return direction === 'import' ? 'skip' : 'export'
  // 仅包在写包方向下当本地已删的过期包处理：默认删包。
  if (status === 'package-only') return direction === 'export' ? 'drop-package' : 'import'
  // local-newer / package-newer / conflict：默认都跟整体方向走，反向由用户逐项改。
  return direction === 'import' ? 'import' : 'export'
}

function actionsOf(status) {
  return ACTIONS[status] || []
}

/** 用户给的逐项选择：只保留字符串值，其余忽略。 */
function normalizeOverrides(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const out = {}
  for (const [key, value] of Object.entries(input)) {
    if (typeof key !== 'string' || key.length === 0) continue
    if (typeof value !== 'string' || value.length === 0) continue
    out[key] = value
  }
  return out
}

/** 定这一项这次做什么：合法覆盖优先，否则按整体方向给默认动作。 */
function resolveAction(item, overrides, direction) {
  const options = actionsOf(item.status)
  if (options.length === 0) return 'skip'
  const wanted = Object.prototype.hasOwnProperty.call(overrides, item.sessionId) ? overrides[item.sessionId] : null
  const chosen = typeof wanted === 'string' ? options.find((option) => option.action === wanted) : null
  // 选了 noop 的选项：显示上算选中，执行时什么都不做。
  if (chosen) return chosen.noop === true ? 'skip' : chosen.action
  const fallback = defaultAction(item.status, direction)
  if (fallback === 'skip') return 'skip'
  const preferred = options.find((option) => option.action === fallback) || options[0]
  return preferred.noop === true ? 'skip' : preferred.action
}


function trimSession(row, extra = {}) {
  return {
    sessionId: row.id,
    title: row.title || '',
    live: row.live === true,
    origin: row.origin === 'subagent' ? 'subagent' : 'normal',
    ...extra,
  }
}

/** 取一个顶层会话 + 它的子智能体后代。 */
function withSubagents(row, byId, childrenOf) {
  const subagents = []
  const queue = [...(childrenOf.get(row.id) || [])]
  while (queue.length > 0) {
    const child = queue.shift()
    if (!child || child.origin !== 'subagent') continue
    subagents.push(child)
    queue.push(...(childrenOf.get(child.id) || []))
  }
  return subagents.filter((child) => byId.has(child.id))
}

async function describePair(ctx, row, pkg) {
  // 本地总是读一次内容：仅本地项也要用「最后真实内容事件时间」参与默认方向判断，而不是文件 mtime。
  const local = await localBytes(ctx, row.id)
  const stamp = local ? null : await localStamp(ctx, row.id)
  const localInfo = local
    ? { mtimeMs: local.mtimeMs, contentTimeMs: local.contentTimeMs, bytes: local.bytes, live: row.live === true }
    : stamp
      ? { mtimeMs: stamp.mtimeMs, contentTimeMs: 0, bytes: stamp.bytes, live: row.live === true }
      : null
  let status = 'same'
  if (pkg && local) {
    // 指纹不同时才读包内事件做前缀判定：一次只hold一对，不把事件留在计划里。
    let packageEvents = null
    if (!(local.hash && pkg.hash && local.hash === pkg.hash)) {
      try {
        packageEvents = withoutResumeMarkers(parseLog(await readFile(pkg.file)).events)
      } catch {
        packageEvents = null
      }
    }
    status = decide(local, pkg, packageEvents)
  } else if (pkg) {
    status = 'package-only'
  } else if (localInfo) {
    status = 'local-only'
  }
  return {
    ...trimSession(row),
    local: localInfo,
    package: pkg
      ? {
          mtimeMs: pkg.mtimeMs,
          contentTimeMs: pkg.contentTimeMs,
          bytes: pkg.bytes,
          file: pkg.file,
          name: pkg.name,
          folders: pkg.folders,
        }
      : null,
    status,
  }
}

/** 构造同步计划（只读）。 */
export async function buildSyncPlan(ctx, args) {
  const workspaceId = typeof args.workspaceId === 'string' ? args.workspaceId : ''
  const nodeId = typeof args.nodeId === 'string' ? args.nodeId : ''
  const sessionId = typeof args.sessionId === 'string' ? args.sessionId : ''
  if (!nodeId && !sessionId) throw new Error('需要指定要同步的文件夹或会话')
  if (nodeId && sessionId) throw new Error('文件夹和会话只能选一个')

  const registry = optionalService(ctx, 'workspaceRegistry')
  const workspaces = registry && typeof registry.list === 'function' ? registry.list() || [] : []
  const index = await buildIndex(ctx, { all: true, withStats: false, includeArchived: true, limit: 5000 })
  const rowsById = new Map(index.sessions.map((row) => [row.id, row]))
  const store = await readStore()

  let row = null
  if (sessionId) {
    row = rowsById.get(sessionId) || index.sessions.find((item) => item.id.startsWith(sessionId))
    if (!row) throw new Error(`找不到会话 ${sessionId}`)
  }
  const workspace =
    (workspaceId ? workspaces.find((item) => item.id === workspaceId) : null) ||
    (row ? workspaces.find((item) => item.id === row.workspaceId) : null) ||
    (row ? workspaces.find((item) => samePath(workspacePathOf(registry, item), row.cwd)) : null)
  const workspacePath = workspacePathOf(registry, workspace)
  if (!workspace || workspacePath.length === 0) {
    throw new Error('会话所属工作区不可用，无法同步')
  }
  const tree = treeOf(store, workspace.id)
  const overrides = normalizeOverrides(args.overrides)
  const requestedDirection = args.direction === 'export' || args.direction === 'import' ? args.direction : null

  let scope
  if (nodeId) {
    const found = findNode(tree.nodes, nodeId)
    if (!found || !found.node || found.node.type !== 'folder') throw new Error('找不到这个文件夹')
    const folderTitles = folderPathOfNode(tree.nodes, nodeId)
    if (!folderTitles) throw new Error('找不到这个文件夹的路径')
    const dir = join(exportDir(workspacePath), ...safeFolders(folderTitles))
    assertNotBackup(dir, workspacePath)
    scope = { kind: 'folder', title: found.node.title || '文件夹', folderTitles, dir }
  } else {
    if (row.blank === true) throw new Error('空白草稿没有可同步的内容')
    const folderTitles = folderPathOfSession(tree.nodes, row.id) || []
    const dir = join(exportDir(workspacePath), ...safeFolders(folderTitles))
    assertNotBackup(dir, workspacePath)
    scope = { kind: 'session', title: row.title || row.id, folderTitles, dir }
  }

  const childrenOf = new Map()
  for (const item of index.sessions) {
    if (!item || typeof item.parentSession !== 'string' || item.parentSession.length === 0) continue
    if (!childrenOf.has(item.parentSession)) childrenOf.set(item.parentSession, [])
    childrenOf.get(item.parentSession).push(item)
  }
  const knownIds = new Set(index.sessions.map((item) => item.id))
  const inWorkspace = (item) => item.workspaceId === workspace.id || samePath(item.cwd, workspacePath)
  const pathOf = (item) => folderPathOfSession(tree.nodes, item.id) || []
  const withinScope = (path) => scope.folderTitles.every((title, at) => path[at] === title)

  let roots
  if (scope.kind === 'folder') {
    roots = index.sessions.filter(
      (item) =>
        item.origin !== 'subagent' &&
        item.blank !== true &&
        inWorkspace(item) &&
        withinScope(pathOf(item)),
    )
  } else {
    roots = row.blank === true ? [] : [row]
  }

  const packages = await scanPackages(exportDir(workspacePath))
  const packagesById = new Map()
  const packagesUnderScope = []
  for (const pkg of packages) {
    const current = packagesById.get(pkg.id)
    if (!current || pkg.mtimeMs > current.mtimeMs) packagesById.set(pkg.id, pkg)
    if (scope.kind === 'folder' && isUnder(scope.dir, pkg.file)) packagesUnderScope.push(pkg)
  }

  const scopePackages = scope.kind === 'folder' ? packagesUnderScope : packages
  const parentOfPackage = new Map()
  for (const pkg of scopePackages) {
    if (!pkg.parentSession) continue
    if (!parentOfPackage.has(pkg.parentSession)) parentOfPackage.set(pkg.parentSession, [])
    parentOfPackage.get(pkg.parentSession).push(pkg)
  }
  const packageSubtree = (rootId) => {
    const seen = new Set()
    const out = []
    const queue = [...(parentOfPackage.get(rootId) || [])]
    while (queue.length > 0) {
      const pkg = queue.shift()
      if (seen.has(pkg.id)) continue
      seen.add(pkg.id)
      out.push(packagesById.get(pkg.id) || pkg)
      queue.push(...(parentOfPackage.get(pkg.id) || []))
    }
    return out
  }

  const entries = []
  for (const root of roots) {
    const folderPath = pathOf(root)
    const subagentRows = withSubagents(root, rowsById, childrenOf)
    const rootPkg = packagesById.get(root.id) || null
    const entry = await describePair(ctx, root, rootPkg)
    entry.folderTitles = folderPath
    entry.exportDir = join(exportDir(workspacePath), ...safeFolders(folderPath))
    entry.children = []
    const childIds = new Set()
    for (const subagent of subagentRows) {
      const pkg = packagesById.get(subagent.id) || null
      const child = await describePair(ctx, subagent, pkg)
      child.folderTitles = folderPath
      childIds.add(subagent.id)
      entry.children.push(child)
    }
    // 子智能体在本地没了、但包里还有：跟父会话一起导回。
    const queue = [...(parentOfPackage.get(root.id) || [])]
    while (queue.length > 0) {
      const pkg = queue.shift()
      queue.push(...(parentOfPackage.get(pkg.id) || []))
      if (pkg.origin !== 'subagent' || knownIds.has(pkg.id) || childIds.has(pkg.id)) continue
      const chosen = packagesById.get(pkg.id) || pkg
      childIds.add(pkg.id)
      entry.children.push({
        sessionId: chosen.id,
        title: chosen.title || chosen.name.replace(/\.jsonl(?:\.zstd|\.zst)?$/i, ''),
        live: false,
        origin: 'subagent',
        local: null,
        package: { mtimeMs: chosen.mtimeMs, contentTimeMs: chosen.contentTimeMs, bytes: chosen.bytes, file: chosen.file, name: chosen.name, folders: chosen.folders },
        status: 'package-only',
        folderTitles: folderPath,
      })
    }
    entries.push(entry)
  }

  // 文件夹范围内、本地不存在的包 → 「仅包」，同步时导回。
  if (scope.kind === 'folder') {
    const seenRoots = new Set()
    for (const pkg of packagesUnderScope) {
      if (pkg.origin === 'subagent' || knownIds.has(pkg.id) || seenRoots.has(pkg.id)) continue
      seenRoots.add(pkg.id)
      const newest = packagesById.get(pkg.id) || pkg
      const entry = {
        sessionId: newest.id,
        title: newest.title || newest.name.replace(/\.jsonl(?:\.zstd|\.zst)?$/i, ''),
        live: false,
        origin: 'normal',
        local: null,
        package: { mtimeMs: newest.mtimeMs, contentTimeMs: newest.contentTimeMs, bytes: newest.bytes, file: newest.file, name: newest.name, folders: newest.folders },
        status: 'package-only',
        folderTitles: newest.folders,
        exportDir: scope.dir,
        children: [],
      }
      const childIds = new Set()
      for (const childPkg of packageSubtree(newest.id)) {
        if (childPkg.id === newest.id || knownIds.has(childPkg.id) || childIds.has(childPkg.id)) continue
        childIds.add(childPkg.id)
        entry.children.push({
          sessionId: childPkg.id,
          title: childPkg.title || childPkg.name.replace(/\.jsonl(?:\.zstd|\.zst)?$/i, ''),
          live: false,
          origin: 'subagent',
          local: null,
          package: { mtimeMs: childPkg.mtimeMs, contentTimeMs: childPkg.contentTimeMs, bytes: childPkg.bytes, file: childPkg.file, name: childPkg.name, folders: childPkg.folders },
          status: 'package-only',
          folderTitles: newest.folders,
        })
      }
      entries.push(entry)
    }
  }

  // 整体方向：先看两边都有的项、再按最新修改时间取舍只给一个默认值，不返回「混合」（见 directionOf）。
  const flat = entries.flatMap((entry) => [entry, ...(entry.children || [])])
  const suggested = directionOf(flat)
  const direction = requestedDirection || suggested

  // 每项附上可选动作与这次的动作；子会话跟着父会话，父会话一致时用自己的默认。
  for (const entry of entries) {
    entry.actions = actionsOf(entry.status)
    entry.defaultAction = defaultAction(entry.status, direction)
    entry.action = resolveAction(entry, overrides, direction)
    if (entry.status !== 'same' && entry.action !== 'skip' && entry.action !== entry.defaultAction) {
      entry.reversed = true
    }
    for (const child of entry.children || []) {
      child.actions = actionsOf(child.status)
      child.defaultAction = defaultAction(child.status, direction)
      const allowed = child.actions.map((option) => option.action)
      const wanted = Object.prototype.hasOwnProperty.call(overrides, child.sessionId) ? overrides[child.sessionId] : null
      let handled = false
      if (typeof wanted === 'string' && allowed.includes(wanted)) {
        const option = child.actions.find((candidate) => candidate.action === wanted)
        child.action = option && option.noop === true ? 'skip' : wanted
        child.overridden = true
        handled = true
      }
      if (!handled) {
        const inherited = entry.action !== 'skip' && child.status !== 'same' && allowed.includes(entry.action)
        if (inherited) {
          const option = child.actions.find((candidate) => candidate.action === entry.action)
          child.action = option && option.noop === true ? 'skip' : entry.action
          if (child.action !== 'skip') child.followsParent = true
        } else {
          child.action = resolveAction(child, {}, direction)
        }
      }
      if (child.status !== 'same' && child.action !== 'skip' && child.action !== child.defaultAction) {
        child.reversed = true
      }
    }
  }

  // 要动的排前面，「一致」沉底。
  entries.sort((left, right) => {
    if (left.status === 'same' && right.status !== 'same') return 1
    if (right.status === 'same' && left.status !== 'same') return -1
    return String(left.title || left.sessionId).localeCompare(String(right.title || right.sessionId), 'zh-CN')
  })
  const summary = {
    entries: entries.length,
    subagents: entries.reduce((sum, entry) => sum + entry.children.length, 0),
    same: 0,
    localOnly: 0,
    localNewer: 0,
    packageOnly: 0,
    packageNewer: 0,
    conflict: 0,
    decision: 0,
    reversed: 0,
    pending: 0,
    direction,
    suggested,
    actions: { export: 0, import: 0, 'drop-package': 0 },
  }
  const count = (item) => {
    const status = item.status
    if (status === 'local-only') summary.localOnly += 1
    else if (status === 'local-newer') summary.localNewer += 1
    else if (status === 'package-only') summary.packageOnly += 1
    else if (status === 'package-newer') summary.packageNewer += 1
    else if (status === 'conflict') summary.conflict += 1
    else summary.same += 1
    if (actionsOf(status).filter((option) => option.noop !== true).length > 1) summary.decision += 1
    if (item.reversed) summary.reversed += 1
    if (item.action && item.action !== 'skip') {
      summary.pending += 1
      if (Object.prototype.hasOwnProperty.call(summary.actions, item.action)) summary.actions[item.action] += 1
    }
  }
  for (const entry of entries) {
    count(entry)
    for (const child of entry.children) count(child)
  }

  return {
    scope: {
      kind: scope.kind,
      title: scope.title,
      workspaceId: workspace.id,
      workspacePath,
      folderTitles: scope.folderTitles,
      dir: scope.dir,
    },
    entries,
    summary,
    packagesScanned: packages.length,
  }
}

/** 导出前看本地是否还有未省略的历史图片；解析不了就交给后续导出流程照常报错。 */
function hasPendingImages(transcript) {
  try {
    return planImageOffload(parseLog(transcript.buffer).events).marker !== null
  } catch {
    return false
  }
}

async function exportOne(ctx, item, dir, allPackages) {
  await flushLive(ctx, item.sessionId)
  let transcript = await readTranscript(ctx, item.sessionId)
  if (!transcript) throw new Error('找不到日志文件，也没有可取的内存事件')
  let imagesOffloaded = 0
  if (hasPendingImages(transcript)) {
    // 同步写包前把本地也规范成「原文 + 原生省略标记」：包与本地一致，
    // 机器 A 继续追加后仍是本地前缀更长，不会因为标记位置不同而冲突。
    const fixed = await offloadSessionImages(ctx, item.sessionId)
    imagesOffloaded = fixed.newlyOffloaded
    transcript = await readTranscript(ctx, item.sessionId)
    if (!transcript) throw new Error('省略历史图片后读不到会话日志')
  }
  await mkdir(dir, { recursive: true })
  const file = join(dir, syncFileName(item.title, item.sessionId, { subagent: item.origin === 'subagent' }))
  await writeFile(file, transcript.buffer)
  // 同一会话的旧包（改名 / 移动留下）顺手清掉，保持「一个会话一个包」。
  for (const pkg of allPackages) {
    if (pkg.id !== item.sessionId) continue
    if (resolve(pkg.file) === resolve(file)) continue
    await rm(pkg.file, { force: true }).catch(() => {})
  }
  await recordTransaction({ op: 'sync-export', id: item.sessionId, file, imagesOffloaded })
  return { id: item.sessionId, title: item.title, file, bytes: transcript.bytes, imagesOffloaded }
}

async function importOne(ctx, item, workspacePath, workspace) {
  const pkg = item.package
  if (!pkg) throw new Error('没有可导入的包')
  const buffer = await readFile(pkg.file)
  const result = await importSessionBuffer(ctx, {
    buffer,
    file: pkg.file,
    folders: item.folderTitles || pkg.folders || [],
    targetCwd: workspacePath,
    workspace,
    overwrite: true,
    keepPlacement: true,
    op: 'sync-import',
  })
  return {
    id: result.id,
    title: item.title,
    file: pkg.file,
    overwritten: result.overwritten,
    events: result.events,
    imagesOffloaded: result.imagesOffloaded,
    imageMarkerSeq: result.imageMarkerSeq,
  }
}

/**
 * 删包：直接删掉这个会话在 `SessionsExport` 下的所有包（同一 id 只应有一份，
 * 改名/移动留下的残留一起收）。不留备份——删除就是删除。
 */
async function dropPackageOne(item, packages) {
  const seen = new Set()
  const files = []
  const push = (pkg) => {
    if (!pkg || typeof pkg.file !== 'string' || pkg.file.length === 0) return
    const key = resolve(pkg.file)
    if (seen.has(key)) return
    seen.add(key)
    files.push(pkg.file)
  }
  push(item.package)
  for (const pkg of packages) {
    if (pkg.id === item.sessionId) push(pkg)
  }
  if (files.length === 0) throw new Error('没有找到这个会话的包（可能已被删除），刷新后再同步')
  for (const file of files) await rm(file, { force: true })
  await recordTransaction({ op: 'sync-delete-package', id: item.sessionId, files })
  return { id: item.sessionId, title: item.title, files }
}

/** 执行同步（先算最新计划，再按每项的动作写包 / 导回 / 删包）。 */
export async function applySync(ctx, args) {
  const plan = await buildSyncPlan(ctx, args)
  const packages = await scanPackages(exportDir(plan.scope.workspacePath))
  const registry = optionalService(ctx, 'workspaceRegistry')
  const workspace =
    registry && typeof registry.list === 'function'
      ? (registry.list() || []).find((item) => item.id === plan.scope.workspaceId)
      : null
  if (!workspace) throw new Error('找不到工作区，无法同步')

  const result = {
    scope: plan.scope,
    exported: [],
    imported: [],
    deletedPackages: [],
    skipped: [],
    failures: [],
  }
  for (const entry of plan.entries) {
    const items = [entry, ...(entry.children || [])]
    for (const item of items) {
      const action = item.action || 'skip'
      if (action === 'skip') {
        result.skipped.push({ id: item.sessionId, title: item.title, status: item.status })
        continue
      }
      try {
        if (action === 'export') {
          const dir = item.folderTitles
            ? join(exportDir(plan.scope.workspacePath), ...safeFolders(item.folderTitles))
            : entry.exportDir
          result.exported.push(await exportOne(ctx, item, dir, packages))
        } else if (action === 'import') {
          result.imported.push(await importOne(ctx, item, plan.scope.workspacePath, workspace))
        } else if (action === 'drop-package') {
          result.deletedPackages.push(await dropPackageOne(item, packages))
        } else {
          throw new Error(`不认识的动作：${action}`)
        }
      } catch (error) {
        result.failures.push({
          id: item.sessionId,
          title: item.title,
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }
  return result
}

/** @returns {object[]} 同步能力（只走 GUI） */
export function syncCapabilities() {
  const parameters = {
    type: 'object',
    properties: {
      workspaceId: { type: 'string', description: '工作区 id（文件夹同步必填；会话同步可省略）' },
      nodeId: { type: 'string', description: '要同步的文件夹节点 id' },
      sessionId: { type: 'string', description: '要同步的会话 id（与 nodeId 二选一）' },
      direction: {
        type: 'string',
        enum: ['export', 'import'],
        description: '用户指定的整体方向（覆盖自动判断的初始方向）；不传则自动给默认方向',
      },
      overrides: {
        type: 'object',
        description: '逐项动作：{会话 id: export|import|drop-package}；只对当次执行有效，非法值回落默认',
        additionalProperties: { type: 'string' },
      },
    },
    additionalProperties: false,
  }
  return [
    {
      id: 'backup.sync-plan',
      toolName: 'sync-plan',
      agentTool: false,
      description:
        '比对会话树范围与 SessionsExport 包：按事件前缀判每项状态，给出一个整体默认方向（写包/导回，无同步项为 none）与每项默认动作；可用 direction 覆盖默认方向。',
      parameters,
      run: async (ctx, args) => buildSyncPlan(ctx, args),
    },
    {
      id: 'backup.sync-apply',
      toolName: 'sync-apply',
      agentTool: false,
      description: '按每项动作执行：写包 / 包覆盖本地 / 删包（真删，不留备份）；一致与不动跳过。',
      parameters,
      meta: { destructive: true, needsConfirm: true },
      run: async (ctx, args) => applySync(ctx, args),
    },
  ]
}
