/**
 * 左侧栏「工作区 / 会话」树：接管 `sidebar.workspaces`。
 *
 * 工作区为根，下面是文件夹 + 会话；同级会话排在子文件夹上面。图标、Menu、
 * Tooltip、HoverCard、StateDot 全部取自界面原语包，和行为与原版保持一致。
 */
import { React, h } from '../react.js'
import { API, act, call, editTree, loadTree } from '../api.js'
import { longTime, sameFsPath, shortTime } from '../format.js'
import {
  COLOR_PALETTE,
  HoverCard,
  IconArchive,
  IconArrow,
  IconChevronsUpDown,
  IconClock,
  IconEdit,
  IconEllipsis,
  IconFolderAdd,
  IconFolderClose,
  IconFolderOpen,
  IconNewChat,
  IconProjectAdd,
  IconSliders,
  IconTrash,
  IconUnarchive,
  MenuUi,
  SessionIcon,
  StateDot,
  TooltipUi,
  isHexColor,
  portalToBody,
} from '../ui.js'
import {
  FOLDER_TARGET,
  colorBus,
  currentSessionRef,
  folderMenuBus,
  repairing,
  requestConfirm,
} from '../buses.js'

export function TreeSidebar(props) {
  const [state, setState] = React.useState({ error: null, workspaces: [], trees: {}, sessions: new Map(), colors: {} })
  const [collapsedWs, setCollapsedWs] = React.useState(() => new Set())
  const [collapsedNodes, setCollapsedNodes] = React.useState(() => new Set())
  const [dragOver, setDragOver] = React.useState(null)
  const [dragPayload, setDragPayload] = React.useState(null)
  const [wsDrop, setWsDrop] = React.useState(null)
  // 行级拖拽插入位置：落在行的上半 = 插到它前面，下半 = 插到它后面。
  const [rowDrop, setRowDrop] = React.useState(null)
  const [rejectId, setRejectId] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [visible, setVisible] = React.useState(true)
  const [dialog, setDialog] = React.useState(null)
  const [showArchived, setShowArchived] = React.useState(false)
  const [sortRecent, setSortRecent] = React.useState(true)
  const [sortMenu, setSortMenu] = React.useState(false)
  const [wsMenu, setWsMenu] = React.useState(null)
  const [picker, setPicker] = React.useState(null)
  // 原生菜单的回调在 React 之外触发，用 ref 取当前颜色，避免闭包停在首帧。
  const stateRef = React.useRef(state)
  stateRef.current = state
  const rejectTimer = React.useRef(0)
  // 排序 / 显示已归档只在首屏从存储读一次，之后以本组件状态为准（写失败会浮层报错）。
  const viewLoaded = React.useRef(false)

  // 原生菜单：会话行仍用 DSH 原生菜单（图标、快捷键由菜单系统提供）。
  const contextMenu = typeof props.useContextMenu === 'function' ? props.useContextMenu() : null
  const getTriggerProps = contextMenu && typeof contextMenu.getTriggerProps === 'function' ? contextMenu.getTriggerProps : null
  // 原生菜单触发时先关掉本插件自建的工作区/视图菜单，避免两套弹窗叠在一起。
  const nativeMenu = (target, fallback) => {
    const native = getTriggerProps ? getTriggerProps(target) : null
    const base = native || fallback || {}
    const original = base.onContextMenu
    const originalKey = base.onKeyDown
    const closeCustom = () => {
      setWsMenu(null)
      setSortMenu(false)
    }
    return {
      ...base,
      onContextMenu: (event) => {
        closeCustom()
        if (typeof original === 'function') original(event)
        else if (fallback && typeof fallback.onContextMenu === 'function') fallback.onContextMenu(event)
      },
      ...(typeof originalKey === 'function'
        ? {
            onKeyDown: (event) => {
              closeCustom()
              originalKey(event)
            },
          }
        : {}),
    }
  }

  // 会话状态（运行中转圈 / 完成后红点 / 待处理）来自原版的状态 store。
  const statuses = typeof props.useSessionStatus === 'function' ? props.useSessionStatus((snapshot) => snapshot) : null
  const currentSessionId =
    typeof props.useSessions === 'function'
      ? props.useSessions((snapshot) => {
          const rows = snapshot && snapshot.byId ? Object.values(snapshot.byId) : []
          const hit = rows.find((row) => row && row.retainedBy && (row.retainedBy.mainView ?? 0) > 0)
          return hit ? hit.id : ''
        })
      : ''

  currentSessionRef.id = currentSessionId || ''

  // DSH 的「新会话」是一个 blank 会话：只有它处于主视图时才像草稿行一样显示。
  const blankKey =
    typeof props.useSessions === 'function'
      ? props.useSessions((snapshot) => {
          const rows = snapshot && snapshot.byId ? Object.values(snapshot.byId) : []
          const hit = rows.find(
            (row) => row && row.blank === true && row.retainedBy && (row.retainedBy.mainView ?? 0) > 0,
          )
          return hit ? `${hit.id}\u0000${hit.cwd || ''}` : ''
        })
      : ''
  const [blankSessionId, blankCwd] = blankKey ? blankKey.split('\u0000') : ['', '']

  const refresh = React.useCallback(async () => {
    try {
      const overview = await call(API.overview)
      if (overview.view && !viewLoaded.current) {
        viewLoaded.current = true
        setSortRecent(overview.view.sort !== 'manual')
        setShowArchived(overview.view.showArchived === true)
      }
      const workspaces = overview.workspaces || []
      const trees = {}
      await Promise.all(
        workspaces.map(async (workspace) => {
          try {
            trees[workspace.id] = (await loadTree(workspace.id)).tree
          } catch {
            trees[workspace.id] = { nodes: [] }
          }
        }),
      )
      const sessions = new Map()
      for (const workspace of workspaces) for (const item of workspace.sessions) sessions.set(item.id, { ...item, workspaceId: workspace.id })
      for (const item of overview.ungrouped || []) sessions.set(item.id, { ...item, workspaceId: null })
      /*
       * 自愈：以前跨工作区拖拽会在目标树里留下「指向别的会话」的节点。
       * 读到这种节点就隐藏，并顺手把它从存储里移除（只针对 session.workspaceId 明确且不同的）。
       */
      const repairs = []
      for (const workspace of workspaces) {
        const tree = trees[workspace.id]
        if (!tree || !Array.isArray(tree.nodes)) continue
        const prune = (nodes) => {
          const out = []
          for (const node of nodes) {
            if (!node || typeof node !== 'object') continue
            if (node.type === 'session' && node.sessionId) {
              const meta = sessions.get(node.sessionId)
              // 不属于这个工作区（含未分组 null）的会话节点一律清掉；字段缺失时不贸然删。
              if (meta && meta.workspaceId !== undefined && meta.workspaceId !== workspace.id) {
                const key = `${workspace.id}:${node.sessionId}`
                if (!repairing.has(key)) {
                  repairing.add(key)
                  repairs.push({ workspaceId: workspace.id, sessionId: node.sessionId })
                }
                continue
              }
              out.push(node)
              continue
            }
            if (node.type === 'folder') {
              out.push({ ...node, children: prune(Array.isArray(node.children) ? node.children : []) })
              continue
            }
            out.push(node)
          }
          return out
        }
        tree.nodes = prune(tree.nodes)
      }
      if (repairs.length > 0) {
        void Promise.all(
          repairs.map((repair) =>
            editTree({ workspaceId: repair.workspaceId, op: 'removeSession', sessionId: repair.sessionId })
              .catch(() => undefined)
              .finally(() => repairing.delete(`${repair.workspaceId}:${repair.sessionId}`)),
          ),
        )
      }
      setState({ error: null, workspaces, trees, sessions, colors: overview.colors || {} })
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }))
    }
  }, [])

  /*
   * 归档/取消归档走的是 DSH 原生菜单，我们拿不到它的回调；
   * 直接订阅工作区 store 的归档集合与标题快照，一变化就静默刷新。
   */
  const archivedKey =
    typeof props.useWorkspaces === 'function'
      ? props.useWorkspaces((snapshot) => (Array.isArray(snapshot.archivedSessionIds) ? snapshot.archivedSessionIds.join(',') : ''))
      : ''
  const titlesKey =
    typeof props.useSessions === 'function'
      ? props.useSessions((snapshot) => {
          if (!snapshot || !Array.isArray(snapshot.ids)) return ''
          return snapshot.ids.map((id) => `${id}:${snapshot.byId && snapshot.byId[id] ? snapshot.byId[id].title || '' : ''}`).join('\n')
        })
      : ''

  React.useEffect(() => {
    const timer = setTimeout(() => refresh(), 120)
    return () => clearTimeout(timer)
  }, [archivedKey, refresh])

  React.useEffect(() => {
    const timer = setTimeout(() => refresh(), 400)
    return () => clearTimeout(timer)
  }, [titlesKey, refresh])

  // 兜底：原生重命名等不带 store 变化的入口，慢速静默刷新。
  React.useEffect(() => {
    const timer = setInterval(() => refresh(), 8000)
    return () => clearInterval(timer)
  }, [refresh])

  React.useEffect(() => {
    refresh()
  }, [refresh])

  // 菜单动作里删除成功后广播一次，让树立刻重读（不依赖轮询）。
  React.useEffect(() => {
    const handler = () => refresh()
    window.addEventListener('session-manager:refresh', handler)
    return () => window.removeEventListener('session-manager:refresh', handler)
  }, [refresh])

  React.useEffect(
    () =>
      colorBus.subscribe((target) => {
        const known = target.kind === 'folder' ? target.color : stateRef.current.colors[target.sessionId]
        setPicker({ ...target, draft: known || '' })
      }),
    [],
  )

  // 错误不再占一行挤压列表：做成浮层，几秒后自己消失。
  React.useEffect(() => {
    if (!state.error) return undefined
    const timer = setTimeout(() => setState((current) => ({ ...current, error: null })), 4000)
    return () => clearTimeout(timer)
  }, [state.error])

  React.useEffect(() => () => clearTimeout(rejectTimer.current), [])

  const applyTree = (workspaceId, data) => {
    setState((current) => ({
      ...current,
      trees: { ...current.trees, [workspaceId]: data.tree || { nodes: [] } },
      colors: data.colors || current.colors,
    }))
  }

  const run = async (workspaceId, body) => {
    setBusy(true)
    try {
      const data = await editTree({ workspaceId, ...body })
      if (data.tree) applyTree(workspaceId, data)
      else if (data.colors) setState((current) => ({ ...current, colors: data.colors }))
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }))
    } finally {
      setBusy(false)
    }
  }

  const startDrag = (event, payload) => {
    setDragPayload(payload)
    try {
      event.dataTransfer.setData('text/plain', JSON.stringify(payload))
      event.dataTransfer.effectAllowed = 'move'
    } catch {
      // 拖拽数据放不进去时忽略。
    }
  }

  const endDrag = () => {
    setDragPayload(null)
    setWsDrop(null)
    setRowDrop(null)
    setDragOver(null)
  }

  // Electron 不实现 window.prompt，输入一律走自建弹窗。
  const askText = (title, value, onOk) => {
    setWsMenu(null)
    setSortMenu(false)
    setDialog({ title, value: value || '', onOk })
  }

  const askConfirm = (request) => requestConfirm(request)

  const menuAction = async (action, ids, extra) => {
    setBusy(true)
    try {
      await act(action, ids, extra)
      await refresh()
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }))
    } finally {
      setBusy(false)
    }
  }

  const toggleArchive = (sessionId, archived) => {
    if (busy) return
    void menuAction(archived ? 'unarchive' : 'archive', [sessionId])
  }

  const renameSession = (sessionId, title) => {
    askText('重命名会话', title, (next) => {
      if (!next || next === title) return
      void menuAction('rename', [sessionId], { title: next })
    })
  }

  const openPoint = (event) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: rect.left, y: rect.bottom + 2 }
  }

  const openSessionMenu = (event, sessionId, title) => {
    event.preventDefault()
    event.stopPropagation()
    setWsMenu(null)
    setSortMenu(false)
    if (typeof props.openSessionMenu === 'function') props.openSessionMenu(sessionId, title, openPoint(event))
  }

  const openWorkspaceMenu = (event, workspace) => {
    event.preventDefault()
    event.stopPropagation()
    // 原生会话/文件夹菜单可能还开着；先关掉它，再开自建工作区菜单。
    if (typeof props.closeContextMenus === 'function') props.closeContextMenus()
    setSortMenu(false)
    const rect = event.currentTarget && typeof event.currentTarget.getBoundingClientRect === 'function'
      ? event.currentTarget.getBoundingClientRect()
      : null
    setWsMenu({
      workspace,
      x: event.clientX || (rect ? rect.left : 12),
      y: event.clientY || (rect ? rect.bottom + 2 : 80),
    })
  }

  const openFolderMenu = (event, node, workspaceId) => {
    event.preventDefault()
    event.stopPropagation()
    setWsMenu(null)
    setSortMenu(false)
    if (typeof props.openFolderMenu === 'function') {
      props.openFolderMenu(
        { workspaceId, nodeId: node.id, title: node.title || '文件夹', color: node.color || '' },
        openPoint(event),
      )
    }
  }

  // 文件夹菜单（原生右键与悬停省略号共用）的动作回到这里执行。
  React.useEffect(() => {
    folderMenuBus.run = (action, value) => {
      if (!value) return
      if (action === 'newFolder') {
        askText('新建文件夹', '新建文件夹', (title) => run(value.workspaceId, { op: 'createFolder', parentId: value.nodeId, title }))
      } else if (action === 'newWorkspaceFolder') {
        askText('新建文件夹', '新建文件夹', (title) => run(value.workspaceId, { op: 'createFolder', parentId: null, title }))
      } else if (action === 'rename') {
        askText('重命名文件夹', value.title || '', (title) => {
          if (title && title !== value.title) run(value.workspaceId, { op: 'rename', nodeId: value.nodeId, title })
        })
      } else if (action === 'delete') {
        askConfirm({
          title: '删除文件夹',
          message: `删除「${value.title || '文件夹'}」？里面的内容会移到上一层，不会被删除。`,
          confirmLabel: '删除',
          danger: true,
          onOk: () => run(value.workspaceId, { op: 'delete', nodeId: value.nodeId }),
        })
      } else if (action === 'color') {
        colorBus.send({ kind: 'folder', workspaceId: value.workspaceId, nodeId: value.nodeId, title: value.title, color: value.color })
      }
    }
  })

  const parseDrop = (event) => {
    try {
      return JSON.parse(event.dataTransfer.getData('text/plain'))
    } catch {
      return null
    }
  }

  const findNodeIn = (nodes, id) => {
    for (const node of nodes || []) {
      if (!node || typeof node !== 'object') continue
      if (node.id === id) return node
      if (Array.isArray(node.children)) {
        const hit = findNodeIn(node.children, id)
        if (hit) return hit
      }
    }
    return null
  }

  const subtreeContains = (node, id) => {
    if (!node || !Array.isArray(node.children)) return false
    for (const child of node.children) {
      if (!child || typeof child !== 'object') continue
      if (child.id === id || (child.type === 'session' && child.sessionId === id) || subtreeContains(child, id)) return true
    }
    return false
  }

  const flashReject = (nodeId) => {
    clearTimeout(rejectTimer.current)
    setRejectId(nodeId)
    rejectTimer.current = setTimeout(() => setRejectId(null), 700)
  }

  const onDropInto = (event, workspaceId, parentId) => {
    event.preventDefault()
    event.stopPropagation()
    setDragOver(null)
    const payload = parseDrop(event)
    if (!payload) return
    // 跨工作区拖会话/文件夹一律拒绝（会话本身属于原工作区，树里搬过去只会造出假归属）。
    if (
      (payload.kind === 'session' || payload.kind === 'folder') &&
      payload.fromWorkspaceId &&
      payload.fromWorkspaceId !== workspaceId
    ) {
      flashReject(payload.sessionId || payload.nodeId)
      return
    }
    if (payload.nodeId) {
      const nodes = stateRef.current.trees[workspaceId] ? stateRef.current.trees[workspaceId].nodes : []
      const dragged = findNodeIn(nodes, payload.nodeId)
      // 不能把文件夹拖进自己或自己的子文件夹：拖动的行闪红，不报错、不挤列表。
      if (parentId && dragged && (parentId === payload.nodeId || subtreeContains(dragged, parentId))) {
        flashReject(payload.nodeId)
        return
      }
      run(workspaceId, { op: 'move', nodeId: payload.nodeId, parentId })
    } else if (payload.sessionId) {
      run(workspaceId, { op: 'addSession', sessionId: payload.sessionId, parentId })
    }
  }

  /** 某个父层（null = 根）的同级节点表；目标不是文件夹时返回 null。 */
  const siblingsOf = (workspaceId, parentId) => {
    const nodes = (stateRef.current.trees[workspaceId] || { nodes: [] }).nodes
    if (!parentId) return nodes
    const parent = findNodeIn(nodes, parentId)
    return parent && Array.isArray(parent.children) ? parent.children : null
  }

  /** 同级节点的显示顺序：会话在前、文件夹在后（稳定排序，不改存储顺序）。 */
  const orderSiblings = (list) =>
    [...(list || [])].sort(
      (left, right) => (left && left.type === 'folder' ? 1 : 0) - (right && right.type === 'folder' ? 1 : 0),
    )

  /**
   * 把「插到某行前面/后面」换算成存储下标。
   * 下标按「摘掉被拖节点之后」的列表算：moveNode 先摘后排，接收的就是这个列表的下标。
   * 目标行不在树里（松散会话、尚未挂进树）时落到树节点块的开头。
   */
  const dropBesideIndex = (workspaceId, parentId, targetId, edge, draggedId) => {
    const list = siblingsOf(workspaceId, parentId)
    if (!list) return undefined
    const rest = list.filter((node) => !node || node.id !== draggedId)
    // 松散会话（还没挂进树）没有节点可比，落在树节点块的开头，紧跟松散行之后。
    if (!targetId) return 0
    const ordered = orderSiblings(list)
    const at = ordered.findIndex((node) => node && node.id === targetId)
    if (at < 0) return 0
    const anchor = edge === 'after' ? ordered.slice(at + 1).find((node) => node && node.id !== draggedId) : ordered[at]
    if (!anchor || anchor.id === draggedId) return rest.length
    const index = rest.findIndex((node) => node && node.id === anchor.id)
    return index < 0 ? rest.length : index
  }

  const edgeOf = (event) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
  }

  /** 行内分区：上 25% 插到前面、下 25% 插到后面、中间 50% 表示「放进这一行」（文件夹才用）。 */
  const dropZone = (event) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const offset = (event.clientY - rect.top) / (rect.height || 1)
    if (offset < 0.25) return 'before'
    if (offset > 0.75) return 'after'
    return 'into'
  }

  const rowDropKey = (workspaceId, key) => `${workspaceId}:${key}`

  /** 落在某一行上：插到这一行前面或后面，用来手动排序。 */
  const onDropBeside = (event, workspaceId, parentId, targetId, edge) => {
    event.preventDefault()
    event.stopPropagation()
    setRowDrop(null)
    setDragOver(null)
    const payload = parseDrop(event) || dragPayload
    if (!payload || payload.kind === 'workspace') return
    if (payload.fromWorkspaceId && payload.fromWorkspaceId !== workspaceId) {
      flashReject(payload.sessionId || payload.nodeId)
      return
    }
    const draggedId = payload.nodeId || (payload.sessionId ? `node-${payload.sessionId}` : '')
    if (!draggedId || draggedId === targetId) return
    const index = dropBesideIndex(workspaceId, parentId, targetId, edge, draggedId)
    if (index === undefined) return
    if (payload.nodeId) run(workspaceId, { op: 'move', nodeId: payload.nodeId, parentId, index })
    else if (payload.sessionId) run(workspaceId, { op: 'addSession', sessionId: payload.sessionId, parentId, index })
  }

  /** 工作区拖拽排序：落在目标行上半 = 插到它前面，下半 = 插到它后面。 */
  const reorderWorkspace = async (draggedId, targetId, edge) => {
    if (!draggedId || !targetId || draggedId === targetId) return
    const list = stateRef.current.workspaces.filter((workspace) => workspace.id !== draggedId)
    const at = list.findIndex((workspace) => workspace.id === targetId)
    if (at < 0) return
    const beforeId = edge === 'after' ? (list[at + 1] ? list[at + 1].id : undefined) : list[at].id
    setBusy(true)
    try {
      await props.moveWorkspace(draggedId, beforeId)
      await refresh()
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }))
    } finally {
      setBusy(false)
    }
  }

  const sessionMeta = (sessionId) => state.sessions.get(sessionId)
  /** 子智能体会话只从主会话的子智能体面板进入，不当普通会话行显示。 */
  const isSubagentSession = (sessionId) => {
    const meta = sessionMeta(sessionId)
    return Boolean(meta && meta.origin === 'subagent')
  }
  const sessionTitle = (sessionId) => {
    const meta = sessionMeta(sessionId)
    return meta && meta.title ? meta.title : sessionId
  }

  const statusOf = (sessionId) => {
    const entry = statuses && typeof statuses.get === 'function' ? statuses.get(sessionId) : undefined
    if (!entry) return null
    if (entry.pendingInteraction) return { state: 'warning', label: '待处理' }
    if (entry.running === true) return { state: 'ongoing', label: '运行中' }
    // 0.3 的 session-status 快照（`dsh-client-ui-session-status`）：
    // completionUnread = manualUnread 或（非当前会话且 completedTurn > readTurn），
    // completionFailed = 这批未读的完成里有过失败。原生侧栏对后者用 error 态。
    if (entry.completionUnread === true) {
      return entry.completionFailed === true ? { state: 'error', label: '运行出错' } : { state: 'done', label: '未读' }
    }
    return null
  }

  const statusDot = (status, size) =>
    StateDot && status ? h(StateDot, { state: status.state, size: size || (status.state === 'ongoing' ? 14 : 10) }) : null

  /** 行背景板：轻量版——低透明度底色 + 左侧色条；归档行不涂。 */
  const rowPaint = (color, archived) => {
    if (archived || !isHexColor(color)) return null
    return { className: ' smt-colored', style: { '--smt-row-bg': color } }
  }

  const hoverCard = (anchor, content, copyText) => {
    if (!HoverCard) return anchor
    return h(HoverCard, {
      anchor,
      content,
      openDelayMs: 700,
      copyText,
      copyLabel: '复制路径',
      copiedLabel: '已复制',
    })
  }

  const renderSessionRow = (sessionId, workspaceId, depth, parentId) => {
    const meta = sessionMeta(sessionId)
    if (!meta) return null
    // 子智能体会话不是独立会话：即使旧数据把它写进了树，也不渲染成普通行。
    if (meta.origin === 'subagent') return null
    // 会话只在自己所属的工作区里显示；历史遗留的跨区节点不渲染（refresh 里会顺手清掉）。
    if (workspaceId && meta.workspaceId !== undefined && meta.workspaceId !== workspaceId) return null
    if (meta.archived && !showArchived) return null
    const title = meta.title || sessionId
    const archived = meta.archived === true
    const status = statusOf(sessionId)
    const paint = rowPaint(state.colors[sessionId], archived)
    const dropKey = rowDropKey(workspaceId, sessionId)
    const row = h(
      'div',
      {
        key: `session:${sessionId}`,
        className: `smt-row${paint ? paint.className : ''}${sessionId === currentSessionId ? ' is-current' : ''}${rejectId === sessionId ? ' smt-reject' : ''}${rowDrop && rowDrop.key === dropKey ? ` smt-drop-${rowDrop.edge}` : ''}`,
        style: { paddingLeft: `${20 + depth * 14}px`, ...(paint ? paint.style : {}) },
        draggable: true,
        'data-archived': archived ? 'true' : 'false',
        'data-dragover': dragOver === `${workspaceId}:${sessionId}` ? 'true' : 'false',
        onDragStart: (event) => startDrag(event, { kind: 'session', sessionId, fromWorkspaceId: workspaceId }),
        onDragEnd: endDrag,
        onDragOver: (event) => {
          if (!dragPayload || dragPayload.kind === 'workspace') return
          event.preventDefault()
          event.stopPropagation()
          const edge = edgeOf(event)
          if (!rowDrop || rowDrop.key !== dropKey || rowDrop.edge !== edge) setRowDrop({ key: dropKey, edge })
        },
        onDragLeave: () => setRowDrop((current) => (current && current.key === dropKey ? null : current)),
        onDrop: (event) => {
          const edge = edgeOf(event)
          onDropBeside(event, workspaceId, parentId ?? null, `node-${sessionId}`, edge)
        },
        ...nativeMenu(
          { kind: 'session', value: { sessionId, displayTitle: title } },
          { onContextMenu: (event) => openSessionMenu(event, sessionId, title) },
        ),
        onClick: () => {
          if (archived) {
            if (typeof props.notifyToast === 'function') props.notifyToast('已归档的会话不能打开，请先在右键菜单里取消归档。')
            return
          }
          props.openSession(sessionId)
        },
      },
      h('span', { className: 'smt-slot smt-session' }, status ? statusDot(status, status.state === 'ongoing' ? 14 : 12) : h(SessionIcon, { size: 16 })),
      h(
        'span',
        {
          className: 'smt-label',
          onDoubleClick: (event) => {
            event.stopPropagation()
            renameSession(sessionId, title)
          },
        },
        title,
      ),
      h('span', { className: 'smt-time' }, shortTime(meta.createdAt)),
      h(
        'span',
        { className: 'smt-acts' },
        h(
          'button',
          {
            className: 'smt-icon-btn',
            type: 'button',
            title: archived ? '取消归档' : '归档',
            onClick: (event) => {
              event.stopPropagation()
              toggleArchive(sessionId, archived)
            },
          },
          h(archived ? IconUnarchive : IconArchive, { size: 14 }),
        ),
        h(
          'button',
          {
            className: 'smt-icon-btn',
            type: 'button',
            title: '更多',
            onClick: (event) => openSessionMenu(event, sessionId, title),
          },
          h(IconEllipsis, { size: 14 }),
        ),
      ),
    )
    const card = h(
      'div',
      { className: 'smt-hover' },
      h('div', { className: 'smt-hover-title' }, title),
      meta.cwd ? h('div', { className: 'smt-hover-meta' }, meta.cwd) : null,
      meta.createdAt ? h('div', { className: 'smt-hover-meta' }, longTime(meta.createdAt)) : null,
      h('div', { className: 'smt-hover-status' }, statusDot(status || { state: 'idle', label: '空闲' }, 10), (status && status.label) || '空闲'),
      archived
        ? h('div', { className: 'smt-hover-status' }, h(IconArchive, { size: 14 }), '已归档')
        : null,
    )
    return hoverCard(row, card, meta.cwd)
  }

  const renderFolderRow = (workspaceId, node, depth, parentId) => {
    const collapsed = collapsedNodes.has(node.id)
    const children = Array.isArray(node.children) ? node.children : []
    // 同级会话一律排在子文件夹上面，嵌套再深也不会看混归属。
    const orderedChildren = [...children].sort((left, right) => (left.type === 'folder' ? 1 : 0) - (right.type === 'folder' ? 1 : 0))
    const frameColor = isHexColor(node.color) ? node.color : ''
    const paint = rowPaint(node.color, false)
    const active = currentSessionId ? subtreeContains(node, currentSessionId) : false
    const dropKey = rowDropKey(workspaceId, node.id)
    return h(
      'div',
      { key: `${workspaceId}:${node.id}`, className: 'smt-node' },
      h(
        'div',
        {
          className: `smt-row smt-folder-row${paint ? paint.className : ''}${active ? ' is-active' : ''}${rejectId === node.id ? ' smt-reject' : ''}${rowDrop && rowDrop.key === dropKey ? ` smt-drop-${rowDrop.edge}` : ''}`,
          style: { paddingLeft: `${20 + depth * 14}px`, ...(paint ? paint.style : {}) },
          draggable: true,
          role: 'treeitem',
          'aria-expanded': collapsed ? 'false' : 'true',
          'data-dragover': dragOver === `${workspaceId}:${node.id}` ? 'true' : 'false',
          onDragStart: (event) => startDrag(event, { kind: 'folder', nodeId: node.id, fromWorkspaceId: workspaceId }),
          onDragEnd: endDrag,
          onDragOver: (event) => {
            if (dragPayload && dragPayload.kind === 'workspace') return
            event.preventDefault()
            event.stopPropagation()
            const zone = dropZone(event)
            if (zone !== 'into') {
              setDragOver((current) => (current === `${workspaceId}:${node.id}` ? null : current))
              if (!rowDrop || rowDrop.key !== dropKey || rowDrop.edge !== zone) setRowDrop({ key: dropKey, edge: zone })
              return
            }
            setRowDrop((current) => (current && current.key === dropKey ? null : current))
            if (dragOver !== `${workspaceId}:${node.id}`) setDragOver(`${workspaceId}:${node.id}`)
          },
          onDragLeave: () => {
            setDragOver((current) => (current === `${workspaceId}:${node.id}` ? null : current))
            setRowDrop((current) => (current && current.key === dropKey ? null : current))
          },
          onDrop: (event) => {
            if (dragPayload && dragPayload.kind === 'workspace') return
            const zone = dropZone(event)
            if (zone !== 'into') {
              onDropBeside(event, workspaceId, parentId ?? null, node.id, zone)
              return
            }
            setRowDrop(null)
            onDropInto(event, workspaceId, node.id)
          },
          ...nativeMenu(
            { kind: FOLDER_TARGET, value: { workspaceId, nodeId: node.id, title: node.title || '文件夹', color: node.color || '' } },
            { onContextMenu: (event) => openFolderMenu(event, node, workspaceId) },
          ),
          onClick: () =>
            setCollapsedNodes((current) => {
              const next = new Set(current)
              if (next.has(node.id)) next.delete(node.id)
              else next.add(node.id)
              return next
            }),
        },
        h('span', { className: 'smt-slot smt-folder' }, h(collapsed ? IconFolderClose : IconFolderOpen, { size: 16 })),
        h('span', { className: 'smt-slot smt-chevron' }, h(IconArrow, { size: 12, className: `smt-arrow${collapsed ? '' : ' is-open'}` })),
        h('span', { className: 'smt-label' }, node.title || '文件夹'),
        h(
          'span',
          { className: 'smt-acts' },
          h(
            'button',
            {
              className: 'smt-icon-btn',
              type: 'button',
              title: '新建子文件夹',
              onClick: (event) => {
                event.stopPropagation()
                askText('新建文件夹', '新建文件夹', (title) => run(workspaceId, { op: 'createFolder', parentId: node.id, title }))
              },
            },
            h(IconFolderAdd, { size: 14 }),
          ),
          h(
            'button',
            {
              className: 'smt-icon-btn',
              type: 'button',
              title: '更多',
              onClick: (event) => openFolderMenu(event, node, workspaceId),
            },
            h(IconEllipsis, { size: 14 }),
          ),
        ),
      ),
      collapsed
        ? null
        : frameColor && orderedChildren.length > 0
          ? // 框自带 14px 左缩进，所以子项深度不 +1，最终水平位置与原缩进一致。
            h(
              'div',
              { className: 'smt-frame', style: { '--smt-frame-color': frameColor } },
              orderedChildren.map((child) => renderNode(workspaceId, child, depth, node.id)),
            )
          : orderedChildren.map((child) => renderNode(workspaceId, child, depth + 1, node.id)),
    )
  }

  const renderNode = (workspaceId, node, depth, parentId) => {
    if (!node || typeof node !== 'object') return null
    if (node.type === 'folder') return renderFolderRow(workspaceId, node, depth, parentId)
    if (node.type === 'session' && node.sessionId) {
      // 旧导入可能把子智能体会话写进了树：只跳过显示，不动存储（不做破坏性迁移）。
      if (isSubagentSession(node.sessionId)) return null
      return renderSessionRow(node.sessionId, workspaceId, depth, parentId)
    }
    return null
  }

  const renderBlankRow = (workspaceId, sessionId) =>
    h(
      'div',
      {
        key: `blank:${sessionId}`,
        className: 'smt-row is-current is-blank',
        style: { paddingLeft: '20px' },
        onClick: () => props.openSession(sessionId),
        title: '新会话（发出首轮对话后成为正式会话）',
      },
      h('span', { className: 'smt-slot smt-session' }, h(SessionIcon, { size: 16 })),
      h('span', { className: 'smt-label' }, '新会话'),
    )

  const renderWorkspace = (workspace) => {
    const tree = state.trees[workspace.id] || { nodes: [] }
    const open = !collapsedWs.has(workspace.id)
    const inTree = new Set()
    const walk = (nodes) => {
      for (const node of nodes || []) {
        if (node.type === 'session' && node.sessionId) inTree.add(node.sessionId)
        if (Array.isArray(node.children)) walk(node.children)
      }
    }
    walk(tree.nodes)
    const loose = (workspace.sessions || [])
      .filter((item) => !inTree.has(item.id) && (showArchived || !item.archived))
      .sort((left, right) => (sortRecent ? (right.createdAt || 0) - (left.createdAt || 0) : 0))
    // 根层同样先会话、后文件夹，和文件夹内部保持一致。
    // 遗留的子智能体会话根节点不参与渲染（只在显示层跳过，树存储原样保留）。
    const orderedNodes = tree.nodes
      .filter((node) => !(node && node.type === 'session' && isSubagentSession(node.sessionId)))
      .sort((left, right) => (left.type === 'folder' ? 1 : 0) - (right.type === 'folder' ? 1 : 0))
    const dropKey = `${workspace.id}:root`
    const blankHere = Boolean(blankSessionId && blankCwd && sameFsPath(blankCwd, workspace.path))
    const active =
      blankHere ||
      (!!currentSessionId &&
        ((workspace.sessions || []).some((item) => item.id === currentSessionId) ||
          tree.nodes.some((node) => subtreeContains(node, currentSessionId) || (node.type === 'session' && node.sessionId === currentSessionId))))
    return h(
      'div',
      { className: 'smt-ws', key: workspace.id },
      h(
        'div',
        {
          className: `smt-row smt-workspace${active ? ' is-active' : ''}${wsDrop && wsDrop.id === workspace.id ? ` smt-drop-${wsDrop.edge}` : ''}`,
          role: 'treeitem',
          'aria-expanded': open ? 'true' : 'false',
          draggable: true,
          'data-dragover': dragOver === dropKey ? 'true' : 'false',
          onDragStart: (event) => startDrag(event, { kind: 'workspace', workspaceId: workspace.id }),
          onDragEnd: endDrag,
          onDragOver: (event) => {
            event.preventDefault()
            event.stopPropagation()
            if (dragPayload && dragPayload.kind === 'workspace') {
              if (dragPayload.workspaceId === workspace.id) return
              const rect = event.currentTarget.getBoundingClientRect()
              const edge = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
              if (!wsDrop || wsDrop.id !== workspace.id || wsDrop.edge !== edge) setWsDrop({ id: workspace.id, edge })
              return
            }
            if (dragOver !== dropKey) setDragOver(dropKey)
          },
          onDragLeave: () => {
            setDragOver((current) => (current === dropKey ? null : current))
            setWsDrop((current) => (current && current.id === workspace.id ? null : current))
          },
          onDrop: (event) => {
            const payload = parseDrop(event)
            if (payload && payload.kind === 'workspace') {
              event.preventDefault()
              event.stopPropagation()
              const drop = wsDrop && wsDrop.id === workspace.id ? wsDrop : { id: workspace.id, edge: 'before' }
              setWsDrop(null)
              setDragPayload(null)
              reorderWorkspace(payload.workspaceId, workspace.id, drop.edge)
              return
            }
            onDropInto(event, workspace.id, null)
          },
          onContextMenu: (event) => openWorkspaceMenu(event, workspace),
          onClick: () =>
            setCollapsedWs((current) => {
              const next = new Set(current)
              if (next.has(workspace.id)) next.delete(workspace.id)
              else next.add(workspace.id)
              return next
            }),
        },
        h('span', { className: 'smt-slot smt-folder' }, h(open ? IconFolderOpen : IconFolderClose, { size: 16 })),
        h('span', { className: 'smt-slot smt-chevron' }, h(IconArrow, { size: 12, className: `smt-arrow${open ? ' is-open' : ''}` })),
        h('span', { className: 'smt-label smt-ws-title' }, workspace.title || workspace.id),
        h(
          'span',
          { className: 'smt-acts' },
          h(
            'button',
            {
              className: 'smt-icon-btn',
              type: 'button',
              title: '新建会话',
              onClick: (event) => {
                event.stopPropagation()
                setCollapsedWs((current) => {
                  if (!current.has(workspace.id)) return current
                  const next = new Set(current)
                  next.delete(workspace.id)
                  return next
                })
                props.startSession(workspace.id)
              },
            },
            h(IconNewChat, { size: 14 }),
          ),
          h(
            'button',
            {
              className: 'smt-icon-btn',
              type: 'button',
              title: '更多',
              onClick: (event) => openWorkspaceMenu(event, workspace),
            },
            h(IconEllipsis, { size: 14 }),
          ),
        ),
      ),
      open
        ? h(
            'div',
            null,
            orderedNodes.length === 0 && loose.length === 0 && !blankHere
              ? h('div', { className: 'smt-empty' }, '还没有会话')
              : null,
            blankHere ? renderBlankRow(workspace.id, blankSessionId) : null,
            ...loose.map((item) => renderSessionRow(item.id, workspace.id, 0, null)),
            ...orderedNodes.map((node) => renderNode(workspace.id, node, 0, null)),
          )
        : null,
    )
  }

  /* ------------------------------------------------ 顶部工具条 / 颜色选择器 */

  /** 记侧栏视图偏好：先本地生效，再写 host 存储；写失败只浮层提示，不回滚界面。 */
  const applyView = (patch) => {
    if (patch.sort) setSortRecent(patch.sort !== 'manual')
    if (typeof patch.showArchived === 'boolean') setShowArchived(patch.showArchived)
    editTree({ op: 'view', ...patch }).catch((error) =>
      setState((current) => ({ ...current, error: error.message })),
    )
  }

  const menuItems = [
    { type: 'label', id: 'sort-label', text: '排序' },
    { id: 'recent', label: '最近更新', icon: h(IconClock, { size: 14 }) },
    { id: 'manual', label: '手动', icon: h(IconChevronsUpDown, { size: 14 }) },
    { type: 'separator', id: 'sort-separator' },
    { id: 'archived', label: '已归档', icon: h(IconArchive, { size: 14 }) },
  ]

  const tooltip = (label, node) =>
    TooltipUi ? h(TooltipUi, { label, side: 'bottom', delayMs: 500, portal: true }, node) : node

  const viewMenuButton = h(
    'button',
    {
      className: 'smt-icon-btn',
      type: 'button',
      title: '视图选项',
      'aria-label': '视图选项',
      onClick: () => {
        if (typeof props.closeContextMenus === 'function') props.closeContextMenus()
        setWsMenu(null)
        setSortMenu((open) => !open)
      },
    },
    h(IconSliders, { size: 16 }),
  )

  const head = h(
    'div',
    { className: 'smt-head' },
    h('span', { className: 'smt-head-title' }, '工作区'),
    h('span', { className: 'smt-spacer' }),
    MenuUi
      ? h(MenuUi, {
          open: sortMenu,
          onClose: () => setSortMenu(false),
          items: menuItems,
          selectedIds: [sortRecent ? 'recent' : 'manual', ...(showArchived ? ['archived'] : [])],
          onSelect: (id) => {
            if (id === 'recent') applyView({ sort: 'recent' })
            else if (id === 'manual') applyView({ sort: 'manual' })
            else if (id === 'archived') applyView({ showArchived: !showArchived })
            setSortMenu(false)
          },
          align: 'end',
          dense: true,
          portal: true,
          anchor: viewMenuButton,
          listClassName: 'smt-view-menu',
        })
      : viewMenuButton,
    tooltip(
      '新建工作区',
      h(
        'button',
        {
          className: 'smt-icon-btn',
          type: 'button',
          'aria-label': '新建工作区',
          disabled: busy,
          onClick: async () => {
            try {
              if (typeof props.pickWorkspace === 'function') {
                const created = await props.pickWorkspace()
                if (created) await refresh()
              }
            } catch (error) {
              setState((current) => ({ ...current, error: error.message }))
            }
          },
        },
        h(IconProjectAdd, { size: 16 }),
      ),
    ),
  )

  // 工作区自己的菜单（原生工作区菜单的重命名/删除对话框住在被我们遮蔽的浏览器里，
  // 所以工作区改用同款 Menu 弹窗，动作由本组件接管）。
  const workspaceMenu = wsMenu
    ? MenuUi
      ? h(MenuUi, {
          open: true,
          onClose: () => setWsMenu(null),
          anchor: null,
          anchorPoint: { x: wsMenu.x, y: wsMenu.y },
          contextual: true,
          autoFocus: true,
          portal: true,
          dense: true,
          items: [
            { id: 'new-session', label: '新建会话', icon: h(IconNewChat, { size: 14 }) },
            { id: 'new-folder', label: '新建文件夹', icon: h(IconFolderAdd, { size: 14 }) },
            { type: 'separator', id: 'ws-separator' },
            { id: 'rename', label: '重命名工作区', icon: h(IconEdit, { size: 14 }) },
            { id: 'delete', label: '删除工作区', icon: h(IconTrash, { size: 14 }), danger: true },
          ],
          onSelect: (id) => {
            const workspace = wsMenu.workspace
            setWsMenu(null)
            if (id === 'new-session') props.startSession(workspace.id)
            else if (id === 'new-folder') {
              askText('新建文件夹', '新建文件夹', (title) => run(workspace.id, { op: 'createFolder', parentId: null, title }))
            } else if (id === 'rename') {
              const current = workspace.title || workspace.id
              askText('重命名工作区', current, async (title) => {
                if (!title || title === current) return
                try {
                  await props.renameWorkspace(workspace.id, title)
                  await refresh()
                } catch (error) {
                  setState((stateNow) => ({ ...stateNow, error: error.message }))
                }
              })
            } else if (id === 'delete') {
              askConfirm({
                title: '删除工作区',
                message: `从列表移除「${workspace.title || workspace.id}」？目录和会话日志都不会被删除。`,
                confirmLabel: '删除',
                danger: true,
                onOk: async () => {
                  try {
                    await props.deleteWorkspace(workspace.id)
                    await refresh()
                  } catch (error) {
                    setState((stateNow) => ({ ...stateNow, error: error.message }))
                  }
                },
              })
            }
          },
        })
      : null
    : null

  const submitDialog = () => {
    if (!dialog) return
    const value = String(dialog.value || '').trim()
    const handler = dialog.onOk
    setDialog(null)
    if (value && typeof handler === 'function') handler(value)
  }

  const submitPicker = async () => {
    if (!picker) return
    const target = picker
    const color = isHexColor(target.draft) ? target.draft : ''
    setPicker(null)
    if (target.kind === 'folder') {
      await run(target.workspaceId, { op: 'color', nodeId: target.nodeId, color })
      return
    }
    // 会话颜色单独存表：不走工作区树，直接回写 colors。
    setBusy(true)
    try {
      const data = await call(API.tree, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'color', sessionId: target.sessionId, color }),
      })
      setState((current) => ({ ...current, colors: data.colors || current.colors }))
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }))
    } finally {
      setBusy(false)
    }
  }

  const pickerColor = picker ? (isHexColor(picker.draft) ? picker.draft : '') : ''

  const colorDialog = picker
    ? portalToBody(
        h(
          'div',
          { className: 'smt-modal', style: { zIndex: 2147483000 }, onClick: () => setPicker(null) },
        h(
          'div',
          { className: 'smt-modal-box smt-color-box', onClick: (event) => event.stopPropagation() },
          h('div', { className: 'smt-modal-title' }, '颜色'),
          h(
            'div',
            { className: 'smt-swatches' },
            ...COLOR_PALETTE.map((entry) =>
              h('button', {
                key: entry.value,
                type: 'button',
                className: 'smt-swatch',
                title: entry.label,
                'aria-label': entry.label,
                'data-selected': picker.draft === entry.value ? 'true' : 'false',
                style: { background: entry.value },
                onClick: () => setPicker({ ...picker, draft: entry.value }),
              }),
            ),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'smt-swatch-none',
              'data-selected': pickerColor === '' ? 'true' : 'false',
              onClick: () => setPicker({ ...picker, draft: '' }),
            },
            '无颜色',
          ),
          h(
            'label',
            { className: 'smt-color-custom' },
            h('input', {
              type: 'color',
              value: pickerColor || '#3e8bff',
              onChange: (event) => setPicker({ ...picker, draft: event.target.value }),
            }),
            '自定义颜色',
            h('code', null, pickerColor || '默认'),
          ),
          h(
            'div',
            { className: 'smt-modal-actions' },
            h('button', { className: 'sm-btn', type: 'button', onClick: () => setPicker(null) }, '取消'),
            h('button', { className: 'sm-btn', type: 'button', onClick: submitPicker }, '确定'),
          ),
        ),
      ),
    )
    : null

  if (!visible) {
    return h('button', { className: 'smt-chip', type: 'button', onClick: () => setVisible(true) }, '工作区树')
  }

  return h(
    'div',
    { className: 'smt-root' },
    head,
    state.error ? h('div', { className: 'smt-err' }, state.error) : null,
    h('div', { className: 'smt-scroll' }, ...state.workspaces.map(renderWorkspace)),
    workspaceMenu,
    dialog
      ? portalToBody(
          h(
            'div',
            { className: 'smt-modal', style: { zIndex: 2147483000 }, onClick: () => setDialog(null) },
            h(
              'div',
              { className: 'smt-modal-box', onClick: (event) => event.stopPropagation() },
              h('div', { className: 'smt-modal-title' }, dialog.title),
              h('input', {
                autoFocus: true,
                value: dialog.value,
                onChange: (event) => setDialog({ ...dialog, value: event.target.value }),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') submitDialog()
                  if (event.key === 'Escape') setDialog(null)
                },
              }),
              h(
                'div',
                { className: 'smt-modal-actions' },
                h('button', { className: 'sm-btn', type: 'button', onClick: () => setDialog(null) }, '取消'),
                h('button', { className: 'sm-btn', type: 'button', onClick: submitDialog }, '确定'),
              ),
            ),
          ),
        )
      : null,
    colorDialog,
  )
}
