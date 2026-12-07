/**
 * 会话树能力（L2）：读树 / 改树。
 *
 * 改树只做结构性动作（新建文件夹、改名、删除、移动、挂入/移出会话），
 * **移动一律原样搬运节点对象**，不重写字段——为以后往节点上加额外信息留路。
 */

import {
  childrenOf,
  detachNode,
  findNode,
  makeFolder,
  makeSessionNode,
  moveNode,
  moveNodes,
  normalizeColor,
  readStore,
  sessionColors,
  sessionIdsInTree,
  setSessionColor,
  setTreeOf,
  setViewSettings,
  treeOf,
  viewOf,
  withTreeLock,
  writeStore,
} from '../domain/tree.js'

/**
 * @returns {object[]} 树能力
 */
export function treeCapabilities() {
  return [
    {
      id: 'tree.get',
      toolName: 'tree',
      description: '读某个工作区的会话树（节点表 + 已在树内的会话 id）。',
      parameters: {
        type: 'object',
        properties: {
          workspaceId: { type: 'string', description: '工作区 id' },
        },
        required: ['workspaceId'],
        additionalProperties: false,
      },
      run: async (_ctx, args) => {
        const workspaceId = String(args.workspaceId || '')
        if (!workspaceId) throw new Error('workspaceId 不能为空')
        const store = await readStore()
        const tree = treeOf(store, workspaceId)
        return {
          workspaceId,
          tree,
          sessionIds: [...sessionIdsInTree(tree.nodes)],
          colors: sessionColors(store),
          view: viewOf(store),
        }
      },
    },

    {
      id: 'tree.mutate',
      toolName: 'tree-edit',
      description:
        '修改某个工作区的会话树：createFolder / rename / delete / move / moveMany / addSession / removeSession / color / view。移动时节点对象原样搬运，不改字段；index 决定插入位置（省略则追加），会话因此可以手动排序。color 可给文件夹（nodeId）或会话（sessionId）上色；view 记侧栏排序与「显示已归档」偏好。color / view 不需要 workspaceId。',
      parameters: {
        type: 'object',
        properties: {
          workspaceId: { type: 'string', description: '工作区 id（color 可省略）' },
          op: {
            type: 'string',
            enum: ['createFolder', 'rename', 'delete', 'move', 'moveMany', 'addSession', 'removeSession', 'color', 'view'],
            description: '操作类型',
          },
          nodeId: { type: 'string', description: '节点 id（rename/delete/move/color 文件夹用）' },
          nodeIds: { type: 'array', items: { type: 'string' }, description: '批量移动的节点 id（moveMany 用）' },
          parentId: { type: 'string', description: '父文件夹 id；null/省略表示根' },
          sessionId: { type: 'string', description: '会话 id（addSession/removeSession/color 会话用）' },
          title: { type: 'string', description: '标题（createFolder/rename 用）' },
          color: { type: 'string', description: '颜色 #rrggbb；空串表示清除（color 用）' },
          index: { type: 'integer', description: '目标位置（move / addSession 用，省略则追加）' },
          sort: { type: 'string', enum: ['recent', 'manual'], description: '侧栏排序方式（view 用）' },
          showArchived: { type: 'boolean', description: '侧栏是否显示已归档会话（view 用）' },
        },
        required: ['op'],
        additionalProperties: false,
      },
      meta: { destructive: false, needsConfirm: false },
      run: async (_ctx, args) => {
        const workspaceId = String(args.workspaceId || '')
        if (!workspaceId && args.op !== 'color' && args.op !== 'view') throw new Error('workspaceId 不能为空')
        return withTreeLock(async () => {
          const store = await readStore()
          const nodes = workspaceId ? treeOf(store, workspaceId).nodes : []

          switch (args.op) {
            case 'createFolder': {
              const parent = childrenOf(nodes, args.parentId ?? null)
              if (!parent) throw new Error('父节点不是文件夹')
              parent.list.push(makeFolder(args.title))
              break
            }
            case 'rename': {
              const found = findNode(nodes, String(args.nodeId || ''))
              if (!found) throw new Error('找不到要改名的节点')
              found.node.title = String(args.title ?? '').trim() || found.node.title
              break
            }
            case 'delete': {
              const found = findNode(nodes, String(args.nodeId || ''))
              if (!found) throw new Error('找不到要删除的节点')
              const removed = found.list.splice(found.index, 1)[0]
              if (Array.isArray(removed.children) && removed.children.length > 0) {
                // 删文件夹不连坐：子节点原样上移到同一位置。
                found.list.splice(found.index, 0, ...removed.children)
              }
              break
            }
            case 'move': {
              moveNode(nodes, String(args.nodeId || ''), args.parentId ?? null, args.index)
              break
            }
            case 'moveMany': {
              moveNodes(nodes, Array.isArray(args.nodeIds) ? args.nodeIds : [], args.parentId ?? null, args.index)
              break
            }
            case 'addSession': {
              const sessionId = String(args.sessionId || '')
              if (!sessionId) throw new Error('sessionId 不能为空')
              const existing = findNode(nodes, `node-${sessionId}`)
              if (existing) {
                moveNode(nodes, existing.node.id, args.parentId ?? null, args.index)
                break
              }
              const parent = childrenOf(nodes, args.parentId ?? null)
              if (!parent) throw new Error('父节点不是文件夹')
              const at =
                Number.isInteger(args.index) && args.index >= 0
                  ? Math.min(args.index, parent.list.length)
                  : parent.list.length
              parent.list.splice(at, 0, makeSessionNode(sessionId))
              break
            }
            case 'removeSession': {
              const sessionId = String(args.sessionId || '')
              const existing = findNode(nodes, `node-${sessionId}`)
              if (existing) detachNode(nodes, existing.node.id)
              break
            }
            case 'color': {
              const color = normalizeColor(args.color)
              if (color === null) throw new Error('颜色必须是 #rrggbb')
              const nodeId = String(args.nodeId || '')
              if (nodeId) {
                const found = findNode(nodes, nodeId)
                if (!found) throw new Error('找不到要上色的节点')
                if (color) found.node.color = color
                else delete found.node.color
                break
              }
              const sessionId = String(args.sessionId || '')
              if (!sessionId) throw new Error('nodeId 或 sessionId 至少要有一个')
              setSessionColor(store, sessionId, color)
              break
            }
            case 'view': {
              setViewSettings(store, { sort: args.sort, showArchived: args.showArchived })
              break
            }
            default:
              throw new Error(`未知操作 ${String(args.op)}`)
          }

          if (workspaceId) setTreeOf(store, workspaceId, nodes)
          await writeStore(store)
          return {
            workspaceId,
            tree: workspaceId ? treeOf(store, workspaceId) : null,
            sessionIds: [...sessionIdsInTree(nodes)],
            colors: sessionColors(store),
            view: viewOf(store),
          }
        })
      },
    },
  ]
}
