/**
 * 只读能力（L2 read）：列会话 / 读会话 / 看谱系 / 总览。
 *
 * 只走公开查询服务，不改任何数据；搜索能力**不做**——DSH 原生已有
 * `session_search` / `session_event_search`，重复实现没有意义。
 */

import { buildIndex, requireService, resolveId } from '../domain/index.js'
import { buildOverview } from '../domain/overview.js'
import { ancestorsOf, familyOf } from '../domain/lineage.js'
import { clip, extractTurns } from '../domain/turns.js'
import { callerCwd } from './shared.js'

/**
 * 读一个会话的轮次（读取与预览共用）。
 * @param {object} ctx 插件上下文
 * @param {object} exec 执行上下文
 * @param {string} inputId 会话 id 或前缀
 * @param {{ turn?: number, maxChars?: number }} [options]
 */
export async function readSessionTurns(ctx, exec, inputId, options = {}) {
  const query = requireService(ctx, 'sessionQuery')
  const index = await buildIndex(ctx, { cwd: callerCwd(ctx, exec), all: true, withStats: false, limit: 2000 })
  const id = resolveId(index.sessions.map((row) => row.id), inputId)
  const meta = index.sessions.find((row) => row.id === id) || null
  let snapshot
  try {
    snapshot = await query.readSession(id)
  } catch (error) {
    throw new Error(`读取会话 ${id} 失败：${error instanceof Error ? error.message : String(error)}`)
  }
  const turns = extractTurns(snapshot.events || [])
  const maxChars = typeof options.maxChars === 'number' ? options.maxChars : 4000
  const wanted = typeof options.turn === 'number' ? options.turn : null
  const picked = (wanted === null ? turns : turns.filter((turn) => turn.turn === wanted)).map((turn) => ({
    turn: turn.turn,
    startSeq: turn.startSeq,
    endSeq: turn.endSeq,
    endReason: turn.endReason,
    interrupted: turn.interrupted,
    user: clip(turn.user, maxChars),
    assistant: turn.assistant.map((text) => clip(text, maxChars)).join('\n\n'),
    toolCalls: turn.toolCalls,
  }))
  return {
    id,
    title: meta ? meta.title : '',
    createdAt: meta ? meta.createdAt : null,
    parentSession: meta ? meta.parentSession : null,
    isSeeded: meta ? meta.isSeeded : null,
    archived: meta ? meta.archived : null,
    turnCount: turns.length,
    turns: picked,
  }
}

/**
 * @returns {object[]} 只读能力
 */
export function readCapabilities() {
  return [
    {
      id: 'read.list',
      toolName: 'list',
      description:
        '列出会话（当前工作区，可按需全部）：id、标题、创建时间、体积、父会话、是否归档/live。用于盘点、挑选要读/导出/清理的会话。',
      parameters: {
        type: 'object',
        properties: {
          all: { type: 'boolean', description: 'true 时列出全部工作区（默认只列当前工作区）' },
          include_archived: { type: 'boolean', description: '是否包含已归档会话，默认 true' },
          limit: { type: 'integer', description: '最多返回多少条，默认 200' },
          with_stats: { type: 'boolean', description: '是否逐会话取体积/事件数（默认 true，会话多时可变慢）' },
        },
        additionalProperties: false,
      },
      run: async (ctx, args, exec) =>
        buildIndex(ctx, {
          cwd: callerCwd(ctx, exec),
          all: args.all === true,
          includeArchived: args.include_archived !== false,
          limit: args.limit,
          withStats: args.with_stats !== false,
        }),
    },

    {
      id: 'read.overview',
      toolName: 'overview',
      description: '按工作区给出会话总览（含每个工作区的已归档数量），供界面按「工作区 → 会话」渲染。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      run: async (ctx) => buildOverview(ctx),
    },

    {
      id: 'read.get',
      toolName: 'read',
      description: '读取一个会话的内容：按轮次给出用户提问与助手回答（含工具调用名、是否中断）。可用 turn 只取某一轮。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '会话 id（完整 id 或唯一前缀）' },
          turn: { type: 'integer', description: '只读第几轮（从 1 开始）' },
          max_chars: { type: 'integer', description: '每条消息最多多少字，默认 4000；0 表示不截断' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      run: async (ctx, args, exec) =>
        readSessionTurns(ctx, exec, args.id, { turn: args.turn, maxChars: args.max_chars }),
    },

    {
      id: 'read.lineage',
      toolName: 'lineage',
      description: '看一个会话的谱系：祖先链（含父会话缺失时的断点）与同一家族的全部会话 id。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '会话 id（完整 id 或唯一前缀）' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      run: async (ctx, args, exec) => {
        const index = await buildIndex(ctx, { cwd: callerCwd(ctx, exec), all: true, withStats: false, limit: 2000 })
        const byId = new Map(index.sessions.map((row) => [row.id, { parentSession: row.parentSession }]))
        const id = resolveId(index.sessions.map((row) => row.id), args.id)
        const ancestors = ancestorsOf(id, byId)
        const family = familyOf(id, byId)
        return {
          id,
          rootId: family.rootId,
          ancestors,
          members: family.members,
          missingAncestor: ancestors.some((node) => node.missing === true),
        }
      },
    },
  ]
}
