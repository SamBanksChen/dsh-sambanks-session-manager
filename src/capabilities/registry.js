/**
 * 能力注册表（内核 L2）。
 *
 * 一个能力 = 一份输入 schema + 前置检查 + 唯一执行点 + 影响面声明。
 * 三种暴露面（agent 工具 / GUI 后端 / 变更推送）全部从这里派生，
 * 新增能力只加一个文件 + 注册一行，不改内核。
 */

const ID_PATTERN = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9-]*)+$/

/**
 * 创建一个能力注册表。
 * @returns {{
 *   register(capability: object): void,
 *   get(id: string): object | undefined,
 *   list(): object[],
 *   byToolSuffix(suffix: string): object | undefined
 * }}
 */
export function createRegistry() {
  const capabilities = new Map()

  function register(capability) {
    if (!capability || typeof capability !== 'object') throw new Error('能力必须是对象')
    const { id, toolName, description, parameters, run } = capability
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new Error(`能力 id 不合法：${String(id)}`)
    if (typeof toolName !== 'string' || toolName.length === 0) throw new Error(`能力 ${id} 缺少 toolName`)
    if (typeof description !== 'string' || description.length === 0) throw new Error(`能力 ${id} 缺少 description`)
    if (!parameters || typeof parameters !== 'object') throw new Error(`能力 ${id} 缺少 parameters`)
    if (typeof run !== 'function') throw new Error(`能力 ${id} 缺少 run`)
    if (capabilities.has(id)) throw new Error(`能力 ${id} 重复注册`)
    capabilities.set(id, Object.freeze(capability))
  }

  return {
    register,
    get: (id) => capabilities.get(id),
    list: () => [...capabilities.values()],
    byToolSuffix: (suffix) => [...capabilities.values()].find((item) => item.toolName === suffix),
  }
}

/**
 * 统一执行一个能力：先跑 guards，再跑 run。
 * @param {object} capability 能力
 * @param {object} ctx 插件上下文
 * @param {object} args 输入
 * @param {object} [exec] 工具执行上下文
 */
export async function executeCapability(capability, ctx, args, exec) {
  const input = args && typeof args === 'object' ? args : {}
  const guards = Array.isArray(capability.guards) ? capability.guards : []
  for (const guard of guards) {
    const denial = await guard(ctx, input, exec)
    if (denial) throw new Error(typeof denial === 'string' ? denial : `前置检查未通过：${capability.id}`)
  }
  return capability.run(ctx, input, exec)
}
