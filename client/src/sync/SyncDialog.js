/**
 * 会话树右键「同步…」弹窗。
 *
 * 口径：一次同步只有一个默认方向；自动判断只定默认行为，单个会话/包与整体方向不符由用户改。
 * 动作列固定：第一列写包（仅包项为删包——删除是写包的一种特定形式），第二列导回。
 * 每张卡片整块涂成方向色，点一下换到反方向；顶部「全部」的两个按钮与行内两列上下对齐。
 * 与默认方向相反的项，点同步时要再点一次确认。
 * 数据走 `/api/session-manager/sync-*`，挂在 `shell.overlay`。
 */
import { React, h } from '../react.js'
import { applySync, loadSyncPlan } from '../api.js'
import { formatTime } from '../format.js'
import { syncBus } from '../buses.js'
import { portalToBody } from '../ui.js'

const DIRECTION_LABEL = {
  export: '写包',
  import: '导回',
  mixed: '混合（按每项自己走）',
  none: '没有要同步的内容',
}

const ACTION_LABEL = { export: '写包', import: '导回', 'drop-package': '删包', skip: '一致' }

const ACTION_TONE = { export: 'export', import: 'import', 'drop-package': 'drop', skip: 'ok' }

// 列顺序固定：第一列写包（仅包项为删包），第二列导回；不随默认方向重排。
const BULK_ORDER = ['export', 'import']

function shortClock(ms) {
  const text = formatTime(ms)
  return text ? text.slice(5) : ''
}

/** 显示真实内容时间（忽略文件 mtime 与恢复标记）；没有内容时间时退回 mtime。 */
function contentClock(side) {
  if (!side) return 0
  return Number.isFinite(side.contentTimeMs) && side.contentTimeMs > 0 ? side.contentTimeMs : side.mtimeMs
}

function timeLine(item) {
  const local = item.local ? shortClock(contentClock(item.local)) || '内存中' : '无'
  const pkg = item.package ? shortClock(contentClock(item.package)) || '—' : '无'
  return `本地 ${local} · 包 ${pkg}`
}

function childNote(entry) {
  const count = Array.isArray(entry.children) ? entry.children.length : 0
  return count > 0 ? ` · ${count} 个子会话跟随` : ''
}

function choiceChips(item, current, busy, onPick) {
  return h(
    'span',
    { className: 'sm-sync-chips' },
    ...item.actions.map((option) =>
      h(
        'button',
        {
          key: option.action,
          type: 'button',
          className: 'sm-sync-chip',
          'data-tone': option.tone,
          'data-active': current === option.action ? 'true' : 'false',
          'data-noop': option.noop === true ? 'true' : 'false',
          title: option.noop === true ? '包里没有这个会话，选了也不会执行' : option.action,
          disabled: busy === true,
          onClick: (event) => {
            event.stopPropagation()
            onPick(item, option.action)
          },
        },
        option.label,
      ),
    ),
  )
}

function actionCard(entry, action, cardTone, busy, onPick) {
  const options = Array.isArray(entry.actions) ? entry.actions : []
  const decision = options.length > 1
  const flip = () => {
    if (!decision || busy) return
    const other = options.find((option) => option.action !== action)
    if (other) onPick(entry, other.action)
  }
  return h(
    'div',
    {
      className: 'sm-sync-card',
      key: entry.sessionId,
      'data-tone': cardTone,
      'data-clickable': decision ? 'true' : 'false',
      onClick: flip,
      title: decision ? '点一行换方向' : undefined,
    },
    h(
      'div',
      { className: 'sm-sync-card-main' },
      h('span', { className: 'sm-sync-card-title' }, entry.title || entry.sessionId),
      h('span', { className: 'sm-sync-card-meta' }, timeLine(entry) + childNote(entry)),
      decision
        ? choiceChips(entry, action, busy, onPick)
        : h('span', { className: 'sm-sync-chip', 'data-tone': ACTION_TONE[action] || 'ok', 'data-active': 'true' }, ACTION_LABEL[action] || action),
    ),
  )
}

/** 父会话一致时，才把子会话逐条列出来（否则它们跟着父会话走）。 */
function childRows(entry, overrides, busy, onPick) {
  const children = Array.isArray(entry.children) ? entry.children : []
  const list = entry.status === 'same' && children.length > 0 ? children.filter((child) => child.status !== 'same') : []
  if (list.length === 0) return null
  return h(
    'div',
    { className: 'sm-sync-child-list' },
    ...list.map((child) =>
      h(
        'div',
        { className: 'sm-sync-card sm-sync-card-child', key: child.sessionId, 'data-tone': ACTION_TONE[child.action] || 'ok' },
        h(
          'div',
          { className: 'sm-sync-card-main' },
          h('span', { className: 'sm-sync-card-title' }, h('span', { className: 'sm-sync-child-mark' }, '↳'), child.title || child.sessionId),
          h('span', { className: 'sm-sync-card-meta' }, timeLine(child)),
          Array.isArray(child.actions) && child.actions.length > 1
            ? choiceChips(child, overrides[child.sessionId] || child.action, busy, onPick)
            : h('span', { className: 'sm-sync-chip', 'data-tone': ACTION_TONE[child.action] || 'ok', 'data-active': 'true' }, ACTION_LABEL[child.action] || '一致'),
        ),
      ),
    ),
  )
}

export function SyncDialogHost() {
  const [request, setRequest] = React.useState(null)
  const [state, setState] = React.useState({ loading: false, error: null, plan: null, busy: false, result: null })
  const [overrides, setOverrides] = React.useState({})
  const [armed, setArmed] = React.useState(false)

  React.useEffect(() => syncBus.subscribe((payload) => setRequest({ ...payload })), [])

  React.useEffect(() => {
    if (!request) return undefined
    let cancelled = false
    setState({ loading: true, error: null, plan: null, busy: false, result: null })
    setOverrides({})
    setArmed(false)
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
    setOverrides({})
    setArmed(false)
    setState({ loading: false, error: null, plan: null, busy: false, result: null })
  }

  const plan = state.plan
  const rows = plan ? plan.entries || [] : []
  const direction = plan && plan.summary ? plan.summary.direction : 'none'
  const cardTone = direction === 'import' ? 'import' : direction === 'export' ? 'export' : ''
  const toneOf = (item, action) => (item.status === 'same' ? 'ok' : cardTone || ACTION_TONE[action] || 'ok')
  const actionOf = (item) => {
    const wanted = overrides[item.sessionId]
    const options = Array.isArray(item.actions) ? item.actions : []
    if (typeof wanted === 'string' && options.some((option) => option.action === wanted)) return wanted
    return item.action || 'skip'
  }
  /** 默认动作由计划单独给出（动作列顺序固定，不能用第一项判断）。 */
  const defaultOf = (item) => (typeof item.defaultAction === 'string' ? item.defaultAction : 'skip')
  /** 选中 noop 的项显示上算选中，但执行时等于不动。 */
  const effectiveOf = (item) => {
    const action = actionOf(item)
    const option = (Array.isArray(item.actions) ? item.actions : []).find((entry) => entry.action === action)
    return option && option.noop === true ? 'skip' : action
  }
  const reversed = rows.filter((entry) => effectiveOf(entry) !== 'skip' && actionOf(entry) !== defaultOf(entry))
  const pending = rows.filter((entry) => effectiveOf(entry) !== 'skip').length

  const pick = (item, action) => {
    if (state.busy) return
    const option = (Array.isArray(item.actions) ? item.actions : []).find((entry) => entry.action === action)
    if (!option) return
    setArmed(false)
    setOverrides((current) => ({ ...current, [item.sessionId]: action }))
  }

  /** 全部按同一方向：写包方向下仅包项就是删包（和单行默认一致），仅本地那种没东西可导回的项不动。 */
  const setAll = (directionWanted) => {
    if (state.busy) return
    setArmed(false)
    setOverrides((current) => {
      const next = { ...current }
      for (const entry of rows) {
        const options = Array.isArray(entry.actions) ? entry.actions : []
        const target = directionWanted === 'import' ? 'import' : entry.status === 'package-only' ? 'drop-package' : 'export'
        const can = options.some((option) => option.action === target)
        if (can) next[entry.sessionId] = target
      }
      return next
    })
  }

  const run = async () => {
    if (state.busy || !plan || pending === 0) return
    // 反向项：先点一次只是亮红字，再点一次才真执行。
    if (reversed.length > 0 && !armed) {
      setArmed(true)
      return
    }
    setArmed(false)
    setState((current) => ({ ...current, busy: true, error: null, result: null }))
    try {
      const result = await applySync(request, overrides)
      window.dispatchEvent(new Event('session-manager:refresh'))
      const next = await loadSyncPlan(request).catch(() => null)
      setOverrides({})
      setState((current) => ({ ...current, busy: false, plan: next || current.plan, result }))
    } catch (error) {
      setState((current) => ({ ...current, busy: false, error: error.message }))
    }
  }

  const result = state.result
  const failures = result && Array.isArray(result.failures) ? result.failures : []
  const doneParts = []
  if (result) {
    if (result.exported && result.exported.length > 0) doneParts.push(`写包 ${result.exported.length}`)
    if (result.imported && result.imported.length > 0) doneParts.push(`导回 ${result.imported.length}`)
    if (result.deletedPackages && result.deletedPackages.length > 0) doneParts.push(`删包 ${result.deletedPackages.length}`)
    if (failures.length > 0) doneParts.push(`${failures.length} 个失败`)
    if (doneParts.length === 0) doneParts.push('没有需要同步的内容')
  }

  const buttonLabel = state.busy
    ? '同步中…'
    : pending === 0
      ? '已是最新'
      : reversed.length > 0 && !armed
        ? `同步（${pending} 项）`
        : reversed.length > 0
          ? `确认反向同步（${pending} 项）`
          : `同步（${pending} 项）`

  return portalToBody(
    h(
      'div',
      { className: 'smt-modal', style: { zIndex: 2147483000 }, onClick: close },
      h(
        'div',
        { className: 'sm-sync-box', onClick: (event) => event.stopPropagation() },
        h(
          'div',
          { className: 'sm-sync-top' },
          h('div', { className: 'smt-modal-title' }, `同步「${request.title || '会话'}」`),
          h('div', { className: 'sm-sync-path', title: plan ? plan.scope.dir : '' }, plan ? plan.scope.dir : ''),
        ),
        plan
          ? h(
              'div',
              { className: 'sm-sync-bar' },
              h('span', { className: 'sm-sync-dir' }, '方向 ', h('strong', null, DIRECTION_LABEL[direction] || direction)),
              h('span', { className: 'sm-sync-spacer' }),
              h(
                'span',
                { className: 'sm-sync-bulk' },
                h('span', { className: 'sm-sync-note' }, '全部'),
                h(
                  'span',
                  { className: 'sm-sync-chips' },
                  ...BULK_ORDER.map((action) =>
                    h(
                      'button',
                      {
                        key: action,
                        className: 'sm-sync-chip',
                        type: 'button',
                        'data-tone': ACTION_TONE[action],
                        disabled: state.busy,
                        onClick: () => setAll(action),
                      },
                      ACTION_LABEL[action],
                    ),
                  ),
                ),
              ),
            )
          : null,
        reversed.length > 0
          ? h(
              'div',
              { className: 'sm-sync-warn' },
              `${reversed.length} 项与判断方向相反${armed ? '，再点一次「确认反向同步」执行' : '，执行前需要再确认一次'}`,
            )
          : null,
        state.loading ? h('div', { className: 'sm-sync-note' }, '正在比对本地日志与导出包…') : null,
        state.error ? h('div', { className: 'sm-sync-error' }, state.error) : null,
        plan && rows.length > 0
          ? h(
              'div',
              { className: 'sm-sync-list' },
              ...rows.map((entry) =>
                h(
                  'div',
                  { className: 'sm-sync-entry', key: entry.sessionId },
                  actionCard(entry, actionOf(entry), toneOf(entry, actionOf(entry)), state.busy, pick),
                  childRows(entry, overrides, state.busy, pick),
                ),
              ),
            )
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
          h('span', { className: 'sm-sync-spacer' }),
          h('button', { className: 'sm-btn', type: 'button', 'data-kind': 'ghost', disabled: state.busy, onClick: close }, result ? '关闭' : '取消'),
          h(
            'button',
            {
              className: 'sm-btn',
              type: 'button',
              'data-kind': reversed.length > 0 && armed ? 'danger' : undefined,
              disabled: state.busy || state.loading || !plan || pending === 0,
              onClick: run,
            },
            buttonLabel,
          ),
        ),
      ),
    ),
  )
}
