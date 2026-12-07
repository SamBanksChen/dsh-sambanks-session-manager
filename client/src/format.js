/** Time and size formatting shared by the settings page and the sidebar tree. */

export function formatTime(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return ''
  const date = new Date(value)
  const pad = (number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatSize(bytes) {
  if (typeof bytes !== 'number' || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Windows 路径比较：忽略大小写、斜杠方向与尾部分隔符。 */
export function sameFsPath(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length === 0 || right.length === 0) return false
  const norm = (value) => value.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase()
  return norm(left) === norm(right)
}

/** 原版行尾的短相对时间：刚刚 / N分钟 / N小时 / N天 / 月日。 */
export function shortTime(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return ''
  const delta = Date.now() - value
  if (delta < 60 * 1000) return '刚刚'
  if (delta < 60 * 60 * 1000) return `${Math.floor(delta / 60000)}分钟`
  if (delta < 24 * 60 * 60 * 1000) return `${Math.floor(delta / 3600000)}小时`
  if (delta < 7 * 24 * 60 * 60 * 1000) return `${Math.floor(delta / 86400000)}天`
  const date = new Date(value)
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

/** 悬停卡片里的长相对时间。 */
export function longTime(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return ''
  const delta = Date.now() - value
  if (delta < 60 * 1000) return '刚刚'
  if (delta < 60 * 60 * 1000) return `${Math.floor(delta / 60000)}分钟前`
  if (delta < 24 * 60 * 60 * 1000) return `${Math.floor(delta / 3600000)}小时前`
  if (delta < 7 * 24 * 60 * 60 * 1000) return `${Math.floor(delta / 86400000)}天前`
  const date = new Date(value)
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
}
