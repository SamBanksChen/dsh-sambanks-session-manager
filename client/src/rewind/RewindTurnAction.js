/**
 * 回溯入口。
 *
 * 主入口挂在 `conversation.chat.assistant-actions`，排在原生「分叉」之后；
 * 中断轮次没有 durable messageId，assistant-actions 不会挂载，因此在
 * `conversation.chat.turnTail` 兜底一个按轮次回溯的按钮。正常轮次由 CSS
 * 让位给主入口，避免重复。
 *
 * 点击后只确认，Host 建好新分支并返回 draftText，这里把草稿交给
 * `RewindDraftHost`，由它调用 DSH 公开的 `inputActions.setDraft` 填进原生输入框。
 */
import { React, h } from '../react.js'
import { act, loadRewindOptions } from '../api.js'
import { requestConfirm, requestInfo } from '../buses.js'
import { queueRewindDraft, takeRewindDraft } from './pending.js'

const messageOf = (error) => (error && error.message ? error.message : String(error))

function focusComposer() {
  if (typeof document === 'undefined') return
  const editors = [...document.querySelectorAll('[contenteditable="true"]')]
    .filter((element) => element instanceof HTMLElement && element.offsetParent !== null)
  const editor = editors.at(-1)
  if (!editor) return
  try {
    editor.focus()
    const selection = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    selection?.removeAllRanges()
    selection?.addRange(range)
  } catch {
    // 聚焦失败不影响草稿已经填入。
  }
}

function RewindIcon() {
  return h(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: 17,
      height: 17,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    h('path', { d: 'M9 14 4 9l5-5' }),
    h('path', { d: 'M4 9h9a6 6 0 0 1 0 12h-3' }),
  )
}

async function startRewind({ sessionId, messageId, turn, openSession, setBusy }) {
  setBusy(true)
  let data
  try {
    data = await loadRewindOptions(sessionId, Number.isInteger(turn) ? turn : null, messageId)
  } catch (error) {
    requestInfo('回溯失败', messageOf(error))
    setBusy(false)
    return
  }
  setBusy(false)

  const hasAttachments = data.hasAttachments === true
  const hasChildren = Number.isInteger(data.hasChildren) && data.hasChildren > 0
  if (hasAttachments && !data.prompt) {
    requestInfo('无法回溯', '这条消息只有附件，没有可编辑文本；请到原生输入框重新发送。')
    return
  }
  const mode = data.isLatest === true && !hasAttachments ? 'replace' : 'fork'
  const lines = []
  if (mode === 'replace') {
    lines.push(`将删除第 ${data.targetTurn} 轮及之后的提问与回复（共 ${data.removedTurns || 1} 轮），源会话内容会先留在内存里，失败时按原样写回。`)
  } else {
    lines.push(`将保留源会话，从第 ${data.targetTurn} 轮之前新建分支。`)
  }
  if (data.isLatest !== true) lines.push('这是更早的轮次，默认使用分叉。')
  if (hasChildren) lines.push(`源会话还有 ${data.hasChildren} 个旧分支；删除源会话不会删除它们。`)
  if (hasAttachments) lines.push('这条消息带附件；分支只保留文本，请在输入框重新添加附件。')
  lines.push('确认后会打开新分支，原提问填入 DSH 输入框，不会自动发送；工作区文件不会回滚。')

  requestConfirm({
    title: `回溯第 ${data.targetTurn} 轮`,
    message: lines.join('\n'),
    confirmLabel: mode === 'replace' ? '回溯并删除' : '创建分叉',
    danger: mode === 'replace',
    onOk: async () => {
      setBusy(true)
      try {
        const body = { mode, defer: true }
        if (typeof messageId === 'string' && messageId.length > 0) body.messageId = messageId
        else if (Number.isInteger(turn)) body.turn = turn
        const result = await act('rewind', [sessionId], body)
        queueRewindDraft(result.sessionId, result.draftText || data.prompt || '')
        if (typeof openSession === 'function') openSession(result.sessionId)
        window.dispatchEvent(new Event('session-manager:refresh'))
      } catch (error) {
        requestInfo('回溯失败', messageOf(error))
        setBusy(false)
      }
    },
  })
}

/**
 * 原生助手操作行入口；只有 durable assistant message 才有 messageId。
 */
export function RewindAction({ messageId, sessionId, openSession }) {
  const [busy, setBusy] = React.useState(false)
  if (!sessionId || !messageId) return null

  return h(
    'button',
    {
      type: 'button',
      className: 'sm-rewind-action',
      title: '回溯到这一轮之前',
      'aria-label': '回溯',
      disabled: busy,
      onClick: () => { void startRewind({ sessionId, messageId, openSession, setBusy }) },
    },
    h(RewindIcon),
  )
}

/**
 * 中断轮次兜底：assistant-actions 没有 messageId，只能按 turn 回溯。
 * 正常轮次由 styles.css 隐藏这一行，保留原生操作行里的主入口。
 */
export function RewindFallback({ turn, sessionId, openSession }) {
  const [busy, setBusy] = React.useState(false)
  const targetTurn = turn && Number.isInteger(turn.turn) ? turn.turn : null
  if (!sessionId || targetTurn === null) return null

  return h(
    'div',
    { className: 'sm-rewind-fallback-row' },
    h(
      'button',
      {
        type: 'button',
        className: 'sm-rewind-fallback',
        title: '回溯到这一轮之前',
        'aria-label': `回溯第 ${targetTurn} 轮`,
        disabled: busy,
        onClick: () => { void startRewind({ sessionId, turn: targetTurn, openSession, setBusy }) },
      },
      h(RewindIcon),
      h('span', null, '回溯这一轮'),
    ),
  )
}

/**
 * 新分支挂载后，把队列里的草稿填入原生输入框。不渲染任何界面。
 */
export function RewindDraftHost({ sessionId, inputActions }) {
  const applied = React.useRef('')
  React.useEffect(() => {
    if (!sessionId || applied.current === sessionId) return undefined
    const entry = takeRewindDraft(sessionId)
    if (!entry) return undefined
    applied.current = sessionId
    let cancelled = false
    try {
      if (inputActions && typeof inputActions.setDraft === 'function') inputActions.setDraft(entry.text)
    } catch {
      // 填不进去就留给用户手动粘贴；Host 已经把文本返回给调用方。
    }
    const timer = setTimeout(() => {
      if (!cancelled) focusComposer()
    }, 80)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [sessionId, inputActions])
  return null
}
