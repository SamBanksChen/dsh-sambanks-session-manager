/**
 * 悬空子会话登记（领域模型 L1）。
 *
 * DSH 的子智能体面板只读父日志里的 `subagent/catalog` 事件，事件流是 append-only：
 * 子会话被删掉后登记仍在，面板继续列出打不开的条目（点开报 `subagent/not-found`
 * 或 `subagent/catalog-diagnostic`）。DSH 没有删除登记的入口。
 *
 * 清理只有一条路：把登记事件从父日志里去掉，并**全量重编号**——DSH 读日志强制 seq
 * 稠密（`seq gap (expected N, got M)` 直接抛 `SessionFormatError`），删事件不能留空洞。
 * 本文件只做纯计算：解析登记、剔除登记、重编号；读写与备份在 L2 能力里做。
 */

/**
 * 取父日志里的子会话登记。
 * @param {object[]} events 事件数组（按 seq 升序）
 * @returns {{ childId: string, label: string, name: string, mode: string, seq: number | null, time: number | null, inherited: boolean }[]}
 */
export function catalogEntries(events) {
  const entries = []
  for (const event of events || []) {
    if (!event || event.type !== 'subagent/catalog') continue
    const data = event.data && typeof event.data === 'object' ? event.data : {}
    if (typeof data.childId !== 'string' || data.childId.length === 0) continue
    entries.push({
      childId: data.childId,
      label: typeof data.label === 'string' ? data.label : '',
      name: typeof data.name === 'string' ? data.name : '',
      mode: typeof data.mode === 'string' ? data.mode : '',
      seq: typeof event.seq === 'number' ? event.seq : null,
      time: typeof event.time === 'number' ? event.time : null,
      inherited: event.inherited === true,
    })
  }
  return entries
}

/**
 * 会话 id 的目录名变体：主会话目录带 `session-` 前缀，子会话目录是裸 uuid。
 * @param {string} id 会话 id（两种形态都行）
 * @returns {string[]} 去重后的变体
 */
export function idVariants(id) {
  const raw = String(id || '').trim()
  if (raw.length === 0) return []
  const bare = raw.replace(/^session-/, '')
  const prefixed = `session-${bare}`
  return bare === raw ? [raw, prefixed] : [raw, bare]
}

/**
 * 某个 id 是否存在于已知 id 集合里（容忍 `session-` 前缀差异）。
 * @param {Set<string>} ids 已知 id
 * @param {string} id 待查 id
 */
export function hasId(ids, id) {
  return idVariants(id).some((variant) => ids.has(variant))
}

/**
 * 剔除指定的子会话登记事件（其余事件原样保留，seq 仍是旧值）。
 * @param {object[]} events 事件数组
 * @param {Iterable<string>} childIds 要去掉的子会话 id
 * @returns {{ events: object[], removed: { seq: number | null, childId: string }[] }}
 */
export function withoutCatalog(events, childIds) {
  const wanted = new Set([...childIds].map((id) => String(id)))
  const kept = []
  const removed = []
  for (const event of events || []) {
    const childId = event && event.type === 'subagent/catalog' && event.data ? event.data.childId : null
    if (typeof childId === 'string' && wanted.has(childId)) {
      removed.push({ seq: typeof event.seq === 'number' ? event.seq : null, childId })
      continue
    }
    kept.push(event)
  }
  return { events: kept, removed }
}

/**
 * 会话日志里「引用别的 seq」的结构性字段。重编号时必须一起改，否则 DSH 判 corrupt：
 *   - `sourceEventSeqs`（顶层，`tool/result` 等：指向被引用的更早事件，成员是数字或 [start, end] 区间）
 *   - `data.messageSeqs`（`session/title`：命名依据的消息 seq）
 *   - `data.requestSeq`（`plugin:*`：请求事件自身的 seq）
 * 认不出的 seq 字段一律拒绝改写，宁可不动也不写坏。
 */
const SEQ_REF_KEYS = new Set(['sourceEventSeqs', 'messageSeqs', 'requestSeq'])

/**
 * 找日志里未识别的 seq 数字字段（字段名以 seq/seqs 结尾、值是数字，且不在白名单）。
 * @param {object[]} events 事件数组
 * @returns {string[]} 形如 `data.fooSeq` 的字段路径
 */
export function unknownSeqFields(events) {
  const found = new Set()
  const walk = (node, path) => {
    if (node == null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const value of node) walk(value, path)
      return
    }
    for (const [key, value] of Object.entries(node)) {
      const here = path ? `${path}.${key}` : key
      if (/seqs?$/i.test(key)) {
        if (typeof value === 'number' && !SEQ_REF_KEYS.has(key)) found.add(here)
        else if (Array.isArray(value) && value.some((item) => typeof item === 'number') && !SEQ_REF_KEYS.has(key)) found.add(here)
      }
      walk(value, here)
    }
  }
  for (const event of events || []) {
    if (!event || typeof event !== 'object') continue
    for (const [key, value] of Object.entries(event)) {
      if (key === 'seq') continue
      if (/seqs?$/i.test(key)) {
        if (typeof value === 'number' && !SEQ_REF_KEYS.has(key)) found.add(key)
        else if (Array.isArray(value) && value.some((item) => typeof item === 'number') && !SEQ_REF_KEYS.has(key)) found.add(key)
      }
      walk(value, key)
    }
  }
  return [...found]
}

/** 把 `sourceEventSeqs` 的成员（数字或区间）展开成旧 seq 列表。 */
function flattenSources(value) {
  const list = []
  if (!Array.isArray(value)) return list
  for (const entry of value) {
    if (Array.isArray(entry)) {
      if (entry.length !== 2 || typeof entry[0] !== 'number' || typeof entry[1] !== 'number') {
        throw new Error('sourceEventSeqs 区间必须是 [start, end] 数字对')
      }
      for (let current = entry[0]; current <= entry[1]; current += 1) list.push(current)
      continue
    }
    if (typeof entry !== 'number') throw new Error('sourceEventSeqs 成员必须是数字或 [start, end] 区间')
    list.push(entry)
  }
  return list
}

/**
 * 全量重编号：seq 改成 0..n-1，并把指向其它事件的 seq 引用一起改掉。
 *
 * DSH 的日志读取会校验：`sourceEventSeqs` 必须指向**本事件之前**、唯一、严格递增的 seq；
 * 引用重建后越界或重复都会判 `corrupt session log`。所以重排必须同步改引用，
 * 引用指向已被剔除的事件时直接拒绝（无法保持语义）。
 * @param {object[]} events 事件数组（剔除之后）
 * @returns {{ events: object[], changed: boolean }}
 */
export function renumberSeq(events) {
  const list = events || []
  for (const event of list) {
    // 压缩块（AssistantChunkRun）一条记录占多格 seq，重排会算错，直接拒绝。
    if (event && (typeof event.firstSeq === 'number' || typeof event.eventCount === 'number')) {
      throw new Error('日志含压缩块事件（firstSeq/eventCount），本版本不支持重编号')
    }
  }
  const unknown = unknownSeqFields(list)
  if (unknown.length > 0) {
    throw new Error(`日志含未识别的 seq 引用字段（${unknown.join('、')}），本版本不改写`)
  }

  /** 旧 seq → 新 seq（被剔除的事件不在表里）。 */
  const map = new Map()
  list.forEach((event, index) => {
    if (event && typeof event.seq === 'number') map.set(event.seq, index)
  })
  const remap = (value, field) => {
    const next = map.get(value)
    if (next === undefined) throw new Error(`${field} 指向已剔除的事件 seq ${value}，拒绝改写`)
    return next
  }

  let changed = false
  const next = list.map((event, index) => {
    if (!event || typeof event !== 'object') return event
    let moved = false
    const clone = { ...event }
    if (event.seq !== index) {
      clone.seq = index
      moved = true
    }
    if (Array.isArray(event.sourceEventSeqs)) {
      clone.sourceEventSeqs = flattenSources(event.sourceEventSeqs).map((value) => remap(value, 'sourceEventSeqs'))
      moved = true
    }
    if (event.data && typeof event.data === 'object') {
      const data = { ...event.data }
      let dataMoved = false
      if (Array.isArray(data.messageSeqs)) {
        data.messageSeqs = data.messageSeqs.map((value) => remap(value, 'messageSeqs'))
        dataMoved = true
      }
      if (typeof data.requestSeq === 'number') {
        data.requestSeq = remap(data.requestSeq, 'requestSeq')
        dataMoved = true
      }
      if (dataMoved) {
        clone.data = data
        moved = true
      }
    }
    if (moved) changed = true
    return moved ? clone : event
  })
  return { events: next, changed }
}

/**
 * 按 DSH 的读入契约校验 seq 引用：只指向本事件之前、唯一、严格递增。
 * 改写日志后必跑；DSH 那边报的 `corrupt session log` 就是这类问题。
 * @param {object[]} events 事件数组
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function checkSeqRefs(events) {
  const errors = []
  const list = events || []
  for (let index = 0; index < list.length; index += 1) {
    const event = list[index]
    if (!event || typeof event !== 'object') continue
    const own = typeof event.seq === 'number' ? event.seq : index
    if (Array.isArray(event.sourceEventSeqs)) {
      let sources
      try {
        sources = flattenSources(event.sourceEventSeqs)
      } catch (error) {
        errors.push(`第 ${index} 条：${error.message}`)
        sources = []
      }
      const seen = new Set()
      for (const source of sources) {
        if (source >= own) {
          errors.push(`第 ${index} 条的 sourceEventSeqs 引用了不在它之前的 seq ${source}`)
          break
        }
        if (seen.has(source)) {
          errors.push(`第 ${index} 条的 sourceEventSeqs 有重复 seq ${source}`)
          break
        }
        seen.add(source)
      }
      for (let cursor = 1; cursor < sources.length; cursor += 1) {
        if (sources[cursor] <= sources[cursor - 1]) {
          errors.push(`第 ${index} 条的 sourceEventSeqs 不是严格递增`)
          break
        }
      }
    }
    const data = event.data
    if (data && typeof data === 'object') {
      if (Array.isArray(data.messageSeqs)) {
        for (const source of data.messageSeqs) {
          if (typeof source !== 'number' || source >= own) {
            errors.push(`第 ${index} 条的 messageSeqs 引用了不在它之前的 seq ${source}`)
            break
          }
        }
      }
      if (typeof data.requestSeq === 'number' && data.requestSeq >= own) {
        errors.push(`第 ${index} 条的 requestSeq ${data.requestSeq} 不在它之前`)
      }
    }
  }
  return { ok: errors.length === 0, errors }
}

