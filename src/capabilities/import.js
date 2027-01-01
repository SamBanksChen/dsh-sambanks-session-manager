/**
 * 单文件导入能力（L2 backup）：把设置页选中的 `*.jsonl.zstd` 重放成会话。
 *
 * 只从 GUI 的「导入」按钮进入（选哪个文件由文件选择器决定），**不注册成
 * agent 工具**——agent 拿到的是一批文件，没法逐个挑，误操作会一口气读入大量
 * 老会话。跨机器保持最新请用会话树右键「同步」，它按会话/文件夹范围执行。
 *
 * 规则见 `import-core.js`：同 id 默认新建副本，`overwrite: true` 时先备份再覆盖。
 */

import { basename, isAbsolute, resolve } from 'node:path'
import { optionalService, requireService } from '../domain/index.js'
import { samePath, workspacePathOf } from '../kernel/paths.js'
import { callerCwd } from './shared.js'
import { collectLogFiles, importLogFile, LOG_NAME, workspaceOf } from './import-core.js'

/**
 * @returns {object[]} 导入能力
 */
export function importCapabilities() {
  return [
    {
      id: 'backup.import',
      toolName: 'import',
      agentTool: false,
      description:
        '导入所选日志文件（或目录）：保留原 id/谱系/isSeeded 并重算 cut；目录层级自动还原成会话树文件夹。同 id 默认新建副本；overwrite=true 时先备份并覆盖原会话。',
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
        requireService(ctx, 'sessionPersistence')
        const workspace = await workspaceOf(ctx, targetCwd)
        const registry = optionalService(ctx, 'workspaceRegistry')
        const base = basename(source)
        const sourceIsFile = LOG_NAME.test(base)
        const registryWorkspaces = registry && typeof registry.list === 'function' ? registry.list() || [] : []
        const isWorkspaceRoot = registryWorkspaces.some((item) => samePath(workspacePathOf(registry, item), source))
        const prefix = sourceIsFile || base.toLowerCase() === 'sessionsexport' || isWorkspaceRoot ? [] : [base]
        const files = sourceIsFile ? [{ file: source, folders: [] }] : await collectLogFiles(source, prefix)
        if (files.length === 0) throw new Error(`在 ${source} 下没有找到 .jsonl.zstd 导出文件`)

        const imported = []
        const failures = []
        const overwrittenIds = []
        for (const entry of files) {
          try {
            const result = await importLogFile(ctx, entry, {
              targetCwd,
              workspace,
              overwrite: args.overwrite === true,
              op: 'import',
            })
            if (result.overwritten) overwrittenIds.push(result.id)
            imported.push({
              id: result.id,
              from: entry.file,
              file: basename(entry.file),
              folders: entry.folders,
              copied: result.copied,
              overwritten: result.overwritten,
              events: result.events,
              imagesOffloaded: result.imagesOffloaded,
              imageMarkerSeq: result.imageMarkerSeq,
              cut: result.cut,
              attached: result.attached,
              tree: result.tree,
            })
          } catch (error) {
            failures.push({ file: entry.file, reason: error instanceof Error ? error.message : String(error) })
          }
        }
        return {
          target: targetCwd,
          importedCount: imported.length,
          overwrittenCount: overwrittenIds.length,
          imported,
          failures,
        }
      },
    },
  ]
}
