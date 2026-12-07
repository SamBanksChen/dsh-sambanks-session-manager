/**
 * 设置 → 会话管理：工作区在上、会话在下，已归档作为工作区里的子分组。
 *
 * 统计行 + 常驻按钮行；归档/取消归档/导出/删除在会话行右键菜单里；
 * 导入与官网包导入走浮层/弹窗。数据与动作全部走 `/api/session-manager/*`。
 */
import { React, h } from '../react.js'
import { API, TRUST, act, doExport, loadOverview } from '../api.js'
import { formatTime } from '../format.js'
import { IconArchive, IconQueue, IconTrash, IconUnarchive, MenuUi, portalToBody } from '../ui.js'
import { WorkspaceGroup } from './parts.js'

export function SessionManagerSection() {
  const [state, setState] = React.useState({ error: null, data: null })
  const [selected, setSelected] = React.useState(() => new Set())
  const [collapsed, setCollapsed] = React.useState(() => new Set())
  const [archivedOpen, setArchivedOpen] = React.useState(() => new Set())
  const [rowMenu, setRowMenu] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [notice, setNotice] = React.useState(null)
  const [pendingDelete, setPendingDelete] = React.useState(null)
  const [backupOnDelete, setBackupOnDelete] = React.useState(false)
  const [importFiles, setImportFiles] = React.useState(null)
  const [importAllOpen, setImportAllOpen] = React.useState(false)
  const [overwriteImport, setOverwriteImport] = React.useState(false)
  const [importWorkspace, setImportWorkspace] = React.useState('')
  const [deepseekScan, setDeepseekScan] = React.useState(null)
  const [marquee, setMarquee] = React.useState(null)
  const listRef = React.useRef(null)
  const marqueeDrag = React.useRef(null)
  const suppressBlankClick = React.useRef(false)

  const refresh = React.useCallback(() => {
    loadOverview()
      .then((data) => setState({ error: null, data }))
      .catch((error) => setState((current) => ({ error: error.message, data: current.data })))
  }, [])

  React.useEffect(() => {
    refresh()
  }, [refresh])

  // 不暴露「刷新」按钮：静默轮询，外部变更也能看到。
  React.useEffect(() => {
    const timer = setInterval(refresh, 10000)
    return () => clearInterval(timer)
  }, [refresh])

  const groups = React.useMemo(() => {
    const data = state.data
    if (!data) return []
    const trees = data.trees || {}
    const list = (data.workspaces || []).map((workspace) => ({
      ...workspace,
      nodes: Array.isArray(trees[workspace.id]) ? trees[workspace.id] : [],
    }))
    if (Array.isArray(data.ungrouped) && data.ungrouped.length > 0) {
      list.push({ id: '__ungrouped__', title: '未分组', path: '', sessions: data.ungrouped, nodes: [] })
    }
    return list
  }, [state.data])

  const workspaceChoices = React.useMemo(
    () => groups.filter((group) => typeof group.path === 'string' && group.path.length > 0),
    [groups],
  )
  const activeImportWorkspace =
    importWorkspace && workspaceChoices.some((group) => group.path === importWorkspace)
      ? importWorkspace
      : (workspaceChoices[0] && workspaceChoices[0].path) || ''

  const toggle = (setter, id) =>
    setter((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // 左键拖框选择：Shift 增选，Ctrl/Cmd 减选，不按修饰键则替换选择。
  React.useEffect(() => {
    const onMove = (event) => {
      const drag = marqueeDrag.current
      if (!drag) return
      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY
      if (!drag.active) {
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return
        drag.active = true
      }
      const container = listRef.current
      if (!container) return
      const bounds = container.getBoundingClientRect()
      const left = Math.min(drag.startX, event.clientX)
      const top = Math.min(drag.startY, event.clientY)
      const right = Math.max(drag.startX, event.clientX)
      const bottom = Math.max(drag.startY, event.clientY)
      setMarquee({
        left: left - bounds.left + container.scrollLeft,
        top: top - bounds.top + container.scrollTop,
        width: right - left,
        height: bottom - top,
      })
      const next = new Set(drag.baseline)
      for (const row of container.querySelectorAll('[data-session-id]')) {
        const rect = row.getBoundingClientRect()
        if (rect.bottom >= top && rect.top <= bottom && rect.right >= left && rect.left <= right) {
          const id = row.getAttribute('data-session-id')
          if (drag.mode === 'subtract') next.delete(id)
          else next.add(id)
        }
      }
      setSelected(next)
      if (event.clientY < 24) window.scrollBy(0, -14)
      else if (event.clientY > window.innerHeight - 24) window.scrollBy(0, 14)
    }
    const onUp = () => {
      const drag = marqueeDrag.current
      if (!drag) return
      if (drag.active) {
        suppressBlankClick.current = true
        window.setTimeout(() => {
          suppressBlankClick.current = false
        }, 0)
      }
      marqueeDrag.current = null
      setMarquee(null)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', onUp)
    }
  }, [])

  const startMarquee = (event) => {
    if (event.button !== 0) return
    const target = event.target
    if (target && typeof target.closest === 'function' && target.closest('button, a, input, textarea, select, label, [contenteditable="true"], [role="button"]')) return
    event.preventDefault()
    const mode = event.ctrlKey || event.metaKey ? 'subtract' : event.shiftKey ? 'add' : 'replace'
    marqueeDrag.current = {
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      mode,
      baseline: mode === 'replace' ? new Set() : new Set(selected),
    }
  }

  const clearSelectionOnBlank = (event) => {
    const target = event.target
    if (target && typeof target.closest === 'function' && target.closest('.sm-row, button, input, textarea, select, label, a')) return
    if (suppressBlankClick.current) {
      suppressBlankClick.current = false
      return
    }
    setSelected(new Set())
  }

  const openRowMenu = (event, sessionId) => {
    event.preventDefault()
    event.stopPropagation()
    if (busy) return
    const ids = selected.has(sessionId) ? [...selected] : [sessionId]
    if (!selected.has(sessionId)) setSelected(new Set([sessionId]))
    setRowMenu({ x: event.clientX, y: event.clientY, ids })
  }

  const renderWorkspaceSelect = (value, onChange) =>
    h(
      'label',
      { className: 'sm-import-field' },
      h('span', null, '导入到工作区'),
      h(
        'select',
        { className: 'sm-import-select', value: value || '', onChange: (event) => onChange(event.target.value) },
        ...workspaceChoices.map((group) =>
          h('option', { key: group.id, value: group.path }, group.title || group.path),
        ),
      ),
    )

  const importInputRef = React.useRef(null)
  const deepseekInputRef = React.useRef(null)
  const pickImport = () => {
    setPendingDelete(null)
    setImportAllOpen(false)
    setOverwriteImport(false)
    if (importInputRef.current) importInputRef.current.click()
  }
  const onImportPicked = (event) => {
    const picked = Array.from(event.target.files || [])
    event.target.value = ''
    if (picked.length === 0) return
    setPendingDelete(null)
    setImportAllOpen(false)
    setOverwriteImport(false)
    setImportFiles(picked)
  }

  const runImport = async () => {
    if (!importFiles || importFiles.length === 0) return
    setBusy(true)
    setNotice(null)
    const workspace = activeImportWorkspace
    if (!workspace) {
      setBusy(false)
      setNotice({ failed: true, text: '没有可导入的工作区' })
      return
    }
    let imported = 0
    let overwritten = 0
    const failures = []
    try {
      for (const file of importFiles) {
        try {
          const buffer = await file.arrayBuffer()
          const response = await fetch(API.importUpload, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              ...TRUST,
              'content-type': 'application/octet-stream',
              'x-session-manager-name': encodeURIComponent(file.name),
              'x-session-manager-workspace': encodeURIComponent(workspace),
              'x-session-manager-overwrite': overwriteImport ? '1' : '0',
            },
            body: buffer,
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload || payload.ok !== true) {
            throw new Error(payload && payload.error ? payload.error : `HTTP ${response.status}`)
          }
          const data = payload.data || {}
          imported += Number(data.importedCount) || 0
          overwritten += Number(data.overwrittenCount) || 0
          if (Array.isArray(data.failures)) {
            for (const failure of data.failures) failures.push({ file: file.name, reason: failure.reason })
          }
        } catch (error) {
          failures.push({ file: file.name, reason: error.message })
        }
      }
      const parts = [`已导入 ${imported} 个会话`]
      if (overwritten > 0) parts.push(`其中覆盖 ${overwritten} 个同 id 会话`)
      if (failures.length > 0) parts.push(`${failures.length} 个失败：${failures[0].reason}`)
      setNotice({ failed: failures.length > 0 || imported === 0, text: parts.join('；') })
      setImportFiles(null)
      refresh()
    } finally {
      setBusy(false)
    }
  }

  const openImportAll = () => {
    const targets = groups.filter((group) => typeof group.path === 'string' && group.path.length > 0)
    if (targets.length === 0) {
      setNotice({ failed: true, text: '没有可导入的工作区' })
      return
    }
    setPendingDelete(null)
    setImportFiles(null)
    setOverwriteImport(false)
    setImportAllOpen(true)
  }

  const runImportAll = async () => {
    const targets = groups.filter((group) => typeof group.path === 'string' && group.path.length > 0)
    if (targets.length === 0) {
      setNotice({ failed: true, text: '没有可导入的工作区' })
      return
    }
    setBusy(true)
    setNotice(null)
    let imported = 0
    let overwritten = 0
    const failures = []
    try {
      for (const group of targets) {
        try {
          const base = group.path.replace(/[\\/]+$/, '')
          const result = await act('import', [], {
            path: `${base}/SessionsExport`,
            workspace: group.path,
            overwrite: overwriteImport,
          })
          imported += Number(result && result.importedCount) || 0
          overwritten += Number(result && result.overwrittenCount) || 0
          if (result && Array.isArray(result.failures)) {
            for (const failure of result.failures) failures.push({ file: failure.file, reason: failure.reason })
          }
        } catch (error) {
          failures.push({ file: group.path, reason: error.message })
        }
      }
      setNotice({
        failed: imported === 0 && failures.length > 0,
        text: `全部导入：${imported} 个会话${overwritten > 0 ? `（覆盖 ${overwritten} 个）` : ''}${failures.length > 0 ? `；${failures.length} 个失败：${failures[0].reason}` : ''}`,
      })
      setImportAllOpen(false)
      refresh()
    } finally {
      setBusy(false)
    }
  }

  const pickDeepseek = () => {
    setPendingDelete(null)
    setImportFiles(null)
    setImportAllOpen(false)
    setNotice(null)
    if (deepseekInputRef.current) deepseekInputRef.current.click()
  }

  const onDeepseekPicked = async (event) => {
    const file = (event.target.files || [])[0]
    event.target.value = ''
    if (!file) return
    const workspace = activeImportWorkspace
    if (!workspace) {
      setNotice({ failed: true, text: '没有可导入的工作区' })
      return
    }
    let uploadedPath = ''
    setBusy(true)
    setNotice(null)
    try {
      const response = await fetch(API.deepseekUpload, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          ...TRUST,
          'content-type': 'application/octet-stream',
          'x-session-manager-name': encodeURIComponent(file.name),
          'x-session-manager-workspace': encodeURIComponent(workspace),
        },
        body: await file.arrayBuffer(),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok || !payload || payload.ok !== true) {
        throw new Error(payload && payload.error ? payload.error : `HTTP ${response.status}`)
      }
      const result = payload.data || {}
      uploadedPath = typeof result.path === 'string' ? result.path : ''
      const conversations = Array.isArray(result.conversations) ? result.conversations : []
      if (conversations.length === 0) throw new Error('官网包里没有可导入的对话')
      setDeepseekScan({
        archive: result.path,
        name: result.name || file.name,
        workspace,
        conversations,
        selected: new Set(conversations.map((row) => row.id)),
      })
    } catch (error) {
      if (uploadedPath) act('deepseek-cleanup', [], { path: uploadedPath }).catch(() => {})
      setNotice({ failed: true, text: error.message })
    } finally {
      setBusy(false)
    }
  }

  const closeDeepseek = () => {
    const current = deepseekScan
    setDeepseekScan(null)
    if (current && current.archive) act('deepseek-cleanup', [], { path: current.archive }).catch(() => {})
  }

  const runDeepseekImport = async () => {
    if (!deepseekScan) return
    const ids = [...deepseekScan.selected]
    if (ids.length === 0) {
      setNotice({ failed: true, text: '请至少选择一个对话' })
      return
    }
    if (!deepseekScan.workspace) {
      setNotice({ failed: true, text: '请选择导入到哪个工作区' })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const result = await act('deepseek-import', [], {
        path: deepseekScan.archive,
        workspace: deepseekScan.workspace,
        ids,
      })
      const imported = Number(result.importedCount) || 0
      const failures = Array.isArray(result.failures) ? result.failures : []
      setNotice({
        failed: imported === 0 && failures.length > 0,
        text: `官网包导入：${imported} 个对话${failures.length > 0 ? `；${failures.length} 个失败：${failures[0].reason}` : ''}`,
      })
      setDeepseekScan(null)
      refresh()
    } catch (error) {
      setNotice({ failed: true, text: error.message })
    } finally {
      setBusy(false)
    }
  }

  const run = async (action, ids, backup) => {
    if (ids.length === 0) return
    setRowMenu(null)
    setBusy(true)
    setNotice(null)
    try {
      const result = await act(action, ids, backup)
      const failures = result && Array.isArray(result.failures) ? result.failures : []
      setNotice({
        failed: failures.length > 0,
        text: failures.length > 0 ? `完成，${failures.length} 项失败：${failures[0].reason || ''}` : `完成（${ids.length} 项）`,
      })
      setSelected(new Set())
      setPendingDelete(null)
      refresh()
    } catch (error) {
      setNotice({ failed: true, text: error.message })
    } finally {
      setBusy(false)
    }
  }

  const runDoctor = async () => {
    setBusy(true)
    setNotice(null)
    try {
      const result = await act('doctor', [], {})
      const issues = typeof result.issueCount === 'number' ? result.issueCount : 0
      const detail = issues > 0 && result.issues && result.issues[0]
        ? `；${result.issues[0].kind || ''} ${result.issues[0].reason || (result.issues[0].errors || []).join('；')}`
        : ''
      setNotice({
        failed: issues > 0,
        text: `自检：${result.checked || 0} 个日志，${issues} 个问题${detail}`,
      })
    } catch (error) {
      setNotice({ failed: true, text: error.message })
    } finally {
      setBusy(false)
    }
  }

  const runExport = async (ids) => {
    if (ids.length === 0) return
    setBusy(true)
    setNotice(null)
    try {
      const result = await doExport(ids)
      const exported = typeof result.exportedCount === 'number' ? result.exportedCount : 0
      const failures = Array.isArray(result.failures) ? result.failures : []
      const dirs = Array.isArray(result.dirs) ? result.dirs.filter(Boolean) : []
      const where = dirs.length > 0 ? dirs.join('、') : '（没有生成文件）'
      if (exported === 0) {
        setNotice({
          failed: true,
          text: `导出失败：${failures.length > 0 ? failures[0].reason : '没有可导出的会话'}`,
        })
      } else if (failures.length > 0) {
        setNotice({
          failed: true,
          text: `已导出 ${exported} 个会话到 ${where}；${failures.length} 个失败：${failures[0].reason}`,
        })
      } else {
        setNotice({ failed: false, text: `已导出 ${exported} 个会话到 ${where}` })
      }
    } catch (error) {
      setNotice({ failed: true, text: error.message })
    } finally {
      setBusy(false)
    }
  }

  const counts = state.data && state.data.counts ? state.data.counts : { sessions: 0, archived: 0, blank: 0, workspaces: 0 }
  const selectedIds = [...selected]
  const allIds = groups.flatMap((group) => group.sessions.map((row) => row.id))
  const allSelected = allIds.length > 0 && selectedIds.length === allIds.length
  const noSelection = selectedIds.length === 0
  const sessionById = new Map()
  for (const group of groups) for (const row of group.sessions || []) sessionById.set(row.id, row)
  const rowMenuRows = rowMenu ? rowMenu.ids.map((id) => sessionById.get(id)).filter(Boolean) : []
  const rowMenuCanArchive = rowMenuRows.some((row) => !row.archived)
  const rowMenuCanUnarchive = rowMenuRows.some((row) => row.archived)
  const toast = notice || (state.error ? { failed: true, text: `加载失败：${state.error}` } : null)

  return h(
    'div',
    { className: 'sm-sec' },
    h(
      'div',
      { className: 'sm-counts' },
      `会话 ${counts.sessions} · 已归档 ${counts.archived} · 工作区 ${counts.workspaces}`,
    ),
    h(
      'div',
      { className: 'sm-actions' },
      !allSelected && allIds.length > 0
        ? h('button', { className: 'sm-btn', type: 'button', disabled: busy, onClick: () => setSelected(new Set(allIds)) }, '全选')
        : null,
      !noSelection
        ? h('button', { className: 'sm-btn', type: 'button', disabled: busy, onClick: () => setSelected(new Set()) }, '取消选择')
        : null,
      h('span', { className: 'sm-spacer' }),
      h('button', { className: 'sm-btn', type: 'button', disabled: busy || allIds.length === 0, onClick: () => runExport(allIds) }, '全部导出'),
      h('button', { className: 'sm-btn', type: 'button', disabled: busy, onClick: openImportAll }, '全部导入'),
      h('button', { className: 'sm-btn', type: 'button', disabled: busy, onClick: pickImport }, '导入'),
      h('button', { className: 'sm-btn', type: 'button', disabled: busy, onClick: pickDeepseek }, '官网包导入'),
    ),
    h(
      'div',
      { className: 'sm-list', ref: listRef, onMouseDown: startMarquee, onClick: clearSelectionOnBlank },
      ...groups.map((group) =>
        h(WorkspaceGroup, {
          key: group.id,
          group,
          open: !collapsed.has(group.id),
          archivedOpen: archivedOpen.has(group.id),
          selected,
          onToggle: () => toggle(setCollapsed, group.id),
          onToggleArchived: () => toggle(setArchivedOpen, group.id),
          onSelect: (id) => toggle(setSelected, id),
          onContextMenu: openRowMenu,
        }),
      ),
      marquee
        ? h('div', {
            className: 'sm-marquee',
            style: {
              left: `${marquee.left}px`,
              top: `${marquee.top}px`,
              width: `${marquee.width}px`,
              height: `${marquee.height}px`,
            },
          })
        : null,
    ),
    h('input', {
      ref: importInputRef,
      type: 'file',
      multiple: true,
      accept: '.jsonl,.zst,.zstd',
      style: { display: 'none' },
      onChange: onImportPicked,
    }),
    h('input', {
      ref: deepseekInputRef,
      type: 'file',
      accept: '.zip,application/zip',
      style: { display: 'none' },
      onChange: onDeepseekPicked,
    }),
    importFiles
      ? portalToBody(h(
          'div',
          { className: 'sm-import-panel' },
          h('div', { className: 'sm-import-title' }, `导入 ${importFiles.length} 个文件`),
          h(
            'div',
            { className: 'sm-import-list' },
            importFiles
              .slice(0, 6)
              .map((file) => file.name)
              .join('、') + (importFiles.length > 6 ? ' …' : ''),
          ),
          renderWorkspaceSelect(activeImportWorkspace, setImportWorkspace),
          h(
            'label',
            { className: 'sm-import-check' },
            h('input', {
              type: 'checkbox',
              checked: overwriteImport,
              onChange: (event) => setOverwriteImport(event.target.checked),
            }),
            '覆盖同 id 的已有会话（先备份原会话再替换；不勾选则新建副本）',
          ),
          h(
            'div',
            { className: 'sm-import-actions' },
            h('button', { className: 'sm-btn', type: 'button', disabled: busy, onClick: runImport }, '确认导入'),
            h('button', { className: 'sm-btn', type: 'button', 'data-kind': 'ghost', disabled: busy, onClick: () => setImportFiles(null) }, '取消'),
          ),
        ))
      : null,
    importAllOpen
      ? portalToBody(h(
          'div',
          { className: 'sm-import-panel' },
          h('div', { className: 'sm-import-title' }, '全部导入'),
          h(
            'div',
            { className: 'sm-import-list' },
            '扫描每个工作区下的 SessionsExport/，把里面的导出文件导入到对应工作区。',
          ),
          h(
            'label',
            { className: 'sm-import-check' },
            h('input', {
              type: 'checkbox',
              checked: overwriteImport,
              onChange: (event) => setOverwriteImport(event.target.checked),
            }),
            '覆盖同 id 的已有会话（先备份原会话再替换；不勾选则新建副本）',
          ),
          h(
            'div',
            { className: 'sm-import-actions' },
            h('button', { className: 'sm-btn', type: 'button', disabled: busy, onClick: runImportAll }, '确认导入'),
            h('button', { className: 'sm-btn', type: 'button', 'data-kind': 'ghost', disabled: busy, onClick: () => setImportAllOpen(false) }, '取消'),
          ),
        ))
      : null,
    deepseekScan
      ? portalToBody(h(
          'div',
          { className: 'smt-modal', style: { zIndex: 2147483000 }, onClick: closeDeepseek },
          h(
            'div',
            { className: 'sm-ds-modal-box', onClick: (event) => event.stopPropagation() },
            h('div', { className: 'smt-modal-title' }, `官网包导入：${deepseekScan.conversations.length} 个对话`),
            h('div', { className: 'sm-ds-path', title: deepseekScan.archive }, deepseekScan.name || deepseekScan.archive),
            renderWorkspaceSelect(deepseekScan.workspace, (value) => {
              setImportWorkspace(value)
              setDeepseekScan((current) => (current ? { ...current, workspace: value } : current))
            }),
            h(
              'label',
              { className: 'sm-ds-all' },
              h('input', {
                type: 'checkbox',
                checked: deepseekScan.selected.size === deepseekScan.conversations.length,
                onChange: () => {
                  setDeepseekScan((current) => {
                    if (!current) return current
                    const all = current.selected.size === current.conversations.length
                    return { ...current, selected: all ? new Set() : new Set(current.conversations.map((row) => row.id)) }
                  })
                },
              }),
              '全选',
            ),
            h(
              'div',
              { className: 'sm-ds-list' },
              ...deepseekScan.conversations.map((row) =>
                h(
                  'label',
                  { className: 'sm-ds-item', key: row.id },
                  h('input', {
                    type: 'checkbox',
                    checked: deepseekScan.selected.has(row.id),
                    onChange: () =>
                      setDeepseekScan((current) => {
                        if (!current) return current
                        const next = new Set(current.selected)
                        if (next.has(row.id)) next.delete(row.id)
                        else next.add(row.id)
                        return { ...current, selected: next }
                      }),
                  }),
                  h('span', { className: 'sm-ds-title', title: row.title }, row.title || row.id),
                  h('span', { className: 'sm-ds-meta' }, `${row.messageCount} 条 · ${formatTime(row.updatedAt)}`),
                ),
              ),
            ),
            h(
              'div',
              { className: 'sm-ds-actions' },
              h('button', { className: 'sm-btn', type: 'button', 'data-kind': 'ghost', disabled: busy, onClick: closeDeepseek }, '取消'),
              h('button', { className: 'sm-btn', type: 'button', disabled: busy, onClick: runDeepseekImport }, `导入选中（${deepseekScan.selected.size}）`),
            ),
          ),
        ))
      : null,
    pendingDelete
      ? portalToBody(h(
          'div',
          { className: 'smt-modal', style: { zIndex: 2147483000 }, onClick: () => setPendingDelete(null) },
          h(
            'div',
            { className: 'smt-modal-box', onClick: (event) => event.stopPropagation() },
            h('div', { className: 'smt-modal-title' }, `确认删除 ${pendingDelete.length} 个会话？`),
            h('div', { className: 'smt-modal-text' }, '删除会移除日志文件，不可撤销。'),
            h(
              'label',
              { className: 'sm-import-check' },
              h('input', {
                type: 'checkbox',
                checked: backupOnDelete,
                onChange: () => setBackupOnDelete(!backupOnDelete),
              }),
              '删除前备份到 SessionsExport/',
            ),
            h(
              'div',
              { className: 'smt-modal-actions' },
              h('button', { className: 'sm-btn', type: 'button', 'data-kind': 'ghost', disabled: busy, onClick: () => setPendingDelete(null) }, '取消'),
              h('button', {
                className: 'sm-btn',
                type: 'button',
                'data-kind': 'danger',
                disabled: busy,
                onClick: () => {
                  const ids = pendingDelete
                  setPendingDelete(null)
                  void run('delete', ids, backupOnDelete)
                },
              }, '确认删除'),
            ),
          ),
        ))
      : null,
    rowMenu && MenuUi
      ? h(MenuUi, {
          open: true,
          onClose: () => setRowMenu(null),
          anchor: null,
          anchorPoint: { x: rowMenu.x, y: rowMenu.y },
          contextual: true,
          autoFocus: true,
          portal: true,
          dense: true,
          items: [
            { id: 'archive', label: '归档', icon: h(IconArchive, { size: 14 }), disabled: busy || !rowMenuCanArchive },
            { id: 'unarchive', label: '取消归档', icon: h(IconUnarchive, { size: 14 }), disabled: busy || !rowMenuCanUnarchive },
            { id: 'export', label: '导出', icon: h(IconQueue, { size: 14 }), disabled: busy },
            { type: 'separator', id: 'row-menu-separator' },
            { id: 'delete', label: '删除', icon: h(IconTrash, { size: 14 }), danger: true, disabled: busy },
          ],
          onSelect: (id) => {
            const ids = rowMenu.ids
            setRowMenu(null)
            if (ids.length === 0) return
            if (id === 'delete') {
              setImportFiles(null)
              setImportAllOpen(false)
              setPendingDelete(ids)
              return
            }
            if (id === 'export') {
              void runExport(ids)
              return
            }
            if (id === 'archive' || id === 'unarchive') void run(id, ids)
          },
        })
      : null,
    toast
      ? portalToBody(h(
          'div',
          { className: 'sm-toast', 'data-failed': toast.failed ? 'true' : 'false', role: toast.failed ? 'alert' : 'status' },
          h('span', { className: 'sm-toast-text' }, toast.text),
          h(
            'button',
            { className: 'sm-toast-close', type: 'button', title: '关闭', onClick: () => { setNotice(null); setState((current) => ({ ...current, error: null })) } },
            '×',
          ),
        ))
      : null,
  )
}
