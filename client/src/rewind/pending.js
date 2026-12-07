/**
 * 回溯后待填入 DSH 原生输入框的草稿。
 *
 * Host 只负责建分支并返回 draftText；客户端在打开新会话前把草稿放进这个
 * 进程内队列，等新会话的 `conversation.input.dock` 挂载后调用公开的
 * `inputActions.setDraft` 填入。这样不依赖 composer 内部存储格式。
 */

const KEY = '__dshSambanksRewindDrafts'
const TTL_MS = 10 * 60 * 1000

const queue = globalThis[KEY] instanceof Map ? globalThis[KEY] : new Map()
globalThis[KEY] = queue

export function queueRewindDraft(sessionId, text) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return
  if (typeof text !== 'string' || text.length === 0) return
  queue.set(sessionId, { text, at: Date.now() })
}

export function takeRewindDraft(sessionId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0) return null
  const entry = queue.get(sessionId)
  if (!entry) return null
  queue.delete(sessionId)
  if (Date.now() - entry.at > TTL_MS) return null
  return entry
}
