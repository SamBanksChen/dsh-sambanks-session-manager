/**
 * GUI 后端（L3）：`/api/session-manager/*` JSON 路由。
 *
 * 自建包不走 typert Remote 生成，直接落 HTTP；所有处理都复用能力层，
 * 保证「工具能做的，界面也能做，且前置检查完全一致」。
 *
 * 安全：仅接受本机回环、同源、且带自定义头的请求（与浏览器同源 fetch 一致）。
 */

import { mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { executeCapability } from '../capabilities/registry.js'

const TRUST_HEADER = 'x-session-manager'
const PATH_OVERVIEW = '/api/session-manager/overview'
const PATH_PREVIEW = '/api/session-manager/preview'
const PATH_ACTION = '/api/session-manager/action'
const PATH_EXPORT = '/api/session-manager/export'
const PATH_TREE = '/api/session-manager/tree'
const PATH_TURN_TREE = '/api/session-manager/turn-tree'
const PATH_REWIND_OPTIONS = '/api/session-manager/rewind-options'
const PATH_IMPORT = '/api/session-manager/import-upload'
const PATH_DEEPSEEK_UPLOAD = '/api/session-manager/deepseek-upload'
const PATH_SYNC_PLAN = '/api/session-manager/sync-plan'
const PATH_SYNC_APPLY = '/api/session-manager/sync-apply'
const MAX_BODY = 64 * 1024
const MAX_UPLOAD = 128 * 1024 * 1024
const DEEPSEEK_TEMP_ROOT = join(tmpdir(), 'session-manager-deepseek')

/**
 * 注册路由。
 * @param {object} webCtx 注入了 webServer 的上下文
 * @param {ReturnType<typeof import('../capabilities/registry.js').createRegistry>} registry 能力注册表
 * @returns {() => void} 释放函数
 */
export function registerRoutes(webCtx, registry) {
  const server = webCtx.webServer
  if (!server || typeof server.register !== 'function') return () => {}

  const disposers = [
    server.register({ kind: 'exact', path: PATH_OVERVIEW, handler: handleOverview(webCtx, registry) }),
    server.register({ kind: 'exact', path: PATH_PREVIEW, handler: handlePreview(webCtx, registry) }),
    server.register({ kind: 'exact', path: PATH_ACTION, handler: handleAction(webCtx, registry) }),
    server.register({ kind: 'exact', path: PATH_EXPORT, handler: handleExport(webCtx, registry) }),
    server.register({ kind: 'exact', path: PATH_TREE, handler: handleTree(webCtx, registry) }),
    server.register({ kind: 'exact', path: PATH_TURN_TREE, handler: handleTurnTree(webCtx, registry) }),
    server.register({ kind: 'exact', path: PATH_REWIND_OPTIONS, handler: handleRewindOptions(webCtx, registry) }),
    server.register({ kind: 'exact', path: PATH_IMPORT, handler: handleImportUpload(webCtx, registry) }),
    server.register({ kind: 'exact', path: PATH_DEEPSEEK_UPLOAD, handler: handleDeepseekUpload(webCtx, registry) }),
    server.register({ kind: 'exact', path: PATH_SYNC_PLAN, handler: handleSyncPlan(webCtx, registry) }),
    server.register({ kind: 'exact', path: PATH_SYNC_APPLY, handler: handleSyncApply(webCtx, registry) }),
  ]
  return () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // 已经释放过就忽略。
      }
    }
  }
}

/** GET 总览。 */
function handleOverview(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed(response, 'GET')
    try {
      const data = await executeCapability(registry.get('read.overview'), webCtx, {})
      sendJson(response, 200, { ok: true, data })
    } catch (error) {
      sendJson(response, 500, { ok: false, error: messageOf(error) })
    }
  }
}

/** GET 预览：?id=&max_chars=&turn= */
function handlePreview(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed(response, 'GET')
    const url = new URL(request.url ?? '/', 'http://localhost')
    const id = url.searchParams.get('id') ?? ''
    const maxChars = Number(url.searchParams.get('max_chars'))
    const turn = Number(url.searchParams.get('turn'))
    try {
      const data = await executeCapability(registry.get('read.get'), webCtx, {
        id,
        max_chars: Number.isFinite(maxChars) && maxChars > 0 ? maxChars : 1200,
        ...(Number.isFinite(turn) && turn > 0 ? { turn } : {}),
      })
      sendJson(response, 200, { ok: true, data })
    } catch (error) {
      sendJson(response, 400, { ok: false, error: messageOf(error) })
    }
  }
}

/** POST 动作：{action:'archive'|'unarchive'|'delete', ids:[], backup?} */
function handleAction(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
    const body = await readJsonBody(request)
    if (!body) return sendJson(response, 400, { ok: false, error: '请求体必须是 JSON 对象' })
    const ids = Array.isArray(body.ids) ? body.ids.map((value) => String(value)).filter(Boolean) : []
    const idless =
      body.action === 'doctor' ||
      body.action === 'deepseek-scan' ||
      body.action === 'deepseek-import' ||
      body.action === 'deepseek-cleanup'
    if (!idless && ids.length === 0) return sendJson(response, 400, { ok: false, error: 'ids 不能为空' })

    try {
      if (body.action === 'archive' || body.action === 'unarchive') {
        const data = await executeCapability(registry.get('lifecycle.archive'), webCtx, {
          ids,
          archived: body.action === 'archive',
        })
        return sendJson(response, 200, { ok: true, data })
      }
      if (body.action === 'delete') {
        const data = await executeCapability(registry.get('lifecycle.delete'), webCtx, {
          ids,
        })
        return sendJson(response, 200, { ok: true, data })
      }
      if (body.action === 'deepseek-scan') {
        const data = await executeCapability(registry.get('backup.deepseek-scan'), webCtx, {
          path: body.path,
          workspace: body.workspace,
        })
        return sendJson(response, 200, { ok: true, data })
      }
      if (body.action === 'deepseek-import') {
        const data = await executeCapability(registry.get('backup.deepseek-import'), webCtx, {
          path: body.path,
          workspace: body.workspace,
          ids,
        })
        await cleanupDeepseekTemp(body.path)
        return sendJson(response, 200, { ok: true, data })
      }
      if (body.action === 'deepseek-cleanup') {
        const removed = await cleanupDeepseekTemp(body.path)
        return sendJson(response, 200, { ok: true, data: { removed } })
      }
      if (body.action === 'doctor') {
        const data = await executeCapability(registry.get('maintenance.doctor'), webCtx, {})
        return sendJson(response, 200, { ok: true, data })
      }
      if (body.action === 'gc-clean') {
        const data = await executeCapability(registry.get('maintenance.gc-clean'), webCtx, {
          ids,
        })
        return sendJson(response, 200, { ok: true, data })
      }
      if (body.action === 'offload-images') {
        const data = await executeCapability(registry.get('maintenance.offload-images'), webCtx, {
          id: ids[0],
        })
        return sendJson(response, 200, { ok: true, data })
      }
      if (body.action === 'rewind') {
        const data = await executeCapability(registry.get('rewind.apply'), webCtx, {
          id: ids[0],
          mode: body.mode,
          messageId: body.messageId,
          turn: body.turn,
          eventSeq: body.eventSeq,
          text: body.text,
          defer: body.defer === true,
          provider: body.provider,
          model: body.model,
          reasoningEffort: body.reasoningEffort,
          maxTokens: body.maxTokens,
          permission: body.permission,
        })
        return sendJson(response, 200, { ok: true, data })
      }
      if (body.action === 'rename') {
        const title = typeof body.title === 'string' ? body.title : ''
        const data = await executeCapability(registry.get('lifecycle.rename'), webCtx, { id: ids[0], title })
        return sendJson(response, 200, { ok: true, data })
      }
      return sendJson(response, 400, { ok: false, error: `未知 action：${String(body.action)}` })
    } catch (error) {
      sendJson(response, 500, { ok: false, error: messageOf(error) })
    }
  }
}

/** POST 导出：{ids:[]} → SessionsExport/ */
function handleExport(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
    const body = await readJsonBody(request)
    const ids = Array.isArray(body?.ids) ? body.ids.map((value) => String(value)).filter(Boolean) : []
    if (ids.length === 0) return sendJson(response, 400, { ok: false, error: 'ids 不能为空' })
    try {
      const data = await executeCapability(registry.get('backup.export'), webCtx, { ids, all: true })
      sendJson(response, 200, { ok: true, data })
    } catch (error) {
      sendJson(response, 500, { ok: false, error: messageOf(error) })
    }
  }
}

/** GET 回溯数据：?id=&turn=&messageId= */
function handleRewindOptions(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed(response, 'GET')
    const url = new URL(request.url ?? '/', 'http://localhost')
    const id = url.searchParams.get('id') ?? ''
    const turn = Number(url.searchParams.get('turn'))
    const messageId = url.searchParams.get('messageId') ?? ''
    try {
      const data = await executeCapability(registry.get('rewind.options'), webCtx, {
        id,
        ...(messageId.length > 0 ? { messageId } : {}),
        ...(Number.isFinite(turn) && turn > 0 ? { turn } : {}),
      })
      return sendJson(response, 200, { ok: true, data })
    } catch (error) {
      return sendJson(response, 400, { ok: false, error: messageOf(error) })
    }
  }
}

/** GET 轮次图：?id=… */
function handleTurnTree(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed(response, 'GET')
    const url = new URL(request.url ?? '/', 'http://localhost')
    const id = url.searchParams.get('id') ?? ''
    try {
      const data = await executeCapability(registry.get('rewind.tree'), webCtx, { id })
      return sendJson(response, 200, { ok: true, data })
    } catch (error) {
      return sendJson(response, 400, { ok: false, error: messageOf(error) })
    }
  }
}

/** GET/POST 会话树：GET ?workspaceId=…，POST {workspaceId, op, …} */
function handleTree(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method === 'GET' || request.method === 'HEAD') {
      const url = new URL(request.url ?? '/', 'http://localhost')
      const workspaceId = url.searchParams.get('workspaceId') ?? ''
      try {
        const data = await executeCapability(registry.get('tree.get'), webCtx, { workspaceId })
        return sendJson(response, 200, { ok: true, data })
      } catch (error) {
        return sendJson(response, 400, { ok: false, error: messageOf(error) })
      }
    }
    if (request.method !== 'POST') return methodNotAllowed(response, 'GET, POST')
    const body = await readJsonBody(request)
    if (!body) return sendJson(response, 400, { ok: false, error: '请求体必须是 JSON 对象' })
    try {
      const data = await executeCapability(registry.get('tree.mutate'), webCtx, body)
      return sendJson(response, 200, { ok: true, data })
    } catch (error) {
      return sendJson(response, 400, { ok: false, error: messageOf(error) })
    }
  }
}

/** POST 导入单个文件：原始字节 + x-session-manager-name / -workspace / -overwrite。 */
function handleImportUpload(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
    const nameHeader = request.headers?.['x-session-manager-name']
    let name = 'import.jsonl.zstd'
    try {
      name = basename(decodeURIComponent(Array.isArray(nameHeader) ? nameHeader[0] : nameHeader || '')) || name
    } catch {
      // 保留默认文件名。
    }
    const workspaceHeader = request.headers?.['x-session-manager-workspace']
    let workspace = ''
    try {
      workspace = decodeURIComponent(Array.isArray(workspaceHeader) ? workspaceHeader[0] : workspaceHeader || '')
    } catch {
      workspace = ''
    }
    const overwriteHeader = request.headers?.['x-session-manager-overwrite']
    const overwrite = (Array.isArray(overwriteHeader) ? overwriteHeader[0] : overwriteHeader) === '1'
    const body = await readRawBody(request)
    if (!body || body.length === 0) return sendJson(response, 400, { ok: false, error: '上传内容为空' })
    const dir = join(tmpdir(), 'session-manager-import', randomUUID())
    try {
      await mkdir(dir, { recursive: true })
      const file = join(dir, name)
      await writeFile(file, body)
      const data = await executeCapability(registry.get('backup.import'), webCtx, {
        path: file,
        workspace,
        overwrite,
      })
      return sendJson(response, 200, { ok: true, data })
    } catch (error) {
      return sendJson(response, 500, { ok: false, error: messageOf(error) })
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  }
}

/** POST 上传官网导出 zip：原始字节 → 临时文件 → 扫描，返回对话清单和临时路径。 */
function handleDeepseekUpload(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
    const nameHeader = request.headers?.['x-session-manager-name']
    let name = 'deepseek.zip'
    try {
      name = basename(decodeURIComponent(Array.isArray(nameHeader) ? nameHeader[0] : nameHeader || '')) || name
    } catch {
      // 保留默认文件名。
    }
    if (!/\.zip$/i.test(name)) name = `${name}.zip`
    const workspaceHeader = request.headers?.['x-session-manager-workspace']
    let workspace = ''
    try {
      workspace = decodeURIComponent(Array.isArray(workspaceHeader) ? workspaceHeader[0] : workspaceHeader || '')
    } catch {
      workspace = ''
    }
    const body = await readRawBody(request)
    if (!body || body.length === 0) return sendJson(response, 400, { ok: false, error: '上传内容为空' })
    const dir = join(DEEPSEEK_TEMP_ROOT, randomUUID())
    const file = join(dir, name)
    try {
      await mkdir(dir, { recursive: true })
      await writeFile(file, body)
      const data = await executeCapability(registry.get('backup.deepseek-scan'), webCtx, {
        path: file,
        workspace,
      })
      return sendJson(response, 200, { ok: true, data: { ...data, path: file, name } })
    } catch (error) {
      await rm(dir, { recursive: true, force: true }).catch(() => {})
      return sendJson(response, 500, { ok: false, error: messageOf(error) })
    }
  }
}

/** GET 同步计划：?workspaceId=&nodeId=&sessionId= */
function handleSyncPlan(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed(response, 'GET')
    const url = new URL(request.url ?? '/', 'http://localhost')
    const direction = url.searchParams.get('direction') ?? ''
    try {
      const data = await executeCapability(registry.get('backup.sync-plan'), webCtx, {
        workspaceId: url.searchParams.get('workspaceId') ?? '',
        nodeId: url.searchParams.get('nodeId') ?? '',
        sessionId: url.searchParams.get('sessionId') ?? '',
        ...(direction === 'export' || direction === 'import' ? { direction } : {}),
      })
      return sendJson(response, 200, { ok: true, data })
    } catch (error) {
      return sendJson(response, 400, { ok: false, error: messageOf(error) })
    }
  }
}

/** POST 执行同步：{workspaceId, nodeId?, sessionId?, overrides?} */
function handleSyncApply(webCtx, registry) {
  return async (request, response) => {
    if (!trusted(request)) return deny(response)
    if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
    const body = await readJsonBody(request)
    if (!body) return sendJson(response, 400, { ok: false, error: '请求体必须是 JSON 对象' })
    try {
      const data = await executeCapability(registry.get('backup.sync-apply'), webCtx, {
        workspaceId: typeof body.workspaceId === 'string' ? body.workspaceId : '',
        nodeId: typeof body.nodeId === 'string' ? body.nodeId : '',
        sessionId: typeof body.sessionId === 'string' ? body.sessionId : '',
        ...(body.direction === 'export' || body.direction === 'import' ? { direction: body.direction } : {}),
        overrides: body.overrides && typeof body.overrides === 'object' && !Array.isArray(body.overrides) ? body.overrides : {},
      })
      return sendJson(response, 200, { ok: true, data })
    } catch (error) {
      return sendJson(response, 500, { ok: false, error: messageOf(error) })
    }
  }
}

/** 删除官网包上传的临时目录；只允许删 DEEPSEEK_TEMP_ROOT 下的路径。 */
async function cleanupDeepseekTemp(path) {
  if (typeof path !== 'string' || path.length === 0) return false
  const root = resolve(DEEPSEEK_TEMP_ROOT)
  const target = resolve(path)
  if (target !== root && !target.startsWith(`${root}${sep}`)) return false
  await rm(dirname(target), { recursive: true, force: true }).catch(() => {})
  return true
}

/** 读原始请求体（导入文件用，上限 128 MiB）。 */
function readRawBody(request) {
  return new Promise((resolve) => {
    const chunks = []
    let bytes = 0
    let failed = false
    request.on('data', (chunk) => {
      if (failed) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bytes += buffer.length
      if (bytes > MAX_UPLOAD) {
        failed = true
        chunks.length = 0
        return
      }
      chunks.push(buffer)
    })
    request.on('end', () => resolve(failed ? null : Buffer.concat(chunks)))
    request.on('error', () => resolve(null))
  })
}

/** 本机回环 + 同源 + 自定义头。 */
function trusted(request) {
  const header = request.headers?.[TRUST_HEADER]
  if ((Array.isArray(header) ? header[0] : header) !== '1') return false
  const remote = request.socket?.remoteAddress?.toLowerCase().replace(/^\[|\]$/g, '')
  const loopback =
    remote === 'localhost' ||
    remote === '::1' ||
    remote?.startsWith('127.') === true ||
    remote?.startsWith('::ffff:127.') === true
  if (!loopback) return false
  const site = request.headers?.['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin') return false
  const host = request.headers?.host
  if (typeof host !== 'string' || host.length === 0) return false
  const origin = request.headers?.origin
  if (origin === undefined || origin === '') return hostLoopback(host)
  try {
    const url = new URL(origin)
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    const sameHost = url.host === host
    const localHost = hostname === 'localhost' || hostname === '::1' || hostname.startsWith('127.')
    return (url.protocol === 'http:' || url.protocol === 'https:') && localHost && sameHost
  } catch {
    return false
  }
}

/** host 头本身指向回环地址。 */
function hostLoopback(host) {
  try {
    const hostname = new URL(`http://${host}`).hostname.toLowerCase().replace(/^\[|\]$/g, '')
    return hostname === 'localhost' || hostname === '::1' || hostname.startsWith('127.')
  } catch {
    return false
  }
}

/** 读 JSON 请求体。 */
function readJsonBody(request) {
  return new Promise((resolve) => {
    const chunks = []
    let bytes = 0
    request.on('data', (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bytes += buffer.length
      if (bytes > MAX_BODY) return
      chunks.push(buffer)
    })
    request.on('end', () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null)
      } catch {
        resolve(null)
      }
    })
    request.on('error', () => resolve(null))
  })
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(value))
}

function deny(response) {
  sendJson(response, 403, { ok: false, error: '仅接受本机同源请求' })
}

function methodNotAllowed(response, allowed) {
  response.writeHead(405, { allow: allowed })
  response.end()
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}
