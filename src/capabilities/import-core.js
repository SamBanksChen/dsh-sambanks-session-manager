/**
 * 导入共享实现（L2 辅助）：把一份 `*.jsonl.zstd` 字节重放成会话。
 *
 * 只给两条路用：
 *   - `backup.import`：设置页选文件、官网包转换后的落盘（非 agent 工具）；
 *   - `backup.sync-*`：按包覆盖同 id 会话。
 *
 * 规则：
 *   - 默认保留原 id、谱系字段与 `isSeeded`，并按日志重算 cut；
 *   - 同 id 已存在时默认新建副本（新 id）；`overwrite: true` 时先备份并删除
 *     原会话再用原 id 重建，`keepPlacement: true` 保留它在工作区树里的位置；
 *   - 子智能体会话只导入日志与谱系：不挂工作区、不写会话树；
 *   - 事件 seq 必须稠密，宁可拒绝也不改 seq；
 *   - 历史图片一律在末尾追加 DSH 原生 image/offload 标记（文字占位、不改旧事件），
 *     已省略的不会重复标记，见 docs/IMAGES.md。
 */

import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { optionalService, requireService } from '../domain/index.js'
import { checkLog, computeCut } from '../kernel/seed.js'
import { normalizeHeader } from '../kernel/header.js'
import { parseLog } from '../kernel/codec.js'
import { planImageOffload } from '../domain/images.js'
import {
  ensureFolderPath,
  makeSessionNode,
  readStore,
  removeSessionNodes,
  sessionIdsInTree,
  setTreeOf,
  treeOf,
  withTreeLock,
  writeStore,
} from '../domain/tree.js'
import { recordTransaction } from '../domain/journal.js'
import { samePath, workspacePathOf } from '../kernel/paths.js'
import { deleteSession } from './delete.js'

/** 导出文件后缀（`.jsonl` / `.jsonl.zstd` / `.jsonl.zst`）。 */
export const LOG_NAME = /\.jsonl(?:\.zstd|\.zst)?$/i

/** 递归收集导入文件，保留相对目录（用于还原树路径）。 */
export async function collectLogFiles(root, prefix = []) {
  const files = []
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
        await walk(full)
        continue
      }
      if (!entry.isFile() || !LOG_NAME.test(entry.name)) continue
      const rel = relative(root, dirname(full))
      const folders = [...prefix, ...(rel.length > 0 ? rel.split(/[\\/]+/).filter(Boolean) : [])]
      if (folders.length > prefix.length && folders[prefix.length].toLowerCase() === 'sessionsexport') {
        folders.splice(prefix.length, 1)
      }
      files.push({ file: full, folders })
    }
  }
  await walk(root)
  files.sort((left, right) => left.file.localeCompare(right.file))
  return files
}

/** 在 registry 里按路径找工作区实体。 */
export async function workspaceOf(ctx, path) {
  const registry = optionalService(ctx, 'workspaceRegistry')
  if (!registry) return null
  try {
    if (typeof registry.resolveByPath === 'function') {
      const found = await registry.resolveByPath(path)
      if (found) return found
    }
  } catch {
    // 退回列表比对。
  }
  if (typeof registry.list !== 'function') return null
  return (registry.list() || []).find((workspace) => samePath(workspacePathOf(registry, workspace), path)) || null
}

/**
 * 把导入会话挂到工作区并写进树。
 * @param {object} ctx 插件上下文
 * @param {object|null} workspace 工作区实体
 * @param {string} sessionId 会话 id
 * @param {string[]} folders 文件夹标题路径
 * @param {{ keepNode?: boolean }} [options] keepNode=true 时已有树节点原样保留（覆盖导入保持位置）
 */
export async function placeInWorkspace(ctx, workspace, sessionId, folders, options = {}) {
  if (!workspace) return { attached: false, tree: false }
  let attached = false
  if (typeof workspace.attachSession === 'function') {
    try {
      await workspace.attachSession(sessionId)
      attached = true
    } catch {
      attached = false
    }
  }
  let tree = false
  try {
    await withTreeLock(async () => {
      const store = await readStore()
      const entry = treeOf(store, workspace.id)
      if (options.keepNode === true && sessionIdsInTree(entry.nodes).has(sessionId)) {
        tree = true
        return
      }
      const list = ensureFolderPath(entry.nodes, folders)
      removeSessionNodes(entry.nodes, sessionId)
      list.push(makeSessionNode(sessionId))
      setTreeOf(store, workspace.id, entry.nodes)
      await writeStore(store)
      tree = true
    })
  } catch {
    tree = false
  }
  return { attached, tree }
}

/**
 * 导入一份日志字节。
 *
 * @param {object} ctx 插件上下文
 * @param {{
 *   buffer: Buffer,
 *   file?: string,
 *   folders?: string[],
 *   targetCwd: string,
 *   workspace?: object|null,
 *   overwrite?: boolean,
 *   keepPlacement?: boolean,
 *   op?: string
 * }} options
 * @returns {Promise<object>} 导入结果（id/copied/overwritten/events/imagesOffloaded/imageMarkerSeq/cut/attached/tree/header）
 */
export async function importSessionBuffer(ctx, options) {
  const {
    buffer,
    file = '',
    folders = [],
    targetCwd,
    workspace = null,
    overwrite = false,
    keepPlacement = false,
    op = 'import',
  } = options
  const persistence = requireService(ctx, 'sessionPersistence')
  const parsed = parseLog(buffer)
  const header = parsed.header
  const check = checkLog(header, parsed.events)
  if (!check.ok) throw new Error(`日志校验失败：${check.errors.join('；')}`)

  // 导入/导回统一把历史图片改成 DSH 原生省略标记：只在末尾追加一条
  // image/offload，原事件不改。包是本地前缀 + 这条标记，同步仍按追加判定。
  const offload = planImageOffload(parsed.events)
  const events = offload.marker === null ? parsed.events : [...parsed.events, offload.marker]

  const originalId = typeof header.id === 'string' && header.id.length > 0 ? header.id : `session-${randomUUID()}`
  const existing = await persistence.stat(originalId).catch(() => undefined)
  let id = originalId
  let copied = false
  let overwritten = false
  if (existing) {
    if (overwrite) {
      // 覆盖 = 删掉同 id 的旧会话，再用原 id 导入；删除失败就中止这一项。
      // `keepPackages`：正在导入的包就是这次覆盖的源，别把源文件一起删了。
      await deleteSession(ctx, originalId, {
        fallbackCwd: targetCwd,
        header: existing.header || null,
        keepPlacement,
        keepPackages: true,
        op,
      })
      overwritten = true
    } else {
      // 默认不动原会话：新 id 副本。
      id = `session-${randomUUID()}`
      copied = true
    }
  }

  const cut = computeCut(events)
  const normalized = normalizeHeader({
    type: 'session',
    version: typeof header.version === 'number' ? header.version : 4,
    id,
    createdAt: Number.isFinite(header.createdAt) ? header.createdAt : Date.now(),
    isSeeded: header.isSeeded === true,
    delegationDepth: Number.isInteger(header.delegationDepth) ? header.delegationDepth : 0,
    cwd: targetCwd,
    ...(typeof header.parentSession === 'string' && header.parentSession.length > 0
      ? { parentSession: header.parentSession }
      : {}),
    ...(header.origin === 'subagent' ? { origin: 'subagent' } : {}),
    ...(typeof header.agentPreset === 'string' && header.agentPreset.length > 0
      ? { agentPreset: header.agentPreset }
      : {}),
  })
  // persistence.create 接收的是 SessionHeader（不含物理头行的 type 字段）。
  const nextHeader = { ...normalized }
  delete nextHeader.type

  const handle = await persistence.create(
    nextHeader,
    nextHeader.isSeeded ? { inheritedEventCount: cut } : undefined,
  )
  try {
    if (events.length > 0) await handle.append(events)
    await handle.flush()
  } finally {
    await handle.close()
  }

  // 子智能体会话不是独立会话行：照常写日志/保留 id 与 parentSession，
  // 但不 attach 到工作区、也不写树节点。
  const placement =
    nextHeader.origin === 'subagent'
      ? { attached: false, tree: false }
      : await placeInWorkspace(ctx, workspace, id, folders, { keepNode: keepPlacement && overwritten })
  await recordTransaction({
    op,
    id,
    from: file,
    folders,
    copied,
    overwritten,
    imagesOffloaded: offload.newlyOffloaded,
    ...(offload.marker ? { imageMarkerSeq: offload.marker.seq } : {}),
  })
  try {
    ctx.emit('api-session/added', {
      sessionId: id,
      updatedAt: Date.now(),
      running: false,
      blank: false,
      agentAvailable: false,
      cwd: nextHeader.cwd,
      ...(nextHeader.parentSession ? { parentSessionId: nextHeader.parentSession } : {}),
      ...(nextHeader.origin ? { origin: nextHeader.origin } : {}),
    })
  } catch {
    // 通知失败不影响导入结果，刷新后仍可见。
  }
  return {
    id,
    file: file ? basename(file) : '',
    folders,
    copied,
    overwritten,
    events: events.length,
    imagesOffloaded: offload.newlyOffloaded,
    imageMarkerSeq: offload.marker ? offload.marker.seq : null,
    cut: nextHeader.isSeeded ? cut : null,
    attached: placement.attached,
    tree: placement.tree,
    header: nextHeader,
  }
}

/** 读一个文件并导入（`backup.import` 用）。 */
export async function importLogFile(ctx, entry, options) {
  const buffer = await readFile(entry.file)
  return importSessionBuffer(ctx, { ...options, buffer, file: entry.file, folders: entry.folders })
}
