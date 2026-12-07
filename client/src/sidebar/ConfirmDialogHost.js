/**
 * 确认/提示弹窗挂在 `shell.overlay`，不依赖侧栏是否挂载：
 * 右键菜单的 run 在 React 树之外触发，弹窗宿主始终在线才不会「点了没反应」。
 */
import { React, h } from '../react.js'
import { confirmBus } from '../buses.js'
import { portalToBody } from '../ui.js'

export function ConfirmDialogHost() {
  const [request, setRequest] = React.useState(null)

  React.useEffect(
    () => confirmBus.subscribe((next) => setRequest({ cancelLabel: '取消', confirmLabel: '确定', ...next })),
    [],
  )

  if (!request) return null
  const close = () => setRequest(null)
  const accept = async () => {
    const current = request
    setRequest(null)
    if (typeof current.onOk === 'function') await current.onOk()
  }

  return portalToBody(
    h(
      'div',
      { className: 'smt-modal', style: { zIndex: 2147483000 }, onClick: close },
      h(
        'div',
        { className: 'smt-modal-box', onClick: (event) => event.stopPropagation() },
        h('div', { className: 'smt-modal-title' }, request.title || '确认'),
        request.message ? h('div', { className: 'smt-modal-text' }, request.message) : null,
        h(
          'div',
          { className: 'smt-modal-actions' },
          request.cancelLabel === null
            ? null
            : h('button', { className: 'sm-btn', type: 'button', onClick: close }, request.cancelLabel || '取消'),
          h(
            'button',
            { className: 'sm-btn', type: 'button', 'data-kind': request.danger ? 'danger' : undefined, onClick: accept },
            request.confirmLabel || '确定',
          ),
        ),
      ),
    ),
  )
}
