/**
 * dsh-sambanks-session-manager — browser half entry.
 *
 * Source lives under `client/src/`; `build.mjs` bundles it into one artifact
 * because the host loads exactly one script through `window.__ModuleLoader__`.
 *
 * 设置区「会话管理」页 + 接管左侧栏工作区树 + 侧栏会话右键「删除会话」。
 */
import styles from './styles.css'
import { act } from './api.js'
import { ColorDotIcon, IconFolderAdd, IconRefresh } from './ui.js'
import {
  FOLDER_TARGET,
  colorBus,
  currentSessionRef,
  folderMenuBus,
  pluginContext,
  requestConfirm,
  requestInfo,
  syncBus,
} from './buses.js'
import { afterSessionsDeleted } from './sessionView.js'
import { ConfirmDialogHost } from './sidebar/ConfirmDialogHost.js'
import { TreeSidebar } from './sidebar/TreeSidebar.js'
import { SessionManagerSection } from './settings/Section.js'
import { SyncDialogHost } from './sync/SyncDialog.js'
import { RewindAction, RewindDraftHost, RewindFallback } from './rewind/RewindTurnAction.js'

/** Cordis plugin name. */
export const name = 'dsh-sambanks-session-manager'

/** Services this plugin reads. */
export const inject = ['slots', 'contextMenus']

export function apply(ctx) {
  pluginContext.ctx = ctx

  ctx.effect(() => {
    const style = document.createElement('style')
    style.setAttribute('data-session-manager', '1')
    style.textContent = styles
    document.head.appendChild(style)
    return () => style.remove()
  }, 'session-manager: styles')

  ctx.effect(
    () =>
      ctx.slots.register(
        {
          name: 'settings.section',
          id: 'session-manager',
          order: 45,
          label: '会话管理',
          inject: () => ({}),
        },
        SessionManagerSection,
      ),
    'session-manager: settings section',
  )

  // 确认弹窗宿主：挂在全局 overlay，侧栏是否挂载都能弹。
  ctx.effect(
    () =>
      ctx.slots.register(
        { name: 'shell.overlay', id: 'session-manager.confirm', inject: () => ({}) },
        ConfirmDialogHost,
      ),
    'session-manager: confirm host',
  )

  // 同步弹窗宿主：右键菜单在 React 树外触发，必须常驻。
  ctx.effect(
    () =>
      ctx.slots.register(
        { name: 'shell.overlay', id: 'session-manager.sync', inject: () => ({}) },
        SyncDialogHost,
      ),
    'session-manager: sync host',
  )

  // 回溯入口：排在原生助手操作行的分叉按钮之后、用量之前（顺序由 styles.css 调整）。
  ctx.effect(
    () =>
      ctx.slots.inject('conversation.chat.assistant-actions', function* () {
        yield ctx.slots.register(
          {
            name: 'conversation.chat.assistant-actions',
            id: 'session-manager.rewind',
            order: 20,
            inject: () => ({
              openSession: (sessionId) => {
                const uiWorkspace = ctx.get ? ctx.get('uiWorkspace') : undefined
                if (uiWorkspace && typeof uiWorkspace.openSession === 'function') uiWorkspace.openSession(sessionId)
              },
            }),
          },
          RewindAction,
        )
      }),
    'session-manager: rewind action',
  )

  // 新分支打开后，把 Host 返回的原提问填入 DSH 原生输入框（不自动发送）。
  ctx.effect(
    () =>
      ctx.slots.inject('conversation.input.dock', function* () {
        yield ctx.slots.register(
          { name: 'conversation.input.dock', id: 'session-manager.rewind-draft', order: 100, inject: () => ({}) },
          RewindDraftHost,
        )
      }),
    'session-manager: rewind draft',
  )

  // 中断轮次没有 durable messageId，assistant-actions 不会挂载；turnTail
  // 兜底一个回溯入口，正常轮次由 CSS 让位给原生操作行里的主入口。
  ctx.effect(
    () =>
      ctx.slots.inject('conversation.chat.turnTail', function* () {
        yield ctx.slots.register(
          {
            name: 'conversation.chat.turnTail',
            id: 'session-manager.rewind-fallback',
            order: 10,
            inject: () => ({
              openSession: (sessionId) => {
                const uiWorkspace = ctx.get ? ctx.get('uiWorkspace') : undefined
                if (uiWorkspace && typeof uiWorkspace.openSession === 'function') uiWorkspace.openSession(sessionId)
              },
            }),
          },
          RewindFallback,
        )
      }),
    'session-manager: rewind fallback',
  )

  // 菜单图标按 key 注册，文件夹菜单和会话菜单共用。
  ctx.slots.inject('contextMenu.icon', function* () {
    yield ctx.slots.register({ name: 'contextMenu.icon', key: 'sm.color' }, ColorDotIcon)
    yield ctx.slots.register({ name: 'contextMenu.icon', key: 'sm.folder-add' }, IconFolderAdd)
    yield ctx.slots.register({ name: 'contextMenu.icon', key: 'sm.sync' }, IconRefresh)
  })

  // 文件夹菜单：走 DSH 原生菜单弹窗，外观/键盘/聚焦和会话菜单完全一致。
  ctx.effect(
    () =>
      ctx.contextMenus.register({
        id: 'session-manager.folder',
        target: FOLDER_TARGET,
        order: 100,
        resolve: (value) => {
          const runAction = (action) => () => {
            if (typeof folderMenuBus.run === 'function') folderMenuBus.run(action, value)
          }
          return [
            { id: 'new-folder', label: '新建子文件夹', icon: { key: 'sm.folder-add' }, run: runAction('newFolder') },
            {
              id: 'rename',
              label: '重命名',
              icon: { key: 'workspace.rename' },
              run: runAction('rename'),
            },
            { id: 'color', label: '颜色…', icon: { key: 'sm.color' }, run: runAction('color') },
            {
              id: 'sync',
              label: '同步…',
              icon: { key: 'sm.sync' },
              run: () => syncBus.send({ workspaceId: value.workspaceId, nodeId: value.nodeId, title: value.title }),
            },
            {
              id: 'delete',
              label: '删除文件夹',
              icon: { key: 'workspace.delete' },
              danger: true,
              separatorBefore: true,
              run: runAction('delete'),
            },
          ]
        },
      }),
    'session-manager: folder menu',
  )

  // 会话菜单补一行「颜色」：排在复制 ID 之后、归档之前。
  ctx.effect(
    () =>
      ctx.contextMenus.register({
        id: 'session-manager.color',
        target: 'session',
        order: 500,
        resolve: ({ sessionId, displayTitle }) => [
          {
            id: 'color',
            label: '颜色…',
            icon: { key: 'sm.color' },
            run: () => colorBus.send({ kind: 'session', sessionId, title: displayTitle }),
          },
        ],
      }),
    'session-manager: session color menu',
  )

  // 会话菜单「同步…」：只同步这一个会话（含它的子智能体日志）。
  ctx.effect(
    () =>
      ctx.contextMenus.register({
        id: 'session-manager.sync',
        target: 'session',
        order: 550,
        resolve: ({ sessionId, displayTitle }) => [
          {
            id: 'sync',
            label: '同步…',
            icon: { key: 'sm.sync' },
            run: () => syncBus.send({ sessionId, title: displayTitle || sessionId }),
          },
        ],
      }),
    'session-manager: session sync menu',
  )

  // 删除会话排在归档之后（afterContent footer）。确认用 DSH 风格弹窗；
  // 失败走系统 alert，保证任何异常都不会静默。
  ctx.effect(
    () =>
      ctx.contextMenus.register({
        id: 'session-manager.delete',
        target: 'session',
        order: 700,
        resolve: ({ sessionId, displayTitle }) => [
          {
            id: 'delete',
            label: '删除会话',
            icon: { key: 'workspace.delete' },
            danger: true,
            afterContent: true,
            run: () => {
              const title = displayTitle || sessionId
              const deletingCurrent = sessionId === currentSessionRef.id
              requestConfirm({
                title: '删除会话',
                message: `确定删除「${title}」？删除会移除日志文件，不可撤销；SessionsExport 里的同步包会保留。${deletingCurrent ? '这是当前正在查看的会话，删除后会退回上一个会话。' : ''}`,
                confirmLabel: '删除',
                danger: true,
                onOk: async () => {
                  try {
                    const result = await act('delete', [sessionId], false)
                    const failures = result && Array.isArray(result.failures) ? result.failures : []
                    if (failures.length > 0) throw new Error(failures[0].reason || '删除失败')
                    const deleted = result && Array.isArray(result.deleted) ? result.deleted : []
                    if (deleted.length === 0) throw new Error('没有可删除的会话记录')
                    // DSH 不会自己关掉已打开的会话视图；删的是当前这个就切到别的会话，
                    // 否则标题会退化成 id（并且列表里可能残留一行）。
                    await afterSessionsDeleted(
                      deleted.map((item) => item && item.id).filter(Boolean),
                      { wasCurrent: deletingCurrent },
                    )
                    window.dispatchEvent(new Event('session-manager:refresh'))
                  } catch (error) {
                    const reason = error && error.message ? error.message : String(error)
                    requestInfo('删除失败', reason)
                  }
                },
              })
            },
          },
        ],
      }),
    'session-manager: session delete menu',
  )

  // 接管左侧栏的「工作区/会话浏览区」：品牌、底栏、设置入口、面板图标、新会话行都在别的座位，不受影响。
  ctx.effect(
    () =>
      ctx.slots.register(
        {
          name: 'sidebar.workspaces',
          priority: -1,
          inject: () => ({
            openSession: (sessionId) => {
              const uiWorkspace = ctx.get ? ctx.get('uiWorkspace') : undefined
              if (uiWorkspace && typeof uiWorkspace.openSession === 'function') uiWorkspace.openSession(sessionId)
            },
            startSession: (workspaceId) => {
              const uiWorkspace = ctx.get ? ctx.get('uiWorkspace') : undefined
              if (!uiWorkspace || typeof uiWorkspace.startSession !== 'function') return
              if (workspaceId) uiWorkspace.startSession(workspaceId)
              else uiWorkspace.startSession()
            },
            openSessionMenu: (sessionId, title, point) => {
              const menus = ctx.get ? ctx.get('contextMenus') : undefined
              if (!menus || typeof menus.open !== 'function') return
              menus.open({ kind: 'session', value: { sessionId, displayTitle: title } }, point)
            },
            closeContextMenus: () => {
              const menus = ctx.get ? ctx.get('contextMenus') : undefined
              if (menus && typeof menus.close === 'function') menus.close()
            },
            openFolderMenu: (value, point) => {
              const menus = ctx.get ? ctx.get('contextMenus') : undefined
              if (!menus || typeof menus.open !== 'function') return
              menus.open({ kind: FOLDER_TARGET, value }, point)
            },
            notifyToast: (text) => {
              const menus = ctx.get ? ctx.get('contextMenus') : undefined
              if (menus && typeof menus.notify === 'function') menus.notify(text)
            },
            renameWorkspace: (workspaceId, title) => {
              const workspaces = ctx.get ? ctx.get('workspaces') : undefined
              return workspaces && typeof workspaces.rename === 'function'
                ? workspaces.rename(workspaceId, title)
                : Promise.reject(new Error('workspaces 服务不可用'))
            },
            deleteWorkspace: (workspaceId) => {
              const workspaces = ctx.get ? ctx.get('workspaces') : undefined
              return workspaces && typeof workspaces.delete === 'function'
                ? workspaces.delete(workspaceId)
                : Promise.reject(new Error('workspaces 服务不可用'))
            },
            moveWorkspace: async (workspaceId, beforeWorkspaceId) => {
              const workspaces = ctx.get ? ctx.get('workspaces') : undefined
              if (!workspaces || typeof workspaces.insertBefore !== 'function') throw new Error('workspaces 服务不可用')
              await workspaces.insertBefore(workspaceId, beforeWorkspaceId || undefined)
            },
            pickWorkspace: async () => {
              const uiWorkspace = ctx.get ? ctx.get('uiWorkspace') : undefined
              const workspaces = ctx.get ? ctx.get('workspaces') : undefined
              if (!uiWorkspace || typeof uiWorkspace.pickDirectory !== 'function') throw new Error('目录选择器不可用')
              if (!workspaces || typeof workspaces.create !== 'function') throw new Error('workspaces 服务不可用')
              const path = await uiWorkspace.pickDirectory()
              if (!path) return null
              await workspaces.create({ path })
              return path
            },
          }),
        },
        TreeSidebar,
      ),
    'session-manager: sidebar tree',
  )
}
