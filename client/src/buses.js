/**
 * Cross-component buses for actions triggered outside React.
 *
 * Native context-menu `run` callbacks execute outside the React tree, so they
 * send color-picker / folder-menu / confirm requests back to the mounted
 * components through these buses. The buses hang on `globalThis`: when the
 * client plugin is hot-replaced, the old tree and the new menu callbacks still
 * share one channel, otherwise dialogs silently stop opening.
 */

export function makeBus() {
  return {
    listeners: new Set(),
    pending: null,
    send(payload) {
      if (this.listeners.size === 0) {
        this.pending = payload
        return false
      }
      for (const listener of this.listeners) listener(payload)
      return true
    },
    subscribe(listener) {
      this.listeners.add(listener)
      if (this.pending) {
        const pending = this.pending
        this.pending = null
        listener(pending)
      }
      return () => this.listeners.delete(listener)
    },
  }
}

const SHARED_BUS_KEY = '__dshSambanksSessionManagerBuses'
const sharedBuses = (() => {
  const existing = globalThis[SHARED_BUS_KEY]
  const created =
    existing && existing.color && existing.confirm && existing.folder
      ? existing
      : { color: makeBus(), confirm: makeBus(), folder: { run: null } }
  // 热替换时旧单例可能还没有 sync 通道，补一条而不是整份重建。
  if (!created.sync) created.sync = makeBus()
  globalThis[SHARED_BUS_KEY] = created
  return created
})()

export const colorBus = sharedBuses.color
export const confirmBus = sharedBuses.confirm
export const folderMenuBus = sharedBuses.folder
export const syncBus = sharedBuses.sync

/** 正在修复的「跨工作区残节点」，避免重复写。 */
export const repairing = new Set()

/** 当前主视图会话；右键菜单在 React 树外触发，用 ref 取最新值。 */
export const currentSessionRef = { id: '' }

/** 插件 ctx：右键菜单 / 设置页在 React 树外拿不到 props，用它去取客户端服务。 */
export const pluginContext = { ctx: null }

/**
 * 请求确认；万一弹窗宿主不在线（插件刚被替换），退回系统 confirm，
 * 保证「删除」永远不会静默失败。
 */
export function requestConfirm(request) {
  if (confirmBus.send(request)) return
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    if (window.confirm(request.message || request.title || '确认？')) {
      if (typeof request.onOk === 'function') void request.onOk()
    }
  }
}

/** 信息/错误提示也走同一套 DSH 弹窗，不再用系统 alert。 */
export function requestInfo(title, message) {
  if (confirmBus.send({ title, message, cancelLabel: null, confirmLabel: '确定', danger: false })) return
  if (typeof window !== 'undefined' && typeof window.alert === 'function') window.alert(message || title)
}

export const FOLDER_TARGET = 'session-manager.folder'
