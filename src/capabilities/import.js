/**
 * 导入能力（L2 backup）：把 `SessionsExport/<文件夹...>/<标题>.jsonl.zstd`
 * 按原日志重放成会话，并按目录层级放回会话树。
 *
 * 规则：
 *   - 同一 id = 同一会话；导入时发现同 id 已存在，默认新建副本（新 id）；
 *     显式传 `overwrite: true` 时先备份并删除原会话，再用原 id 导入；
 *   - 默认保留原 id、谱系字段与 `isSeeded`，并按日志重算 cut；
 *   - 子智能体会话（`origin === 'subagent'`）只导入日志与谱系：不挂工作区、不写会话树，
 *     否则侧栏会把它显示成普通会话行；
 *   - 事件 seq 必须稠密，宁可拒绝也不改 seq；
 *   - 目录层级 → 工作区会话树文件夹；文件不存在/头行坏/seq 不稠密都单独报失败。
 */

import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { optionalService, requireService } from '../domain/index.js'
import { checkLog, computeCut } from '../kernel/seed.js'
import { normalizeHeader } from '../kernel/header.js'
import { parseLog } from '../kernel/codec.js'
import { ensureFolderPath, makeSessionNode, readStore, removeSessionNodes, setTreeOf, treeOf, withTreeLock, writeStore } from '../domain/tree.js'
import { recordTransaction } from '../domain/journal.js'
import { samePath } from '../kernel/paths.js'
import { callerCwd } from './shared.js'
import { deleteSession } from './delete.js'

const LOG_NAME = /\.jsonl(?:\.zstd|\.zst)?$/i

/** 递归收集导入文件，保留相对目录（用于还原树路径）。 */
async function collectFiles(root, prefix = []) {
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
async function workspaceOf(ctx, path) {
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
  return (registry.list() || []).find((workspace) => samePath(workspace.path, path)) || null
}

/** 把导入会话挂到工作区并写进树。 */
async function placeInWorkspace(ctx, workspace, sessionId, folders) {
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
 * @returns {object[]} 导入能力
 */
export function importCapabilities() {
  return [
    {
      id: 'backup.import',
      toolName: 'import',
      description:
        '导入 SessionsExport 里的原始日志（或整个目录）：保留原 id/谱系/isSeeded 并重算 cut；目录层级自动还原成会话树文件夹。同 id 默认新建副本；overwrite=true 时先备份并覆盖原会话。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '日志文件，或含导出文件的目录（相对当前工作区或绝对路径）' },
          workspace: { type: 'string', description: '导入到哪个工作区目录，默认当前工作区' },
          overwrite: { type: 'boolean', description: '同 id 已存在时是否覆盖（默认 false，新建副本；覆盖前会先备份）' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      meta: { destructive: true, needsConfirm: true },
      run: async (ctx, args, exec) => {
        const cwd = callerCwd(ctx, exec)
        const raw = String(args.path || '').trim()
        if (raw.length === 0) throw new Error('path 不能为空')
        const source = isAbsolute(raw) ? raw : resolve(cwd, raw)
        const targetCwd =
          typeof args.workspace === 'string' && args.workspace.trim().length > 0
            ? isAbsolute(args.workspace)
              ? args.workspace
              : resolve(cwd, args.workspace)
            : cwd
        const persistence = requireService(ctx, 'sessionPersistence')
        const workspace = await workspaceOf(ctx, targetCwd)
        const registry = optionalService(ctx, 'workspaceRegistry')
        const base = basename(source)
        const sourceIsFile = LOG_NAME.test(base)
        const registryWorkspaces = registry && typeof registry.list === 'function' ? registry.list() || [] : []
        const isWorkspaceRoot = registryWorkspaces.some((item) => samePath(item.path, source))
        const prefix = sourceIsFile || base.toLowerCase() === 'sessionsexport' || isWorkspaceRoot ? [] : [base]
        const files = sourceIsFile ? [{ file: source, folders: [] }] : await collectFiles(source, prefix)
        if (files.length === 0) throw new Error(`在 ${source} 下没有找到 .jsonl.zstd 导出文件`)

        const imported = []
        const skipped = []
        const failures = []
        let overwrittenCount = 0
        for (const entry of files) {
          try {
            const buffer = await readFile(entry.file)
            const parsed = parseLog(buffer)
            const header = parsed.header
            const check = checkLog(header, parsed.events)
            if (!check.ok) throw new Error(`日志校验失败：${check.errors.join('；')}`)
            const originalId = typeof header.id === 'string' && header.id.length > 0 ? header.id : `session-${randomUUID()}`
            const existing = await persistence.stat(originalId).catch(() => undefined)
            let id = originalId
            let copied = false
            let overwritten = false
            if (existing) {
              if (args.overwrite === true) {
                // 覆盖 = 先备份并删掉同 id 的旧会话，再用原 id 导入；删除失败就中止这一项。
                await deleteSession(ctx, originalId, {
                  backup: true,
                  fallbackCwd: targetCwd,
                  header: existing.header || null,
                })
                overwritten = true
                overwrittenCount += 1
              } else {
                // 默认不动原会话：新 id 副本。
                id = `session-${randomUUID()}`
                copied = true
              }
            }

            const cut = computeCut(parsed.events)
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
              if (parsed.events.length > 0) await handle.append(parsed.events)
              await handle.flush()
            } finally {
              await handle.close()
            }

            // 子智能体会话不是独立会话行：照常写日志/保留 id 与 parentSession，
            // 但不 attach 到工作区、也不写树节点。store 里旧有的树节点不在这里清理（界面会跳过）。
            const placement =
              nextHeader.origin === 'subagent'
                ? { attached: false, tree: false }
                : await placeInWorkspace(ctx, workspace, id, entry.folders)
            await recordTransaction({
              op: 'import',
              id,
              from: entry.file,
              folders: entry.folders,
              copied,
              overwritten,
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
            imported.push({
              id,
              from: entry.file,
              file: basename(entry.file),
              folders: entry.folders,
              copied,
              overwritten,
              events: parsed.events.length,
              cut: nextHeader.isSeeded ? cut : null,
              attached: placement.attached,
              tree: placement.tree,
            })
          } catch (error) {
            failures.push({ file: entry.file, reason: error instanceof Error ? error.message : String(error) })
          }
        }
        return {
          target: targetCwd,
          importedCount: imported.length,
          overwrittenCount,
          skippedCount: skipped.length,
          imported,
          skipped,
          failures,
        }
      },
    },
  ]
}
