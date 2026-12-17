/**
 * 历史图片省略规划（L1，纯函数）。
 *
 * DSH 原生 `image/offload` 事件把指定消息里的图片块投影为文字占位：
 *   - 事件只追加到日志末尾，原始 user/message、tool/result 一个字节都不改；
 *   - 目标只认当前 surface 上的消息节点，索引是该消息内按顺序数到的图片序号；
 *   - 已经标记过的位置不能再次标记（DSH 回放会拒绝）；
 *   - 省略是永久的：以后切到有图的机器、模型或更大预算也不会恢复。
 *
 * 这里只规划「还要追加哪一条标记」，不写盘、不依赖 DSH 包。
 */

/** DSH 内置图片省略投影的事件类型。 */
export const IMAGE_OFFLOAD_TYPE = 'image/offload'

/** 消息事件的内容块。 */
function contentOf(event) {
  if (event?.type === 'user/message') return event.data?.content
  if (event?.type === 'tool/result') return event.data?.message?.content
  return undefined
}

/**
 * 按会话日志的 surfaceOp 折叠出当前模型可见的消息节点。
 * append 进入尾部；replace 移除声明范围内的已有节点，再放入替换节点。
 * 非 surface 事件与插件投影事件不改变节点成员。
 * @param {object[]} events 事件数组（seq 升序）
 * @returns {Set<number>} 当前 surface 节点 seq
 */
export function currentSurfaceNodes(events) {
  let nodes = []
  for (const event of events || []) {
    if (!event || typeof event !== 'object') continue
    const op = event.surfaceOp
    if (op === 'append') {
      nodes.push(event.seq)
    } else if (op && typeof op === 'object' && op.op === 'replace') {
      const { startSeq, endSeq } = op
      if (!Number.isSafeInteger(startSeq) || !Number.isSafeInteger(endSeq)) continue
      nodes = nodes.filter((seq) => seq < startSeq || seq > endSeq)
      nodes.push(event.seq)
    }
  }
  return new Set(nodes)
}

/**
 * 已经由原生 `image/offload` 事件标记的图片位置。
 * @param {object[]} events 事件数组
 * @returns {Map<number, Set<number>>} 消息 seq → 已省略的图片序号
 */
export function existingImageOffloads(events) {
  const marked = new Map()
  for (const event of events || []) {
    if (event?.type !== IMAGE_OFFLOAD_TYPE || !Array.isArray(event.data?.targets)) continue
    for (const target of event.data.targets) {
      if (!target || !Number.isSafeInteger(target.seq) || !Array.isArray(target.imageIndexes)) continue
      let set = marked.get(target.seq)
      if (!set) marked.set(target.seq, (set = new Set()))
      for (const index of target.imageIndexes) {
        if (Number.isSafeInteger(index) && index >= 0) set.add(index)
      }
    }
  }
  return marked
}

/**
 * 规划一条省略当前 surface 上所有未省略图片的 `image/offload` 事件。
 *
 * @param {object[]} events 会话事件（含可能已有的 image/offload）
 * @param {{ now?: number }} [options] 新事件时间戳（仅在没有待省略图片时不使用）
 * @returns {{
 *   marker: object|null,
 *   targets: {seq: number, imageIndexes: number[]}[],
 *   totalImages: number,
 *   alreadyOffloaded: number,
 *   newlyOffloaded: number,
 * }} marker 为 null 表示无需追加
 */
export function planImageOffload(events, options = {}) {
  const nodes = currentSurfaceNodes(events)
  const marked = existingImageOffloads(events)
  const targets = []
  let totalImages = 0
  let alreadyOffloaded = 0
  for (const event of events || []) {
    if (!event || !nodes.has(event.seq)) continue
    const content = contentOf(event)
    if (!Array.isArray(content)) continue
    let imageIndex = 0
    const imageIndexes = []
    for (const block of content) {
      if (block?.type !== 'image') continue
      totalImages += 1
      if (block.offloaded === true || marked.get(event.seq)?.has(imageIndex)) alreadyOffloaded += 1
      else imageIndexes.push(imageIndex)
      imageIndex += 1
    }
    if (imageIndexes.length > 0) targets.push({ seq: event.seq, imageIndexes })
  }
  const newlyOffloaded = targets.reduce((sum, target) => sum + target.imageIndexes.length, 0)
  const marker = targets.length === 0
    ? null
    : {
        type: IMAGE_OFFLOAD_TYPE,
        seq: events.length,
        time: Number.isFinite(options.now) ? options.now : Date.now(),
        data: { targets },
      }
  return { marker, targets, totalImages, alreadyOffloaded, newlyOffloaded }
}
