/**
 * 删除会话之后让客户端跟上。
 *
 * 背景：DSH 的会话列表在客户端是一份投影（`sessions.list`）。host 侧删掉日志后，
 * 客户端只在收到 `api-session/removed` 时把这行标成 removed，**已经打开的会话视图不会自己关**，
 * 标题因此退化成 id。所以删完要主动做两件事：
 *   1. `sessions.refresh()` 重拉列表，把已删的行清掉；
 *   2. 若删的是当前正在看的会话，把视图切到另一个还存在的会话（没有就留在原地）。
 */
import { pluginContext } from './buses.js'

/**
 * @param {string[]} ids 刚删掉的会话 id
 * @param {{ wasCurrent?: boolean }} [options] wasCurrent=true 表示删的是当前正在看的那个会话
 * @returns {Promise<void>}
 */
export async function afterSessionsDeleted(ids, options = {}) {
  const ctx = pluginContext.ctx
  const wanted = (Array.isArray(ids) ? ids : [ids]).map((id) => String(id || '')).filter(Boolean)
  if (!ctx || wanted.length === 0 || typeof ctx.get !== 'function') return

  const sessions = ctx.get('sessions')
  let remaining = []
  try {
    if (sessions && typeof sessions.refresh === 'function') await sessions.refresh()
    const snapshot = sessions && sessions.list && typeof sessions.list.getSnapshot === 'function'
      ? sessions.list.getSnapshot()
      : null
    if (snapshot && Array.isArray(snapshot.ids)) remaining = snapshot.ids.slice()
  } catch {
    // 列表刷新失败不影响删除结果；下面最多是不切视图。
  }

  if (options.wasCurrent !== true) return
  const next = remaining.find((id) => !wanted.includes(id))
  if (!next) return
  const uiWorkspace = ctx.get('uiWorkspace')
  try {
    if (uiWorkspace && typeof uiWorkspace.openSession === 'function') uiWorkspace.openSession(next)
  } catch {
    // 导航失败就交给用户手动点别的会话。
  }
}
