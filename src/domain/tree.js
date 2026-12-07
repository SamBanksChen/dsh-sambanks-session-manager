/**
 * 会话树（领域 L1）：按工作区存一棵节点树。
 *
 * 存储：`<DSH_HOME>/storages/session-manager.json`
 *
 *   { schemaVersion, trees: { "<workspaceId>": { version, updatedAt, nodes: [...] } },
 *     colors: { "<sessionId>": "#rrggbb" },
 *     view: { sort: 'recent' | 'manual', showArchived: boolean } }
 *
 * **节点是不透明对象**：本模块只读写 `id` / `type` / `children` / `sessionId` / `title` / `color`，
 * 其余字段一律原样保留。移动节点 = 把同一个节点对象**原样**搬到新位置（不改写、不重组），
 * 以后往节点上加额外信息（备注、排序权重……）不会在移动时丢。会话不在树里，颜色单独存 `colors` 表。
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { dshHome } from '../kernel/paths.js'

/** 文件位置。 */
export function treeFile() {
  return join(dshHome(), 'storages', 'session-manager.json')
}

/** 串行化读写，避免并发写坏文件。 */
let chain = Promise.resolve()

/**
 * 串行执行一个读写任务。
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export function withTreeLock(task) {
  const next = chain.then(task, task)
  chain = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}

/** 读存储文件；不存在或损坏时给空结构。 */
export async function readStore() {
  try {
    const raw = await readFile(treeFile(), 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && parsed.trees && typeof parsed.trees === 'object') {
      return { schemaVersion: 1, ...parsed }
    }
  } catch {
    // 不存在或坏了：当作空树，不覆盖用户可见状态以外的任何东西。
  }
  return { schemaVersion: 1, trees: {} }
}

/** 原子写：先写临时文件再 rename。 */
export async function writeStore(store) {
  const file = treeFile()
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  await writeFile(temp, `${JSON.stringify({ schemaVersion: 1, ...store }, null, 2)}\n`, 'utf8')
  await rename(temp, file)
}

/** 取某个工作区的树（没有就返回空节点表）。 */
export function treeOf(store, workspaceId) {
  const entry = store.trees && store.trees[workspaceId]
  if (!entry || !Array.isArray(entry.nodes)) return { version: 1, updatedAt: 0, nodes: [] }
  return { version: entry.version || 1, updatedAt: entry.updatedAt || 0, nodes: entry.nodes }
}

/** 写入某个工作区的树。 */
export function setTreeOf(store, workspaceId, nodes) {
  if (!store.trees) store.trees = {}
  store.trees[workspaceId] = { version: 1, updatedAt: Date.now(), nodes }
  return store
}

/**
 * 在节点表里找一个节点。
 * @param {object[]} nodes 同层节点
 * @param {string} id 节点 id
 * @param {object | null} parent 父节点（根为 null）
 * @returns {{ node: object, list: object[], index: number, parent: object | null } | null}
 */
export function findNode(nodes, id, parent = null) {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]
    if (!node || typeof node !== 'object') continue
    if (node.id === id) return { node, list: nodes, index, parent }
    if (Array.isArray(node.children)) {
      const found = findNode(node.children, id, node)
      if (found) return found
    }
  }
  return null
}

/**
 * 取某个父节点的子节点表（根传 null）。
 * @param {object[]} nodes 根节点表
 * @param {string | null} parentId 父节点 id
 * @returns {{ list: object[], parent: object | null } | null}
 */
export function childrenOf(nodes, parentId) {
  if (parentId === null || parentId === undefined || parentId === '') return { list: nodes, parent: null }
  const found = findNode(nodes, parentId)
  if (!found) return null
  if (!Array.isArray(found.node.children)) return null
  return { list: found.node.children, parent: found.node }
}

/** 新建一个文件夹节点。 */
export function makeFolder(title) {
  return { id: `folder-${randomUUID()}`, type: 'folder', title: title || '新建文件夹', collapsed: false, children: [] }
}

/** 颜色只接受 `#rrggbb`（空串表示清除）；其余一律拒绝，避免把任意字符串写进界面。 */
export function normalizeColor(value) {
  if (value === undefined || value === null) return ''
  const text = String(value).trim().toLowerCase()
  if (text === '') return ''
  return /^#[0-9a-f]{6}$/.test(text) ? text : null
}

/** 会话颜色表（会话不在树里，颜色按会话 id 存在存储顶层）。 */
export function sessionColors(store) {
  return store && store.colors && typeof store.colors === 'object' && !Array.isArray(store.colors) ? store.colors : {}
}

/** 写/清一个会话颜色（返回新的颜色表，不改原对象）。 */
export function setSessionColor(store, sessionId, color) {
  const colors = { ...sessionColors(store) }
  if (color) colors[sessionId] = color
  else delete colors[sessionId]
  store.colors = colors
  return colors
}

/** 默认界面偏好：按最近更新排序，不显示已归档。 */
export const DEFAULT_VIEW = Object.freeze({ sort: 'recent', showArchived: false })

/** 读界面偏好（缺字段或值非法时回落默认）。 */
export function viewOf(store) {
  const raw = store && store.view && typeof store.view === 'object' && !Array.isArray(store.view) ? store.view : {}
  return {
    sort: raw.sort === 'manual' ? 'manual' : DEFAULT_VIEW.sort,
    showArchived: raw.showArchived === true,
  }
}

/** 写界面偏好：只接受合法值，返回合并后的新对象。 */
export function setViewSettings(store, patch) {
  const next = { ...viewOf(store) }
  if (patch && (patch.sort === 'recent' || patch.sort === 'manual')) next.sort = patch.sort
  if (patch && typeof patch.showArchived === 'boolean') next.showArchived = patch.showArchived
  store.view = next
  return next
}

/** 新建一个会话节点（只存归属，不存标题快照，标题实时从会话列表取）。 */
export function makeSessionNode(sessionId) {
  return { id: `node-${sessionId}`, type: 'session', sessionId }
}

/**
 * 把节点从原位置摘下来（返回原对象本身，保持引用与全部字段）。
 * @param {object[]} nodes 根节点表
 * @param {string} id 节点 id
 */
export function detachNode(nodes, id) {
  const found = findNode(nodes, id)
  if (!found) throw new Error(`树里找不到节点 ${id}`)
  found.list.splice(found.index, 1)
  return found.node
}

/**
 * 移动节点：原样搬到目标父节点的指定位置。
 * @param {object[]} nodes 根节点表
 * @param {string} id 节点 id
 * @param {string | null} targetParentId 目标父节点（null = 根）
 * @param {number} [index] 目标位置；省略则追加到末尾
 */
export function moveNode(nodes, id, targetParentId, index) {
  const source = findNode(nodes, id)
  if (!source) throw new Error(`树里找不到节点 ${id}`)
  if (targetParentId && source.node.children) {
    const target = findNode(nodes, targetParentId)
    if (!target) throw new Error(`树里找不到目标文件夹 ${targetParentId}`)
    if (containsNode(source.node, targetParentId)) throw new Error('不能把文件夹移动到它自己或它的子文件夹里')
  }
  const target = childrenOf(nodes, targetParentId)
  if (!target) throw new Error('目标位置不是文件夹')
  const node = detachNode(nodes, id)
  const at = Number.isInteger(index) && index >= 0 ? Math.min(index, target.list.length) : target.list.length
  target.list.splice(at, 0, node)
  return node
}

/**
 * 取会话在树里的文件夹路径（只返回文件夹标题，不含会话标题）。
 * @param {object[]} nodes 根节点表
 * @param {string} sessionId 会话 id
 * @param {string[]} [prefix] 递归用
 * @returns {string[] | null} 不在树里返回 null
 */
export function folderPathOfSession(nodes, sessionId, prefix = []) {
  for (const node of nodes || []) {
    if (!node || typeof node !== 'object') continue
    if (node.type === 'session' && node.sessionId === sessionId) return [...prefix]
    if (node.type === 'folder' && Array.isArray(node.children)) {
      const found = folderPathOfSession(node.children, sessionId, [...prefix, typeof node.title === 'string' ? node.title : ''])
      if (found) return found
    }
  }
  return null
}

/**
 * 按标题路径找到（或创建）文件夹，返回该层 children 数组。
 * 导入时用：目录层级 → 树文件夹层级。
 * @param {object[]} nodes 根节点表
 * @param {string[]} titles 文件夹标题
 * @returns {object[]} 目标层的 children
 */
export function ensureFolderPath(nodes, titles) {
  let list = nodes
  for (const raw of titles) {
    const title = typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : '未命名文件夹'
    let folder = list.find((node) => node && node.type === 'folder' && node.title === title)
    if (!folder) {
      folder = makeFolder(title)
      list.push(folder)
    }
    if (!Array.isArray(folder.children)) folder.children = []
    list = folder.children
  }
  return list
}

/**
 * 批量移动节点：按给定顺序原样搬到目标父节点的指定位置。
 * 用于设置页的「批量拖动」。
 * @param {object[]} nodes 根节点表
 * @param {string[]} ids 节点 id（按期望顺序）
 * @param {string | null} targetParentId 目标父节点（null = 根）
 * @param {number} [index] 目标位置；省略则追加
 * @returns {object[]} 被移动的节点
 */
export function moveNodes(nodes, ids, targetParentId, index) {
  const unique = [...new Set((ids || []).map((id) => String(id)).filter(Boolean))]
  if (unique.length === 0) throw new Error('没有要移动的节点')
  const target = childrenOf(nodes, targetParentId ?? null)
  if (!target) throw new Error('目标位置不是文件夹')
  if (targetParentId) {
    const parent = findNode(nodes, targetParentId)
    if (!parent) throw new Error(`树里找不到目标文件夹 ${targetParentId}`)
  }
  const found = unique.map((id) => {
    const hit = findNode(nodes, id)
    if (!hit) throw new Error(`树里找不到节点 ${id}`)
    if (targetParentId && (hit.node.id === targetParentId || containsNode(hit.node, targetParentId))) {
      throw new Error('不能把文件夹移动到它自己或它的子文件夹里')
    }
    return hit.node
  })
  const moving = found.map((node) => detachNode(nodes, node.id))
  const at = Number.isInteger(index) && index >= 0 ? Math.min(index, target.list.length) : target.list.length
  target.list.splice(at, 0, ...moving)
  return moving
}

/** 从节点表里移除某个会话的全部节点（一个会话理论上只应有一个）。 */
export function removeSessionNodes(nodes, sessionId) {
  let removed = false
  const walk = (list) => {
    for (let index = list.length - 1; index >= 0; index -= 1) {
      const node = list[index]
      if (!node || typeof node !== 'object') continue
      if (node.type === 'session' && node.sessionId === sessionId) {
        list.splice(index, 1)
        removed = true
        continue
      }
      if (Array.isArray(node.children)) walk(node.children)
    }
  }
  walk(nodes)
  return removed
}

/** 节点子树里是否包含某个 id（防止环）。 */
function containsNode(node, id) {
  if (!node || !Array.isArray(node.children)) return false
  for (const child of node.children) {
    if (!child || typeof child !== 'object') continue
    if (child.id === id) return true
    if (containsNode(child, id)) return true
  }
  return false
}

/**
 * 收集树里所有会话节点 id（用于「未分组」计算）。
 * @param {object[]} nodes 根节点表
 * @returns {Set<string>}
 */
export function sessionIdsInTree(nodes) {
  const ids = new Set()
  const walk = (list) => {
    for (const node of list) {
      if (!node || typeof node !== 'object') continue
      if (node.type === 'session' && typeof node.sessionId === 'string') ids.add(node.sessionId)
      if (Array.isArray(node.children)) walk(node.children)
    }
  }
  walk(nodes)
  return ids
}
