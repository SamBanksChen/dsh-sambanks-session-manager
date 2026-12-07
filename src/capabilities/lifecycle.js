/**
 * 生命周期能力（L2 lifecycle）：改名 / 归档。
 *
 * 只做不改变会话语义的管理动作；置顶与收藏不做——层级归属交给独立的树模块。
 */

import { blankIds, buildIndex, optionalService, requireService, resolveId } from '../domain/index.js'
import { callerCwd } from './shared.js'

/**
 * 解析 id：先按当前工作区找，找不到再全局找。
 * @param {object} ctx 插件上下文
 * @param {object} exec 工具执行上下文
 * @param {string} input 用户输入
 */
async function resolveAny(ctx, exec, input) {
  const index = await buildIndex(ctx, { cwd: callerCwd(ctx, exec), all: true, withStats: false, limit: 1000 })
  return resolveId(index.sessions.map((row) => row.id), input)
}

/**
 * @returns {object[]} 生命周期能力
 */
export function lifecycleCapabilities() {
  return [
    {
      id: 'lifecycle.rename',
      toolName: 'rename',
      description: '给会话改名（写用户标题，之后不再自动生成）。新建会话时的自动标题与改名互不影响。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '会话 id（完整 id 或唯一前缀）' },
          title: { type: 'string', description: '新标题（空字符串视为非法）' },
        },
        required: ['id', 'title'],
        additionalProperties: false,
      },
      meta: { destructive: false, needsConfirm: false },
      run: async (ctx, args, exec) => {
        const title = String(args.title ?? '').trim()
        if (title.length === 0) throw new Error('标题不能为空')
        const id = await resolveAny(ctx, exec, args.id)
        const controller = optionalService(ctx, 'sessionController')
        if (controller && typeof controller.rename === 'function') {
          const value = await controller.rename({ sessionId: id, title })
          return { id, title: value && value.title ? value.title : title, via: 'sessionController.rename' }
        }
        const sessions = optionalService(ctx, 'sessions')
        const session = sessions && typeof sessions.get === 'function' ? sessions.get(id) : undefined
        const sessionTitle = optionalService(ctx, 'sessionTitle')
        if (session && sessionTitle && typeof sessionTitle.rename === 'function') {
          const snapshot = sessionTitle.rename(session, title)
          return { id, title: snapshot && snapshot.title ? snapshot.title : title, via: 'sessionTitle.rename' }
        }
        throw new Error('改名需要 sessionController.rename 或（活会话的）sessionTitle.rename，二者都不可用')
      },
    },

    {
      id: 'lifecycle.archive',
      toolName: 'archive',
      description: '归档 / 取消归档会话（单个 id 或 ids 数组，便于批量）。归档后侧栏默认隐藏、不可打开，数据仍在。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '会话 id（完整 id 或唯一前缀）' },
          ids: { type: 'array', items: { type: 'string' }, description: '批量：多个会话 id' },
          archived: { type: 'boolean', description: 'true 归档（默认），false 取消归档' },
        },
        additionalProperties: false,
      },
      meta: { destructive: false, needsConfirm: false },
      run: async (ctx, args, exec) => {
        const wanted = Array.isArray(args.ids) && args.ids.length > 0 ? args.ids : args.id ? [args.id] : []
        if (wanted.length === 0) throw new Error('需要 id 或 ids')
        const registry = requireService(ctx, 'workspaceRegistry')
        const archived = args.archived !== false
        const method = archived ? 'archiveSession' : 'unarchiveSession'
        if (typeof registry[method] !== 'function') throw new Error(`workspaceRegistry 不支持 ${method}`)
        const failures = []
        const resolved = []
        for (const input of wanted) {
          try {
            resolved.push({ input, id: await resolveAny(ctx, exec, input) })
          } catch (error) {
            failures.push({ input, reason: error instanceof Error ? error.message : String(error) })
          }
        }
        const blanks = await blankIds(ctx, resolved.map((item) => item.id))
        const done = []
        for (const item of resolved) {
          if (blanks.has(item.id)) {
            failures.push({ input: item.input, reason: '无标题会话是还没发出首轮对话的草稿，不参与归档' })
            continue
          }
          try {
            await registry[method](item.id)
            done.push(item.id)
          } catch (error) {
            failures.push({ input: item.input, reason: error instanceof Error ? error.message : String(error) })
          }
        }
        return { archived, ids: done, failures }
      },
    },
  ]
}
