/**
 * 能力层共用的小工具。
 */

import { optionalService } from '../domain/index.js'

/** 调用方会话的工作目录：头行 cwd → workingDirectory 默认值 → 进程目录。 */
export function callerCwd(ctx, exec) {
  const header = exec && exec.agent && exec.agent.session ? exec.agent.session.header : undefined
  if (header && typeof header.cwd === 'string' && header.cwd.length > 0) return header.cwd
  const workingDirectory = optionalService(ctx, 'workingDirectory')
  if (workingDirectory && typeof workingDirectory.defaultDirectory === 'string' && workingDirectory.defaultDirectory.length > 0) {
    return workingDirectory.defaultDirectory
  }
  return process.cwd()
}

/** 工具输出的统一渲染：JSON 文本，超长截断。 */
export function jsonOutput(schema, renderLimit = 60000) {
  return {
    schema,
    render(_args, value) {
      const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
      const clipped = text.length > renderLimit ? `${text.slice(0, renderLimit)}\n…（输出已截断）` : text
      return [{ type: 'text', text: clipped }]
    },
  }
}
