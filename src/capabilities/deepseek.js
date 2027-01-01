/**
 * 官网包导入（L2 backup）：读取 chat.deepseek.com 导出的 `deepseek_data-*.zip`，
 * 把选中的对话转换成 DSH 会话。
 *
 * 简化版转换（相对官方插件）：
 *   - 选中 `current_message_id` 所在分支（缺失时选最大 id）；
 *   - 每个 USER/ASSISTANT 对生成一个 turn；保留 RESPONSE 文本与 THINK 推理；
 *   - 工具搜索/打开网页等片段不重放（官方会映射成 web_search/web_fetch），只保留正文；
 *   - 标题写入 `session/title`，会话一律新建 id，不覆盖已有会话。
 */

import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'
import { optionalService, requireService } from '../domain/index.js'
import { samePath, workspacePathOf } from '../kernel/paths.js'
import { ensureFolderPath, makeSessionNode, readStore, removeSessionNodes, setTreeOf, treeOf, withTreeLock, writeStore } from '../domain/tree.js'
import { recordTransaction } from '../domain/journal.js'
import { callerCwd } from './shared.js'

const ZIP_EOCD = 0x06054b50
const ZIP_CENTRAL = 0x02014b50
const ZIP_LOCAL = 0x04034b50

/** 读 ZIP 中央目录并解出全部条目。只支持标准 ZIP（非 ZIP64）。 */
export function readZip(buffer) {
  let eocd = -1
  const start = Math.max(0, buffer.length - 65557)
  for (let at = buffer.length - 22; at >= start; at -= 1) {
    if (buffer.readUInt32LE(at) === ZIP_EOCD) {
      eocd = at
      break
    }
  }
  if (eocd < 0) throw new Error('不是可读的 ZIP：找不到中央目录结尾')
  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const files = new Map()
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== ZIP_CENTRAL) throw new Error('ZIP 中央目录损坏')
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength)
    const local = localOffset
    if (buffer.readUInt32LE(local) !== ZIP_LOCAL) throw new Error(`ZIP 条目 ${name} 的本地头损坏`)
    const localNameLength = buffer.readUInt16LE(local + 26)
    const localExtraLength = buffer.readUInt16LE(local + 28)
    const dataStart = local + 30 + localNameLength + localExtraLength
    const data = buffer.subarray(dataStart, dataStart + compressedSize)
    if (method === 0) files.set(name, Buffer.from(data))
    else if (method === 8) files.set(name, inflateRawSync(data))
    else throw new Error(`ZIP 条目 ${name} 使用了不支持的压缩方式 ${method}`)
    offset += 46 + nameLength + extraLength + commentLength
  }
  return files
}

function parseIndex(files) {
  const raw = files.get('chat_session_index.json')
  if (!raw) throw new Error('官网包里没有 chat_session_index.json')
  let list
  try {
    list = JSON.parse(raw.toString('utf8'))
  } catch {
    throw new Error('chat_session_index.json 不是合法 JSON')
  }
  if (!Array.isArray(list)) throw new Error('chat_session_index.json 不是数组')
  return list
    .filter((row) => row && typeof row.id === 'string')
    .map((row) => ({
      id: row.id,
      title: typeof row.title === 'string' ? row.title : '',
      messageCount: Number(row.message_count) || 0,
      updatedAt: Date.parse(row.updated_at) || 0,
    }))
}

function parseTime(value) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isSafeInteger(time) && time >= 0 ? time : 0
}

function selectChain(file) {
  const byId = new Map()
  let newest
  for (const message of file.messages || []) {
    if (!message || typeof message.id !== 'number') continue
    byId.set(message.id, message)
    if (!newest || message.id > newest.id) newest = message
  }
  if (!newest) throw new Error('对话没有消息')
  const current = typeof file.current_message_id === 'number' ? byId.get(file.current_message_id) : undefined
  const chain = []
  for (let message = current || newest; ;) {
    if (chain.length > byId.size) throw new Error('对话消息树有环')
    chain.push(message)
    if (message.parent_id === null || message.parent_id === undefined) return chain.reverse()
    const parent = byId.get(message.parent_id)
    if (!parent) throw new Error(`消息 ${message.parent_id} 不存在`)
    message = parent
  }
}

function textFragments(message) {
  const text = []
  const reasoning = []
  for (const fragment of message.fragments || []) {
    if (!fragment || typeof fragment !== 'object') continue
    if (fragment.type === 'REQUEST' && typeof fragment.content === 'string') text.push(fragment.content)
    if (fragment.type === 'RESPONSE' && typeof fragment.content === 'string') text.push(fragment.content)
    if (fragment.type === 'TEMPLATE_RESPONSE' && typeof fragment.content === 'string') text.push(fragment.content)
    if (fragment.type === 'THINK' && typeof fragment.content === 'string') reasoning.push(fragment.content)
    if (fragment.type === 'FILE' && Array.isArray(fragment.files)) {
      for (const file of fragment.files) if (file && typeof file.file_name === 'string') text.push(`[文件：${file.file_name}]`)
    }
  }
  return { text: text.join('\n').trim(), reasoning: reasoning.join('\n').trim() }
}

/** 把一份官网对话 JSON 转成 DSH 事件数组。 */
export function convertConversation(file) {
  const chain = selectChain(file)
  const events = []
  let seq = 0
  let time = 0
  const add = (type, data, surface = false) => {
    const event = { type, seq: seq++, time, data }
    if (surface) event.surfaceOp = 'append'
    events.push(event)
    return event.seq
  }
  let turn = 0
  for (let index = 0; index < chain.length; index += 1) {
    const user = chain[index]
    if (!user || user.role !== 'USER') continue
    const next = chain[index + 1]
    const reply = next && next.role === 'ASSISTANT' ? next : undefined
    if (reply) index += 1
    if (reply && reply.status === 'CONTENT_FILTER') continue
    turn += 1
    time = Math.max(time, parseTime(user.inserted_at))
    add('turn/start', { turn })
    add('step/start', { turn, step: 1 })
    if (turn === 1) {
      add('system/message', { turn, step: 1, message: { id: randomUUID(), role: 'system', content: [], source: { kind: 'system-prompt' } } }, true)
    }
    const asked = textFragments(user)
    add('user/message', { id: randomUUID(), role: 'user', content: [{ type: 'text', text: asked.text }], source: { kind: 'user' } }, true)
    if (!reply) {
      add('step/end', { turn, step: 1 })
      add('turn/end', { turn, reason: { kind: 'error', error: { code: 'DEEPSEEK_EXPORT_NO_REPLY', message: 'The export contains no reply to this message.' } } })
      continue
    }
    time = Math.max(time, parseTime(reply.inserted_at))
    const answer = textFragments(reply)
    const content = []
    if (answer.reasoning) content.push({ type: 'reasoning', text: answer.reasoning })
    if (answer.text) content.push({ type: 'text', text: answer.text })
    if (content.length > 0) {
      add('assistant/message', {
        turn,
        step: 1,
        message: {
          id: randomUUID(),
          role: 'assistant',
          content,
          source: { kind: 'model', provider: 'deepseek-chat-export', model: 'deepseek-chat-export' },
        },
        stream: [],
      }, true)
    }
    add('step/end', { turn, step: 1 })
    add('turn/end', {
      turn,
      reason: reply.status === 'FINISHED'
        ? { kind: 'completed' }
        : { kind: 'error', error: { code: 'DEEPSEEK_EXPORT_UNFINISHED_REPLY', message: `The original reply ended with status ${JSON.stringify(reply.status)}.` } },
    })
  }
  if (turn === 0) throw new Error('对话没有可导入的用户消息')
  const title = typeof file.title === 'string' && file.title.trim().length > 0 ? file.title.trim() : ''
  if (title) add('session/title', { title, messageSeqs: [], source: { kind: 'user' } })
  return { title, createdAt: events[0].time || Date.now(), events }
}

async function workspaceOf(ctx, path) {
  const registry = optionalService(ctx, 'workspaceRegistry')
  if (!registry) return null
  try {
    if (typeof registry.resolveByPath === 'function') {
      const found = await registry.resolveByPath(path)
      if (found) return found
    }
  } catch {
    // 退回 list。
  }
  return (registry.list?.() || []).find((workspace) => samePath(workspacePathOf(registry, workspace), path)) || null
}

async function createSession(ctx, file, targetCwd, workspace) {
  const converted = convertConversation(file)
  const persistence = requireService(ctx, 'sessionPersistence')
  const id = `session-${randomUUID()}`
  const header = {
    version: 4,
    id,
    createdAt: converted.createdAt,
    cwd: targetCwd,
    isSeeded: false,
    delegationDepth: 0,
  }
  const handle = await persistence.create(header)
  try {
    if (converted.events.length > 0) await handle.append(converted.events)
    await handle.flush()
  } finally {
    await handle.close()
  }
  if (workspace && typeof workspace.attachSession === 'function') {
    await workspace.attachSession(id).catch(() => {})
  }
  if (workspace) {
    await withTreeLock(async () => {
      const store = await readStore()
      const entry = treeOf(store, workspace.id)
      const list = ensureFolderPath(entry.nodes, [])
      removeSessionNodes(entry.nodes, id)
      list.push(makeSessionNode(id))
      setTreeOf(store, workspace.id, entry.nodes)
      await writeStore(store)
    }).catch(() => {})
  }
  try {
    ctx.emit('api-session/added', {
      sessionId: id,
      updatedAt: Date.now(),
      running: false,
      blank: false,
      agentAvailable: false,
      cwd: targetCwd,
    })
  } catch {
    // 通知失败不影响导入。
  }
  await recordTransaction({ op: 'import-deepseek', id, title: converted.title, source: file.id || '' })
  return { id, title: converted.title, events: converted.events.length }
}

/**
 * @returns {object[]} 官网包导入能力
 */
export function deepseekCapabilities() {
  return [
    {
      id: 'backup.deepseek-scan',
      toolName: 'scan-deepseek',
      description: '扫描指定的官网导出 zip（deepseek_data-*.zip），列出可导入的对话（id/标题/消息数/更新时间）。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '官网导出 ZIP 的文件路径（必填）' },
          workspace: { type: 'string', description: '工作区目录，默认当前工作区' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      meta: { destructive: false, needsConfirm: false },
      run: async (ctx, args, exec) => {
        const archive = typeof args.path === 'string' ? args.path.trim() : ''
        if (!archive) throw new Error('path 不能为空：请先选择官网导出的 zip 文件')
        const files = readZip(await readFile(archive))
        return { archive, conversations: parseIndex(files) }
      },
    },
    {
      id: 'backup.deepseek-import',
      toolName: 'import-deepseek',
      description: '从指定的官网导出 zip 导入对话；ids 省略时导入全部，ids 指定时只导入选中的对话。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '官网导出 ZIP 的文件路径（必填）' },
          workspace: { type: 'string', description: '导入到哪个工作区目录，默认当前工作区' },
          ids: { type: 'array', items: { type: 'string' }, description: '只导入这些对话 id；省略导入全部' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      meta: { destructive: false, needsConfirm: false },
      run: async (ctx, args, exec) => {
        const cwd = callerCwd(ctx, exec)
        const targetCwd = typeof args.workspace === 'string' && args.workspace.length > 0 ? args.workspace : cwd
        const archive = typeof args.path === 'string' ? args.path.trim() : ''
        if (!archive) throw new Error('path 不能为空：请先选择官网导出的 zip 文件')
        const files = readZip(await readFile(archive))
        const index = parseIndex(files)
        const wanted = Array.isArray(args.ids) && args.ids.length > 0 ? new Set(args.ids.map(String)) : null
        const selected = wanted ? index.filter((row) => wanted.has(row.id)) : index
        if (selected.length === 0) throw new Error('没有选中的对话')
        const workspace = await workspaceOf(ctx, targetCwd)
        const imported = []
        const failures = []
        for (const row of selected) {
          try {
            const raw = files.get(`chat_sessions/${row.id}.json`)
            if (!raw) throw new Error('压缩包里没有这个对话的 JSON')
            const file = JSON.parse(raw.toString('utf8'))
            imported.push(await createSession(ctx, file, targetCwd, workspace))
          } catch (error) {
            failures.push({ id: row.id, title: row.title, reason: error instanceof Error ? error.message : String(error) })
          }
        }
        return { archive, importedCount: imported.length, imported, failures }
      },
    },
  ]
}
