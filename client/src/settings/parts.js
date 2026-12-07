/**
 * 设置页的小型展示组件：行、轻量树、工作区分组。
 *
 * 它们只负责显示与选择；数据加载、导入和动作都在 Section.js 里。
 */
import { h } from '../react.js'
import { formatSize, formatTime } from '../format.js'

export function Chevron(props) {
  return h(
    'svg',
    { className: 'sm-chev', viewBox: '0 0 16 16', fill: 'none', 'data-open': props.open ? 'true' : 'false', 'aria-hidden': 'true' },
    h('path', { d: 'M6 3l5 5-5 5', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }),
  )
}

export function FolderIcon() {
  return h(
    'svg',
    { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', style: { flex: 'none', color: 'var(--dsw-alias-label-secondary)' } },
    h('path', {
      d: 'M1.75 4.5A1.75 1.75 0 0 1 3.5 2.75h2.1c.46 0 .9.18 1.22.5l.9.9h4.78a1.75 1.75 0 0 1 1.75 1.75v5.6a1.75 1.75 0 0 1-1.75 1.75H3.5a1.75 1.75 0 0 1-1.75-1.75z',
      stroke: 'currentColor',
      strokeWidth: 1.3,
      strokeLinejoin: 'round',
    }),
  )
}

export function SessionRow(props) {
  const row = props.row
  return h(
    'div',
    { className: 'sm-row', 'data-archived': row.archived ? 'true' : 'false', 'data-session-id': row.id, onContextMenu: (event) => {
      if (typeof props.onContextMenu === 'function') props.onContextMenu(event, row.id)
    } },
    h('input', {
      className: 'sm-check',
      type: 'checkbox',
      checked: props.selected,
      onChange: () => props.onSelect(row.id),
      'aria-label': `选择会话 ${row.title || row.id}`,
    }),
    h('span', { className: 'sm-title', title: row.title || row.id }, row.title || '(无标题)'),
    row.archived ? h('span', { className: 'sm-tag' }, '已归档') : null,
    h('span', { className: 'sm-meta' }, [formatTime(row.createdAt), formatSize(row.bytes)].filter(Boolean).join(' · ')),
  )
}

/** 设置页的轻量树：只有勾选、文件夹、标题、归档标签；不复制侧栏的悬停/颜色/状态。 */
export function ManagerTree(props) {
  const group = props.group
  const nodes = Array.isArray(props.nodes) ? props.nodes : []
  const byId = new Map((group.sessions || []).map((row) => [row.id, row]))
  const inTree = new Set()
  const walk = (list) => {
    for (const node of list || []) {
      if (node && node.type === 'session' && node.sessionId) inTree.add(node.sessionId)
      if (node && Array.isArray(node.children)) walk(node.children)
    }
  }
  walk(nodes)
  const loose = (group.sessions || []).filter((row) => !inTree.has(row.id))

  const readDrag = (event) => {
    try {
      return JSON.parse(event.dataTransfer.getData('text/plain') || 'null')
    } catch {
      return null
    }
  }
  const dropInto = (event, parentId) => {
    event.preventDefault()
    event.stopPropagation()
    const payload = readDrag(event)
    if (payload) props.onDrop(group.id, parentId, payload)
  }
  const dragProps = (payload) => ({
    draggable: true,
    onDragStart: (event) => {
      event.stopPropagation()
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', JSON.stringify(payload))
    },
  })

  const sessionRow = (row, depth) => {
    const archived = row.archived === true
    const checked = props.selected.has(row.id)
    return h(
      'div',
      {
        key: row.id,
        className: 'sm-row sm-tree-row',
        style: { paddingLeft: `${12 + depth * 16}px` },
        'data-archived': archived ? 'true' : 'false',
        ...dragProps({ kind: 'sessions', ids: checked ? [...props.selected] : [row.id] }),
        onDragOver: (event) => event.preventDefault(),
        onDrop: (event) => dropInto(event, props.parentId || null),
      },
      h('input', {
        className: 'sm-check',
        type: 'checkbox',
        checked,
        onChange: () => props.onSelect(row.id),
        'aria-label': `选择会话 ${row.title || row.id}`,
      }),
      h('span', { className: 'sm-title', title: row.title || row.id }, row.title || '(无标题)'),
      archived ? h('span', { className: 'sm-tag' }, '已归档') : null,
      h('span', { className: 'sm-meta' }, [formatTime(row.createdAt), formatSize(row.bytes)].filter(Boolean).join(' · ')),
    )
  }

  const folderRow = (node, depth) => {
    const open = !props.collapsedNodes.has(node.id)
    return h(
      'div',
      { key: node.id, className: 'sm-folder-wrap' },
      h(
        'div',
        {
          className: 'sm-row sm-tree-row sm-folder-row',
          style: { paddingLeft: `${12 + depth * 16}px` },
          ...dragProps({ kind: 'folder', nodeId: node.id }),
          onDragOver: (event) => {
            event.preventDefault()
            event.stopPropagation()
          },
          onDrop: (event) => dropInto(event, node.id),
          onClick: () => props.onToggleNode(node.id),
        },
        h(Chevron, { open }),
        h(FolderIcon),
        h('span', { className: 'sm-title' }, node.title || '未命名文件夹'),
        h('span', { className: 'sm-meta' }, `${(node.children || []).filter((child) => child && child.type === 'session').length} 个会话`),
      ),
      open ? renderList(node.children || [], depth + 1) : null,
    )
  }

  const renderList = (list, depth) =>
    list.map((node) => {
      if (!node || typeof node !== 'object') return null
      if (node.type === 'folder') return folderRow(node, depth)
      if (node.type === 'session') {
        const row = byId.get(node.sessionId)
        return row ? sessionRow(row, depth) : null
      }
      return null
    })

  return h(
    'div',
    {
      className: 'sm-tree',
      onDragOver: (event) => event.preventDefault(),
      onDrop: (event) => dropInto(event, null),
    },
    nodes.length === 0 && loose.length === 0
      ? h('div', { className: 'sm-empty' }, '这个工作区还没有会话')
      : null,
    ...renderList(nodes, 0),
    ...loose.map((row) => sessionRow(row, 0)),
  )
}

export function WorkspaceGroup(props) {
  const group = props.group
  const archivedOpen = props.archivedOpen
  const active = (group.sessions || []).filter((row) => !row.archived)
  const archived = (group.sessions || []).filter((row) => row.archived)
  const row = (item) =>
    h(SessionRow, {
      key: item.id,
      row: item,
      selected: props.selected.has(item.id),
      onSelect: props.onSelect,
      onContextMenu: props.onContextMenu,
    })
  return h(
    'section',
    { className: 'sm-ws' },
    h(
      'button',
      { className: 'sm-ws-head', type: 'button', onClick: props.onToggle },
      h(Chevron, { open: props.open }),
      h(FolderIcon),
      h('span', { className: 'sm-ws-title' }, group.title || group.id || '未命名工作区'),
      h('span', { className: 'sm-ws-path' }, group.path || ''),
      h('span', { className: 'sm-ws-count' }, `${active.length} 个会话${archived.length > 0 ? ` · ${archived.length} 已归档` : ''}`),
    ),
    props.open
      ? h(
          'div',
          { className: 'sm-group' },
          active.length === 0 && archived.length === 0 ? h('div', { className: 'sm-empty' }, '这个工作区还没有会话') : null,
          ...active.map(row),
          archived.length > 0
            ? h(
                'div',
                null,
                h(
                  'button',
                  { className: 'sm-group-head', type: 'button', onClick: props.onToggleArchived },
                  h(Chevron, { open: archivedOpen }),
                  `已归档 ${archived.length}`,
                ),
                archivedOpen ? h('div', null, ...archived.map(row)) : null,
              )
            : null,
        )
      : null,
  )
}
