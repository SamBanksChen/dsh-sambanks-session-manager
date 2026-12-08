/**
 * 备份能力（L2 backup）：导出会话原始日志。
 *
 * 导出 = 按字节复制持久化后端里的 `session.v4.jsonl.zstd`，不做任何格式转换，
 * 落到**该会话自己工作区**的 `SessionsExport/backup/<会话树文件夹...>/<标题>.jsonl.zstd`
 * （不是 DSH profile 目录）；重名时才补 id8 / 时间戳。
 * 这里的备份只用于灾难恢复；跨机器同步走 `/api/session-manager/sync-*`。
 */

import { mkdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildIndex, optionalService } from '../domain/index.js'
import { folderPathOfSession, readStore, treeOf } from '../domain/tree.js'
import { backupDir, formatStamp, sanitizeTitle, shortId } from '../kernel/paths.js'
import { callerCwd } from './shared.js'
import { readTranscript } from './transcript.js'

/**
 * 导出文件名：默认就是「标题.jsonl.zstd」；重名才补 id8 / 时间戳。
 * 目录层级由会话树路径决定，所以文件名本身不再默认带时间。
 * @param {string} dir 目录
 * @param {string} title 标题
 * @param {string} id 会话 id
 */
async function uniqueExportName(dir, title, id) {
  const base = sanitizeTitle(title) || shortId(id)
  for (const name of [`${base}.jsonl.zstd`, `${base}-${shortId(id)}.jsonl.zstd`]) {
    try {
      await stat(join(dir, name))
    } catch {
      return name
    }
  }
  return `${base}-${formatStamp(Date.now()) || Date.now().toString(36)}.jsonl.zstd`
}

/**
 * @returns {object[]} 备份能力
 */
export function backupCapabilities() {
  return [
    {
      id: 'backup.export',
      toolName: 'export',
      description:
        '常规备份：按会话树路径导出原始日志到**该会话自己工作区**的 SessionsExport/backup/<文件夹...>/<标题>.jsonl.zstd；文件不存在时从内存重编码。默认导出当前工作区全部会话，可用 ids 指定。跨机器同步请用会话树右键「同步」。',
      parameters: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: '只导出这些会话（完整 id 或唯一前缀）' },
          all: { type: 'boolean', description: 'true 时导出全部工作区的会话（默认只导当前工作区）' },
          include_archived: { type: 'boolean', description: '是否包含已归档会话，默认 true' },
          archive: { type: 'boolean', description: '导出成功后是否把这些会话归档，默认 false（便携导出）' },
        },
        additionalProperties: false,
      },
      meta: { destructive: false, needsConfirm: false },
      run: async (ctx, args, exec) => {
        const cwd = callerCwd(ctx, exec)
        const index = await buildIndex(ctx, {
          cwd,
          all: args.all === true,
          includeArchived: args.include_archived !== false,
          withStats: false,
          excludeBlank: true,
          limit: 2000,
        })
        const wanted = Array.isArray(args.ids) && args.ids.length > 0 ? new Set(args.ids.map((value) => String(value))) : null
        const targets = wanted
          ? index.sessions.filter((row) => wanted.has(row.id) || [...wanted].some((prefix) => row.id.startsWith(prefix)))
          : index.sessions
        if (targets.length === 0) throw new Error('没有匹配的会话可导出')

        const exported = []
        const failures = []
        const store = await readStore()
        const registry = args.archive === true ? optionalService(ctx, 'workspaceRegistry') : undefined
        for (const row of targets) {
          try {
            const transcript = await readTranscript(ctx, row.id)
            if (!transcript) throw new Error('找不到日志文件，也没有可取的内存事件')
            // 目录跟着会话自己的工作区走；没有 cwd 才退回调用方目录。
            const tree = row.workspaceId ? treeOf(store, row.workspaceId) : { nodes: [] }
            const folders = folderPathOfSession(tree.nodes, row.id) || []
            const safeFolders = folders.map((title) => sanitizeTitle(title) || '未命名文件夹')
            const dir = join(backupDir(row.cwd || cwd), ...safeFolders)
            await mkdir(dir, { recursive: true })
            const name = await uniqueExportName(dir, row.title, row.id)
            const target = join(dir, name)
            await writeFile(target, transcript.buffer)
            exported.push({
              id: row.id,
              title: row.title,
              file: target,
              bytes: transcript.bytes,
              source: transcript.source,
              folders: safeFolders,
              archived: false,
            })
            if (registry && typeof registry.archiveSession === 'function') {
              try {
                await registry.archiveSession(row.id)
                exported[exported.length - 1].archived = true
              } catch {
                // 归档失败不影响文件已导出。
              }
            }
          } catch (error) {
            failures.push({ id: row.id, reason: error instanceof Error ? error.message : String(error) })
          }
        }
        const dirs = [...new Set(exported.map((item) => item.file.replace(/[\\/][^\\/]+$/, '')))]
        return { dirs, exportedCount: exported.length, exported, failures }
      },
    },
  ]
}
