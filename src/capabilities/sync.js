/**
 * 同步能力（L2 backup）：会话树范围 ↔ `SessionsExport/` 同步包，双向保持最新。
 *
 * 约定：
 *   - 包 = `SessionsExport/<树文件夹...>/<标题>-<id8>.jsonl.zstd`，一个会话一份；
 *     配对以**包内 header.id** 为准，标题/文件夹改名后仍能认出来。
 *   - 一致 = 内容指纹相同（事件 + 除 cwd 外的头字段）；不一致时按文件 mtime 判断谁新。
 *   - 镜像策略：本地较新 / 仅本地 → 写包；包较新 / 仅包 → 覆盖本地（旧日志先备份
 *     到 `SessionsExport/backup/`）；时间相同但内容不同 → 视为冲突，保留本地并写包。
 *   - 子智能体会话跟着父会话一起同步，包放在父会话所在文件夹；只列父会话。
 *   - 只由 GUI 右键「同步…」调用，不注册成 agent 工具。
 */

import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { buildIndex, optionalService } from '../domain/index.js'
import { findNode, folderPathOfSession, readStore, treeOf } from '../domain/tree.js'
import { backupDir, exportDir, samePath, sanitizeTitle, shortId, syncFileName } from '../kernel/paths.js'
import { parseLog } from '../kernel/codec.js'
import { recordTransaction } from '../domain/journal.js'
import { readTranscript } from './transcript.js'
import { importSessionBuffer } from './import-core.js'

const PKG_NAME = /\.jsonl(?:\.zstd|\.zst)?$/i

function hashOf(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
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
        events,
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

/** 只取时间/体积；内存会话按「现在」算，导出方向一定赢。 */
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

/** 读完整字节（配对比较需要 hash）。 */
async function localBytes(ctx, id) {
  await flushLive(ctx, id)
  const transcript = await readTranscript(ctx, id)
  if (!transcript) return null
  let hash = null
  try {
    const parsed = parseLog(transcript.buffer)
    hash = contentHashOf(parsed.header, parsed.events)
  } catch {
    // 坏日志不参与「内容一致」判定，按时间比较。
  }
  return {
    mtimeMs: transcript.mtimeMs,
    bytes: transcript.bytes,
    hash,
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
        found.push({
          file: full,
          name: entry.name,
          folders: foldersOfFile(root, full),
          mtimeMs: info.mtimeMs,
          bytes: buffer.length,
          hash: contentHashOf(header, parsed.events),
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

function decide(local, pkg) {
  if (!local && !pkg) return 'same'
  if (!local) return 'package-only'
  if (!pkg) return 'local-only'
  if (local.hash && pkg.hash && local.hash === pkg.hash) return 'same'
  if (local.mtimeMs > pkg.mtimeMs) return 'local-newer'
  if (pkg.mtimeMs > local.mtimeMs) return 'package-newer'
  return 'conflict'
}

function actionOf(status) {
  if (status === 'local-only' || status === 'local-newer' || status === 'conflict') return 'export'
  if (status === 'package-only' || status === 'package-newer') return 'import'
  return 'skip'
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
  const local = pkg ? await localBytes(ctx, row.id) : null
  const stamp = local ? null : await localStamp(ctx, row.id)
  const localInfo = local
    ? { mtimeMs: local.mtimeMs, bytes: local.bytes, live: row.live === true }
    : stamp
      ? { mtimeMs: stamp.mtimeMs, bytes: stamp.bytes, live: row.live === true }
      : null
  // 本地读不出来时宁可标成冲突（保留本地），也不拿包去覆盖。
  const status = pkg ? (local ? decide(local, pkg) : 'conflict') : localInfo ? 'local-only' : 'same'
  return {
    ...trimSession(row),
    local: localInfo,
    package: pkg
      ? { mtimeMs: pkg.mtimeMs, bytes: pkg.bytes, file: pkg.file, name: pkg.name, folders: pkg.folders }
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
    (row ? workspaces.find((item) => samePath(item.path, row.cwd)) : null)
  if (!workspace || typeof workspace.path !== 'string' || workspace.path.length === 0) {
    throw new Error('会话所属工作区不可用，无法同步')
  }
  const workspacePath = workspace.path
  const tree = treeOf(store, workspace.id)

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
        package: { mtimeMs: chosen.mtimeMs, bytes: chosen.bytes, file: chosen.file, name: chosen.name, folders: chosen.folders },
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
        package: { mtimeMs: newest.mtimeMs, bytes: newest.bytes, file: newest.file, name: newest.name, folders: newest.folders },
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
          package: { mtimeMs: childPkg.mtimeMs, bytes: childPkg.bytes, file: childPkg.file, name: childPkg.name, folders: childPkg.folders },
          status: 'package-only',
          folderTitles: newest.folders,
        })
      }
      entries.push(entry)
    }
  }

  entries.sort((left, right) => {
    if (left.status === 'package-only' && right.status !== 'package-only') return 1
    if (right.status === 'package-only' && left.status !== 'package-only') return -1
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
    pending: 0,
  }
  const count = (status) => {
    if (status === 'local-only') summary.localOnly += 1
    else if (status === 'local-newer') summary.localNewer += 1
    else if (status === 'package-only') summary.packageOnly += 1
    else if (status === 'package-newer') summary.packageNewer += 1
    else if (status === 'conflict') summary.conflict += 1
    else summary.same += 1
    if (actionOf(status) !== 'skip') summary.pending += 1
  }
  for (const entry of entries) {
    count(entry.status)
    for (const child of entry.children) count(child.status)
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

async function exportOne(ctx, item, dir, allPackages) {
  await flushLive(ctx, item.sessionId)
  const transcript = await readTranscript(ctx, item.sessionId)
  if (!transcript) throw new Error('找不到日志文件，也没有可取的内存事件')
  await mkdir(dir, { recursive: true })
  const file = join(dir, syncFileName(item.title, item.sessionId, { subagent: item.origin === 'subagent' }))
  await writeFile(file, transcript.buffer)
  // 同一会话的旧包（改名 / 移动留下）顺手清掉，保持「一个会话一个包」。
  for (const pkg of allPackages) {
    if (pkg.id !== item.sessionId) continue
    if (resolve(pkg.file) === resolve(file)) continue
    await rm(pkg.file, { force: true }).catch(() => {})
  }
  await recordTransaction({ op: 'sync-export', id: item.sessionId, file })
  return { id: item.sessionId, title: item.title, file, bytes: transcript.bytes }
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
  }
}

/** 执行同步（先算最新计划，再按状态写/导）。 */
export async function applySync(ctx, args) {
  const plan = await buildSyncPlan(ctx, args)
  const packages = await scanPackages(exportDir(plan.scope.workspacePath))
  const registry = optionalService(ctx, 'workspaceRegistry')
  const workspace =
    registry && typeof registry.list === 'function'
      ? (registry.list() || []).find((item) => item.id === plan.scope.workspaceId)
      : null
  if (!workspace) throw new Error('找不到工作区，无法同步')

  const result = { scope: plan.scope, exported: [], imported: [], skipped: [], failures: [] }
  for (const entry of plan.entries) {
    const items = [entry, ...(entry.children || [])]
    for (const item of items) {
      const action = actionOf(item.status)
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
        } else {
          result.imported.push(await importOne(ctx, item, plan.scope.workspacePath, workspace))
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
    },
    additionalProperties: false,
  }
  return [
    {
      id: 'backup.sync-plan',
      toolName: 'sync-plan',
      agentTool: false,
      description: '比对会话树范围与 SessionsExport 包的时间/内容，返回每项「一致/本地较新/包较新/仅本地/仅包」。',
      parameters,
      run: async (ctx, args) => buildSyncPlan(ctx, args),
    },
    {
      id: 'backup.sync-apply',
      toolName: 'sync-apply',
      agentTool: false,
      description: '按最新计划执行同步：本地较新/仅本地写包，包较新/仅包覆盖本地（旧日志先备份到 SessionsExport/backup）。',
      parameters,
      meta: { destructive: true, needsConfirm: true },
      run: async (ctx, args) => applySync(ctx, args),
    },
  ]
}
