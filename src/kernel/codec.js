/**
 * 会话日志编解码（地基 L0）。
 *
 * DSH 的 `session.v4.jsonl.zstd` 是**多帧 zstd 拼接**：每条帧解出来是若干行 JSON，
 * 第一行是 `session` 头，其余每行一个事件。**第一帧只能含头行**——头行和事件混进
 * 同一帧会让 DSH 直接读不出该会话。
 *
 * 本文件只做纯计算：字节 → 文本 → 头/事件，以及反向编码（帧1=头行，帧2+=事件）。
 */

import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'

/** zstd 帧魔数。 */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

/**
 * 按魔数切出所有 zstd 帧。
 * @param {Buffer} buffer 日志文件内容
 * @returns {Buffer[]} 帧列表
 */
export function splitFrames(buffer) {
  const frames = []
  let at = 0
  for (;;) {
    const start = buffer.indexOf(ZSTD_MAGIC, at)
    if (start < 0) break
    const next = buffer.indexOf(ZSTD_MAGIC, start + 4)
    const end = next < 0 ? buffer.length : next
    frames.push(buffer.subarray(start, end))
    if (next < 0) break
    at = end
  }
  return frames
}

/**
 * 解码整个日志为文本。
 * @param {Buffer} buffer 日志文件内容
 * @returns {{ text: string, frameCount: number, skipped: number }}
 */
export function decodeLog(buffer) {
  const frames = splitFrames(buffer)
  const parts = []
  let skipped = 0
  for (const frame of frames) {
    try {
      parts.push(zstdDecompressSync(frame))
    } catch {
      skipped += 1
    }
  }
  return { text: Buffer.concat(parts).toString('utf8'), frameCount: frames.length, skipped }
}

/**
 * 解析日志文本。
 * @param {string} text 解码后的文本
 * @param {{ strict?: boolean }} [options] strict=true 时坏行直接报错（默认）
 * @returns {{ header: object, events: object[], badLines: number }}
 */
export function parseLogText(text, options = {}) {
  const strict = options.strict !== false
  const lines = text.split('\n').filter((line) => line.trim().length > 0)
  if (lines.length === 0) throw new Error('会话日志为空')
  let header
  try {
    header = JSON.parse(lines[0])
  } catch (error) {
    throw new Error(`日志首行无法解析为 session 头：${error.message}`)
  }
  if (!header || header.type !== 'session') throw new Error('日志首行不是 session 头')
  const events = []
  let badLines = 0
  for (const line of lines.slice(1)) {
    try {
      events.push(JSON.parse(line))
    } catch (error) {
      badLines += 1
      if (strict) throw new Error(`日志含无法解析的事件行（${badLines} 个坏行）：${error.message}`)
    }
  }
  return { header, events, badLines }
}

/**
 * 字节 → 头 + 事件。
 * @param {Buffer} buffer 日志文件内容
 * @param {{ strict?: boolean }} [options]
 */
export function parseLog(buffer, options) {
  return parseLogText(decodeLog(buffer).text, options)
}

/**
 * 头 + 事件 → 多帧 zstd 字节（帧1=头行，帧2+=全部事件）。
 * @param {object} header session 头
 * @param {object[]} events 事件数组（按 seq 升序）
 * @returns {Buffer}
 */
export function encodeLog(header, events) {
  const headerFrame = zstdCompressSync(Buffer.from(`${JSON.stringify(header)}\n`, 'utf8'))
  if (events.length === 0) return headerFrame
  const body = events.map((event) => JSON.stringify(event)).join('\n')
  const eventsFrame = zstdCompressSync(Buffer.from(`${body}\n`, 'utf8'))
  return Buffer.concat([headerFrame, eventsFrame])
}
