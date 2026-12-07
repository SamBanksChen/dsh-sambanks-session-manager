/**
 * 轮次投影（领域模型 L1，纯函数）。
 *
 * 把事件流折成「一轮 = 一次用户提问 + 其后的助手输出」。
 * 分支、读取、版本树都要用同一份投影，所以只在这一处实现。
 */

/**
 * 内容块数组里的纯文本。
 * @param {unknown} content 内容块数组
 * @returns {string}
 */
export function blocksText(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
}

/**
 * 事件流 → 轮次视图。
 * @param {object[]} events 事件数组
 * @returns {{
 *   turn: number, startSeq: number | null, endSeq: number | null, endReason: string | null,
 *   startedAt: number | null, askedAt: number | null, endedAt: number | null,
 *   user: string, assistant: string[], toolCalls: string[], interrupted: boolean
 * }[]}
 */
export function extractTurns(events) {
  const turns = []
  let current = null

  const ensure = (turn, seq, time) => {
    current = {
      turn,
      startSeq: typeof seq === 'number' ? seq : null,
      endSeq: null,
      endReason: null,
      startedAt: typeof time === 'number' && Number.isFinite(time) ? time : null,
      askedAt: null,
      endedAt: null,
      user: '',
      assistant: [],
      toolCalls: [],
      interrupted: false,
    }
    turns.push(current)
    return current
  }

  for (const event of events) {
    if (!event || typeof event.type !== 'string') continue
    const seq = typeof event.seq === 'number' ? event.seq : null

    if (event.type === 'turn/start') {
      const turn = event.data && typeof event.data.turn === 'number' ? event.data.turn : turns.length + 1
      ensure(turn, seq, event.time)
      continue
    }
    if (event.type === 'turn/end') {
      if (!current) current = ensure((event.data && event.data.turn) || turns.length + 1, seq, event.time)
      current.endSeq = seq
      current.endedAt = typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : null
      const reason = event.data && event.data.reason
      current.endReason = reason && typeof reason.kind === 'string' ? reason.kind : null
      if (current.endReason === 'aborted' || current.endReason === 'interrupted') current.interrupted = true
      current = null
      continue
    }
    if (!current) continue

    if (event.type === 'user/message') {
      const text = blocksText(event.data && event.data.content)
      if (text) current.user = current.user ? `${current.user}\n${text}` : text
      if (current.askedAt === null && typeof event.time === 'number' && Number.isFinite(event.time)) {
        current.askedAt = event.time
      }
      continue
    }
    if (event.type === 'assistant/message') {
      const message = event.data && event.data.message
      const text = message ? blocksText(message.content) : ''
      if (text) current.assistant.push(text)
      if (event.data && event.data.interrupted === true) current.interrupted = true
      continue
    }
    if (event.type === 'tool/call') {
      const name = event.data && typeof event.data.name === 'string' ? event.data.name : 'unknown'
      current.toolCalls.push(name)
    }
  }
  return turns
}

/**
 * 截断文本。
 * @param {string} text 原文
 * @param {number} limit 上限；0/undefined 表示不截断
 * @returns {string}
 */
export function clip(text, limit) {
  const value = typeof text === 'string' ? text : ''
  if (!limit || value.length <= limit) return value
  return `${value.slice(0, limit)}\n…（已截断，原文 ${value.length} 字）`
}
