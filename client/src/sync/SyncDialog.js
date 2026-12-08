/**
 * 会话树右键「同步…」弹窗：比对会话树范围与 `SessionsExport` 里的包，
 * 列出两侧时间与谁更新，点「同步」按最新方向写包 / 覆盖本地。
 *
 * 挂在 `shell.overlay`，右键菜单的 `run` 在 React 树外触发，弹窗宿主常驻才不会
 * 「点了没反应」。数据全部走 `/api/session-manager/sync-*`。
 */
import { React, h } from '../react.js'
import { applySync, loadSyncPlan } from '../api.js'
import { formatTime } from '../format.js'
import { syncBus } from '../buses.js'
import { portalToBody } from '../ui.js'

const STATUS = {
  same: { label: '一致', hint: '' },
  'local-newer': { label: '本地较新', hint: '写包' },
  'package-newer': { label: '包较新', hint: '覆盖本地' },
  'local-only': { label: '仅本地', hint: '写包' },
  'package-only': { label: '仅包', hint: '导回' },
  conflict: { label: '内容不同', hint: '保留本地并写包' },
}

function statusMeta(status) {
  return STATUS[status] || { label: String(status || ''), hint: '' }
}

function timeLine(entry) {
  const local = entry.local ? formatTime(entry.local.mtimeMs) || '内存中' : '—'
  const pkg = entry.package ? formatTime(entry.package.mtimeMs) || '—' : '—'
  return `本地 ${local} · 包 ${pkg}`
}

function childNote(entry) {
  const children = Array.isArray(entry.children) ? entry.children : []
  if (children.length === 0) return ''
  const pending = children.filter((child) => child.status !== 'same').length
  return pending > 0 ? `含 ${children.length} 个子会话，${pending} 项待同步` : `含 ${children.length} 个子会话`
}

function rowElement(entry) {
  const meta = statusMeta(entry.status)
  const note = childNote(entry)
  return h(
    'div',
    { className: 'sm-sync-row', key: entry.sessionId, 'data-status': entry.status },
    h(
      'div',
      { className: 'sm-sync-line' },
      h('span', { className: 'sm-sync-title', title: entry.package && entry.package.name ? entry.package.name : entry.sessionId }, entry.title || entry.sessionId),
      h('span', { className: 'sm-sync-badge', 'data-status': entry.status }, meta.label),
      meta.hint ? h('span', { className: 'sm-sync-hint' }, `→ ${meta.hint}`) : null,
    ),
    h('div', { className: 'sm-sync-meta' }, timeLine(entry)),
    note ? h('div', { className: 'sm-sync-meta' }, note) : null,
  )
}

export function SyncDialogHost() {
  const [request, setRequest] = React.useState(null)
  const [state, setState] = React.useState({ loading: false, error: null, plan: null, busy: false, result: null })

  React.useEffect(
    () => syncBus.subscribe((payload) => setRequest({ ...payload })),
    [],
  )

  React.useEffect(() => {
    if (!request) return undefined
    let cancelled = false
    setState({ loading: true, error: null, plan: null, busy: false, result: null })
    loadSyncPlan(request)
      .then((plan) => {
        if (!cancelled) setState({ loading: false, error: null, plan, busy: false, result: null })
      })
      .catch((error) => {
        if (!cancelled) setState({ loading: false, error: error.message, plan: null, busy: false, result: null })
      })
    return () => {
      cancelled = true
    }
  }, [request])

  if (!request) return null

  const close = () => {
    if (state.busy) return
    setRequest(null)
    setState({ loading: false, error: null, plan: null, busy: false, result: null })
  }

  const run = async () => {
    if (state.busy || !state.plan) return
    setState((current) => ({ ...current, busy: true, error: null, result: null }))
    try {
      const result = await applySync(request)
      window.dispatchEvent(new Event('session-manager:refresh'))
      const plan = await loadSyncPlan(request).catch(() => null)
      setState((current) => ({ ...current, busy: false, plan: plan || current.plan, result }))
    } catch (error) {
      setState((current) => ({ ...current, busy: false, error: error.message }))
    }
  }

  const plan = state.plan
  const summary = plan ? plan.summary : null
  const pending = summary ? summary.pending : 0
  const result = state.result
  const failures = result && Array.isArray(result.failures) ? result.failures : []
  const doneParts = []
  if (result) {
    if (result.exported && result.exported.length > 0) doneParts.push(`写入 ${result.exported.length} 个包`)
    if (result.imported && result.imported.length > 0) doneParts.push(`导回 ${result.imported.length} 个会话`)
    if (failures.length > 0) doneParts.push(`${failures.length} 个失败`)
    if (doneParts.length === 0) doneParts.push('没有需要同步的内容')
  }

  return portalToBody(
    h(
      'div',
      { className: 'smt-modal', style: { zIndex: 2147483000 }, onClick: close },
      h(
        'div',
        { className: 'sm-sync-box', onClick: (event) => event.stopPropagation() },
        h('div', { className: 'smt-modal-title' }, `同步「${request.title || '会话'}」`),
        plan ? h('div', { className: 'sm-sync-path', title: plan.scope.dir }, plan.scope.dir) : null,
        state.loading ? h('div', { className: 'sm-sync-note' }, '正在比对本地日志与导出包…') : null,
        state.error ? h('div', { className: 'sm-sync-error' }, state.error) : null,
        summary
          ? h(
              'div',
              { className: 'sm-sync-summary' },
              `一致 ${summary.same} · 本地较新 ${summary.localNewer} · 包较新 ${summary.packageNewer} · 仅本地 ${summary.localOnly} · 仅包 ${summary.packageOnly}${summary.conflict > 0 ? ` · 内容不同 ${summary.conflict}` : ''}`,
            )
          : null,
        plan && plan.entries.length > 0
          ? h('div', { className: 'sm-sync-list' }, ...plan.entries.map(rowElement))
          : plan
            ? h('div', { className: 'sm-sync-note' }, '这个范围里还没有可同步的会话或包。')
            : null,
        result
          ? h(
              'div',
              { className: 'sm-sync-result', 'data-failed': failures.length > 0 ? 'true' : 'false' },
              `已完成：${doneParts.join(' · ')}${failures.length > 0 ? `；第一个失败：${failures[0].title || failures[0].id}：${failures[0].reason}` : ''}`,
            )
          : null,
        h(
          'div',
          { className: 'sm-sync-actions' },
          h('div', { className: 'sm-sync-note' }, '覆盖本地前会把旧日志备份到 SessionsExport/backup；正在查看的会话会被关闭。'),
          h('span', { className: 'sm-spacer' }),
          h(
            'button',
            { className: 'sm-btn', type: 'button', 'data-kind': 'ghost', disabled: state.busy, onClick: close },
            result ? '关闭' : '取消',
          ),
          h(
            'button',
            { className: 'sm-btn', type: 'button', disabled: state.busy || state.loading || !plan || pending === 0, onClick: run },
            state.busy ? '同步中…' : pending === 0 ? '已是最新' : `同步（${pending}）`,
          ),
        ),
      ),
    ),
  )
}
