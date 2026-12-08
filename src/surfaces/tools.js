/**
 * 工具面（L3）：把能力注册成 agent 工具。
 *
 * 工具名 = `toolPrefix + capability.toolName`。并存期默认 `sm_`，避免与
 * `dsh-session-tools` 的同名工具冲突；等旧插件卸载后把前缀切回 `session_`。
 * 同名工具已存在时跳过并告警，不覆盖别人的工具。
 */

import { executeCapability } from '../capabilities/registry.js'
import { jsonOutput } from '../capabilities/shared.js'

const DEFAULT_OUTPUT_SCHEMA = { type: 'object', additionalProperties: true }

/**
 * 注册全部能力为工具。
 * @param {object} scopedCtx 注入了 tools 的上下文
 * @param {ReturnType<typeof import('../capabilities/registry.js').createRegistry>} registry 能力注册表
 * @param {{ prefix: string }} options 选项
 */
export function registerTools(scopedCtx, registry, options) {
  const tools = scopedCtx.tools || (typeof scopedCtx.get === 'function' ? scopedCtx.get('tools') : undefined)
  if (!tools || typeof tools.register !== 'function') {
    scopedCtx.logger?.warn?.('[session-manager] tools 服务不可用，跳过工具注册')
    return
  }
  const prefix = options.prefix

  for (const capability of registry.list()) {
    // 只给 GUI 用的能力（例如按文件选择的导入）不注册为 agent 工具。
    if (capability.agentTool === false) continue
    const name = `${prefix}${capability.toolName}`
    if (taken(tools, name)) {
      scopedCtx.logger?.warn?.(`[session-manager] 工具名 ${name} 已被占用，跳过注册`)
      continue
    }
    const definition = {
      name,
      description: capability.description,
      parameters: capability.parameters,
      output: jsonOutput(capability.outputSchema || DEFAULT_OUTPUT_SCHEMA),
      meta: capability.meta || undefined,
      execute: (args, exec) => executeCapability(capability, scopedCtx, args, exec),
    }
    scopedCtx.effect(() => tools.register(definition), `dsh-sambanks-session-manager: ${name}`)
  }
}

/** 工具名是否已被注册。 */
function taken(tools, name) {
  if (typeof tools.get !== 'function') return false
  try {
    return tools.get(name) !== undefined
  } catch {
    return false
  }
}
