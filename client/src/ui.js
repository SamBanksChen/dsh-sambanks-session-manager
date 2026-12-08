/**
 * UI pieces shared by both surfaces.
 *
 * Icons and the Menu/Tooltip/HoverCard/StateDot primitives come from
 * `@deepseek-ai/dsh-client-ui-primitives`, so the sidebar matches the native
 * one. When the primitives package is unavailable every icon falls back to a
 * visible box instead of rendering blank.
 */
import { ReactDOM, h } from './react.js'
import { hostRequire } from './host.js'

export const UI = hostRequire('@deepseek-ai/dsh-client-ui-primitives') || {}

/** 弹窗一律挂到 body：不受侧栏/overlay 的层叠上下文限制，保证在最上面。 */
export function portalToBody(node) {
  if (ReactDOM && typeof ReactDOM.createPortal === 'function' && typeof document !== 'undefined') {
    return ReactDOM.createPortal(node, document.body)
  }
  return node
}

export function FallbackGlyph(props) {
  const size = props && props.size ? props.size : 14
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
    h('rect', { x: 3, y: 3, width: 10, height: 10, rx: 2, stroke: 'currentColor', strokeWidth: 1.2 }),
  )
}

const glyph = (name) => (typeof UI[name] === 'function' ? UI[name] : FallbackGlyph)
export const IconFolderClose = glyph('IconFolderCloseRegular')
export const IconFolderOpen = glyph('IconFolderOpenRegular')
export const IconArrow = glyph('IconTriangleRightFillRegular')
export const IconNewChat = glyph('IconNewChatOutlineRegular')
export const IconEllipsis = glyph('IconEllipsisOutlineRegular')
export const IconSliders = glyph('IconSlidersTwoOutlineRegular')
export const IconProjectAdd = glyph('IconProjectAddOutlineRegular')
export const IconArchive = glyph('IconArchiveOutlineRegular')
export const IconUnarchive = glyph('IconUnarchiveOutlineRegular')
export const IconArchiveOff = glyph('IconArchiveOffOutlineRegular')
export const IconQueue = glyph('IconQueueOutlineRegular')
export const IconRefresh = glyph('IconRefreshOutlineRegular')
export const IconClock = glyph('IconClockOutlineRegular')
export const IconChevronsUpDown = glyph('IconChevronsUpDownOutlineRegular')
export const IconFolderAdd = glyph('IconProjectAddOutlineRegular')
export const IconEdit = glyph('IconEditOutlineRegular')
export const IconTrash = glyph('IconTrashOutlineRegular')
export const StateDot = typeof UI.StateDot === 'function' ? UI.StateDot : null
export const HoverCard = typeof UI.HoverCard === 'function' ? UI.HoverCard : null
export const MenuUi = typeof UI.Menu === 'function' ? UI.Menu : null
export const TooltipUi = typeof UI.Tooltip === 'function' ? UI.Tooltip : null

/** 会话行图标：原版没有，但和文件夹图标同宽，树才对得齐。 */
export function SessionIcon(props) {
  const size = props && props.size ? props.size : 16
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
    h('path', {
      d: 'M3.4 3.6h9.2a1.1 1.1 0 0 1 1.1 1.1v5a1.1 1.1 0 0 1-1.1 1.1H7.6L5 13.1v-2.3H3.4a1.1 1.1 0 0 1-1.1-1.1v-5a1.1 1.1 0 0 1 1.1-1.1Z',
      stroke: 'currentColor',
      strokeWidth: 1.2,
      strokeLinejoin: 'round',
    }),
  )
}

/** 颜色板：文件夹/会话共用（24 色）；归档行永远不涂色。 */
export const COLOR_PALETTE = [
  { label: '海蓝', value: '#3e8bff' },
  { label: '靛蓝', value: '#5b5bd6' },
  { label: '紫罗兰', value: '#8e4ec6' },
  { label: '桃粉', value: '#e93d82' },
  { label: '珊瑚红', value: '#f2555a' },
  { label: '琥珀橙', value: '#f79009' },
  { label: '柠檬黄', value: '#f5d90a' },
  { label: '青柠', value: '#b6e05a' },
  { label: '森林绿', value: '#3fa45b' },
  { label: '松石青', value: '#12a594' },
  { label: '咖啡棕', value: '#a18072' },
  { label: '石板灰', value: '#8b8d98' },
  { label: '天蓝', value: '#38bdf8' },
  { label: '青碧', value: '#2dd4bf' },
  { label: '草绿', value: '#84cc16' },
  { label: '橄榄', value: '#a3a635' },
  { label: '沙金', value: '#d4a72c' },
  { label: '砖红', value: '#c2410c' },
  { label: '玫红', value: '#f43f5e' },
  { label: '藕紫', value: '#c084fc' },
  { label: '深紫', value: '#7c3aed' },
  { label: '石墨', value: '#4b5563' },
  { label: '雾灰', value: '#9ca3af' },
  { label: '奶油', value: '#fde68a' },
]

export function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

/** 菜单图标：三颗色点，和原生菜单其它图标同样大小。 */
export function ColorDotIcon() {
  return h(
    'svg',
    { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
    h('circle', { cx: 8, cy: 4.9, r: 2.2, fill: '#f2555a' }),
    h('circle', { cx: 4.9, cy: 9.8, r: 2.2, fill: '#3fa45b' }),
    h('circle', { cx: 11.1, cy: 9.8, r: 2.2, fill: '#3e8bff' }),
  )
}
