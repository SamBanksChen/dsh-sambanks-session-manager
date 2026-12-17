/**
 * dsh-sambanks-session-manager —— 统一的会话管理内核。
 *
 * 组装顺序（自下而上）：
 *   L0 src/kernel         日志编解码 / 头行白名单 / 标记信封 / 种子与 cut / 路径
 *   L1 src/domain         读模型 / 总览 / 轮次投影 / 谱系
 *   L2 src/capabilities   能力注册表 + read / lifecycle / delete / backup / maintenance
 *   L3 src/surfaces       工具面 + GUI 后端（/api/session-manager/*）
 *
 * 只经 Host 服务工作，不 import 任何 DSH 包、不猴补任何服务；删除能力会调用
 * `sessions`/`sessionPersistence` 实例上的运行时方法（见 capabilities/delete.js）。
 */

import { createRegistry } from './src/capabilities/registry.js'
import { readCapabilities } from './src/capabilities/read.js'
import { lifecycleCapabilities } from './src/capabilities/lifecycle.js'
import { deleteCapabilities } from './src/capabilities/delete.js'
import { backupCapabilities } from './src/capabilities/backup.js'
import { importCapabilities } from './src/capabilities/import.js'
import { deepseekCapabilities } from './src/capabilities/deepseek.js'
import { syncCapabilities } from './src/capabilities/sync.js'
import { maintenanceCapabilities } from './src/capabilities/maintenance.js'
import { treeCapabilities } from './src/capabilities/tree.js'
import { rewindCapabilities } from './src/capabilities/rewind.js'
import { rewindTreeCapabilities } from './src/capabilities/rewind-tree.js'
import { imageCapabilities } from './src/capabilities/image-offload.js'
import { registerTools } from './src/surfaces/tools.js'
import { registerRoutes } from './src/surfaces/http.js'

/** 插件名（cordis 行 id 与本字段一致）。 */
export const name = 'dsh-sambanks-session-manager'

/** 依赖在 apply 里按需获取，不声明硬注入。 */
export const inject = []

/** 工具前缀：旧插件已卸载，用 `session_`。 */
const DEFAULT_TOOL_PREFIX = 'session_'

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx 插件上下文
 * @param {{ toolPrefix?: string }} [config] 行配置
 */
export function apply(ctx, config = {}) {
  const registry = createRegistry()
  const capabilities = [
    ...readCapabilities(),
    ...lifecycleCapabilities(),
    ...deleteCapabilities(),
    ...backupCapabilities(),
    ...importCapabilities(),
    ...deepseekCapabilities(),
    ...syncCapabilities(),
    ...maintenanceCapabilities(),
    ...treeCapabilities(),
    ...rewindCapabilities(),
    ...rewindTreeCapabilities(),
    ...imageCapabilities(),
  ]
  for (const capability of capabilities) registry.register(capability)

  const prefix =
    typeof config.toolPrefix === 'string' && config.toolPrefix.length > 0 ? config.toolPrefix : DEFAULT_TOOL_PREFIX

  const mountTools = (scopedCtx) => registerTools(scopedCtx, registry, { prefix })
  if (typeof ctx.inject === 'function') {
    ctx.inject(['tools'], (toolCtx) => mountTools(toolCtx))
    // 路由必须走 inject：冷启动时在 apply 里读一次会静默 404。
    ctx.inject(['webServer'], (webCtx) => webCtx.effect(() => registerRoutes(webCtx, registry), 'session-manager: routes'))
    return
  }
  mountTools(ctx)
}
