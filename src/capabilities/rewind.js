/**
 * 回溯 / 分叉能力（L2，3.4）。
 *
 * 两条路径：
 *   - fork：保留源会话，新会话的 parentSession = 源 id；
 *   - replace：先建好新会话，再备份/删除源会话，新会话顶替源的位置（新 id）。
 *
 * 不碰 DSH 私有表。活会话删除后旧 agent 仍会留在 ctx.agents（0.10.6 实测），
 * 因此 replace 不能复用源 id；这是文档里写明的已知限制。
 */

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseLog } from '../kernel/codec.js'
import { exportDir, exportFileName, shortId } from '../kernel/paths.js'
import { computeCut } from '../kernel/seed.js'
import {
  branchChildren, buildRewindSeed, closedTurns, countPriorRewinds, findTargetByMessageId,
  findTargetTurn, hasUnsupportedContent, rewindNotice, targetUserMessage, targetUserText,
} from '../domain/rewind.js'
import { optionalService, requireService, workspaceFlags } from '../domain/index.js'
import {
  ensureFolderPath, folderPathOfSession, makeSessionNode, readStore, removeSessionNodes,
  sessionColors, setSessionColor, setTreeOf, treeOf, withTreeLock, writeStore,
} from '../domain/tree.js'
import { recordTransaction } from '../domain/journal.js'
import { readTranscript } from './transcript.js'
import { deleteSession } from './delete.js'

async function readRecord(ctx, id) {
  const live = optionalService(ctx, 'sessions')?.get?.(id)
  if (live) {
    const events = typeof live.snapshotEvents === 'function' ? live.snapshotEvents() : live.events
    return { header: live.header ?? live.session, events, live: true }
  }
  const query = requireService(ctx, 'sessionQuery')
  if (typeof query.observeSession === 'function') {
    const observed = await query.observeSession(id, { projectionMode: 'none' })
    try {
      return { header: observed.header, events: observed.events, live: false }
    } finally {
      if (typeof observed[Symbol.dispose] === 'function') observed[Symbol.dispose]()
    }
  }
  const snapshot = await query.readSession(id)
  return { header: snapshot.session ?? snapshot.header, events: snapshot.events, live: false }
}

async function titleOf(ctx, id) {
  const query = optionalService(ctx, 'sessionQuery')
  if (!query || typeof query.readTitleSnapshots !== 'function') return ''
  try {
    const rows = await query.readTitleSnapshots([id])
    const row = Array.isArray(rows) ? rows[0] : undefined
    return row?.status === 'fulfilled' && row.value?.title?.title ? row.value.title.title : ''
  } catch {
    return ''
  }
}

function lastConfig(events) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type === 'request/header') return event.data?.header?.config
  }
  return undefined
}

function routeOf(events, fallback, args) {
  const config = lastConfig(events)
  const provider = args.provider ?? config?.provider ?? fallback?.provider
  const model = args.model ?? config?.model ?? fallback?.model
  if (typeof provider !== 'string' || provider.length === 0 || typeof model !== 'string' || model.length === 0) {
    throw new Error('无法解析模型路由：源会话没有模型配置')
  }
  const maxTokens = typeof args.maxTokens === 'number' ? args.maxTokens : config?.maxTokens ?? fallback?.maxTokens
  const reasoningEffort = typeof args.reasoningEffort === 'string' && args.reasoningEffort.length > 0
    ? args.reasoningEffort
    : config?.reasoningEffort ?? fallback?.reasoningEffort
  return {
    provider,
    model,
    ...(typeof maxTokens === 'number' ? { maxTokens } : {}),
    ...(typeof reasoningEffort === 'string' && reasoningEffort.length > 0 ? { reasoningEffort } : {}),
  }
}

/** 目标轮解析：messageId 优先，其次 turn，再由 findTargetTurn 处理 eventSeq/默认最后一轮。 */
function resolveTarget(events, turns, args) {
  if (typeof args.messageId === 'string' && args.messageId.trim().length > 0) {
    return findTargetByMessageId(events, turns, args.messageId)
  }
  return findTargetTurn(turns, {
    ...(Number.isInteger(args.turn) ? { turn: args.turn } : {}),
    ...(Number.isInteger(args.eventSeq) ? { eventSeq: args.eventSeq } : {}),
  })
}

async function workspaceOf(ctx, id) {
  const registry = optionalService(ctx, 'workspaceRegistry')
  if (!registry || typeof registry.list !== 'function') return null
  return (registry.list() || []).find((workspace) => Array.isArray(workspace.sessionIds)
    && workspace.sessionIds.includes(id)) || null
}

async function placementOf(ctx, id) {
  const workspace = await workspaceOf(ctx, id)
  if (!workspace) return { workspace: null, folders: [], color: '' }
  try {
    const store = await readStore()
    return {
      workspace,
      folders: folderPathOfSession(treeOf(store, workspace.id).nodes, id) || [],
      color: sessionColors(store)[id] || '',
    }
  } catch {
    return { workspace, folders: [], color: '' }
  }
}

async function placeChild(ctx, sessionId, placement, color) {
  const warnings = []
  if (placement.workspace && typeof placement.workspace.attachSession === 'function') {
    try {
      await placement.workspace.attachSession(sessionId)
    } catch (error) {
      warnings.push(`挂载工作区失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (placement.workspace) {
    try {
      await withTreeLock(async () => {
        const store = await readStore()
        const nodes = treeOf(store, placement.workspace.id).nodes
        const list = ensureFolderPath(nodes, placement.folders)
        removeSessionNodes(nodes, sessionId)
        list.push(makeSessionNode(sessionId))
        if (color) setSessionColor(store, sessionId, color)
        setTreeOf(store, placement.workspace.id, nodes)
        await writeStore(store)
      })
    } catch (error) {
      warnings.push(`写会话树失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return warnings
}

async function removeChildPlacement(ctx, sessionId, workspace) {
  try {
    await withTreeLock(async () => {
      const store = await readStore()
      let changed = false
      for (const workspaceId of Object.keys(store.trees || {})) {
        const nodes = treeOf(store, workspaceId).nodes
        if (removeSessionNodes(nodes, sessionId)) {
          setTreeOf(store, workspaceId, nodes)
          changed = true
        }
      }
      if (changed) await writeStore(store)
    })
  } catch {
    // 清理失败不掩盖主错误。
  }
  try {
    if (workspace && typeof workspace.detachSession === 'function') await workspace.detachSession(sessionId)
  } catch {
    // 未挂载时忽略。
  }
}

async function backupOld(ctx, id, header, title) {
  const transcript = await readTranscript(ctx, id)
  if (!transcript) throw new Error('找不到旧日志，已停止回溯')
  const cwd = typeof header.cwd === 'string' && header.cwd.length > 0 ? header.cwd : process.cwd()
  const dir = exportDir(cwd)
  await mkdir(dir, { recursive: true })
  const name = exportFileName(title || '', id, header.createdAt)
  let target = join(dir, name)
  if (await fileExists(target)) {
    target = join(dir, name.replace(/\.jsonl\.zstd$/, '') + `-${shortId(id)}.jsonl.zstd`)
  }
  await writeFile(target, transcript.buffer)
  return target
}

async function fileExists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function restoreOld(ctx, backupFile, id, placement) {
  const persistence = requireService(ctx, 'sessionPersistence')
  const parsed = parseLog(await readFile(backupFile))
  if (parsed.header.id !== id) throw new Error('备份头行 id 不匹配')
  if (!(await persistence.stat(id).catch(() => undefined))) {
    const header = { ...parsed.header }
    delete header.type
    const cut = computeCut(parsed.events)
    const handle = await persistence.create(header, header.isSeeded ? { inheritedEventCount: cut } : undefined)
    try {
      if (parsed.events.length > 0) await handle.append(parsed.events)
      await handle.flush()
    } finally {
      await handle.close()
    }
  }
  await placeChild(ctx, id, placement, placement.color)
  ctx.emit('api-session/added', {
    sessionId: id,
    updatedAt: Date.now(),
    running: false,
    blank: false,
    agentAvailable: false,
    ...(placement.workspace ? { workspaceId: placement.workspace.id } : {}),
  })
}

async function flushSource(ctx, id) {
  const sessions = optionalService(ctx, 'sessions')
  const live = sessions && typeof sessions.get === 'function' ? sessions.get(id) : undefined
  if (live && typeof sessions.flush === 'function') await sessions.flush(live)
}

async function sourceChildren(ctx, id) {
  const query = requireService(ctx, 'sessionQuery')
  const records = await query.listSessions()
  return branchChildren(records, id)
}

async function stopSource(ctx, id) {
  const agents = optionalService(ctx, 'agents')
  const agent = agents && typeof agents.get === 'function' ? agents.get(id) : undefined
  if (agent && (agent.busy === true || agent.status === 'running' || agent.session?.running === true)) {
    try {
      agent.cancel({ kind: 'user' })
      await agent.whenIdle()
    } catch (error) {
      throw new Error(`停止源会话失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const sessions = optionalService(ctx, 'sessions')
  const live = sessions && typeof sessions.get === 'function' ? sessions.get(id) : undefined
  if (live && live.running === true) throw new Error('源会话仍在运行，已停止回溯')
}

/**
 * @param {object} ctx 插件上下文
 * @param {object} args { id, mode, messageId?, turn?, eventSeq?, text?, defer?, provider?, model?, reasoningEffort?, permission?, maxTokens? }
 */
async function applyRewind(ctx, args) {
  const id = String(args.id || '').trim()
  if (!id) throw new Error('id 不能为空')
  const mode = args.mode
  if (mode !== 'replace' && mode !== 'fork') throw new Error("mode 必须是 'replace' 或 'fork'")

  const record = await readRecord(ctx, id)
  if (!record.header || record.header.id !== id) throw new Error('无法读取源会话头行')
  if (record.header.origin === 'subagent') throw new Error('子代理会话不支持回溯')
  if ((await workspaceFlags()).archived.has(id)) throw new Error('已归档会话不支持回溯，请先取消归档')

  const turns = closedTurns(record.events)
  const target = resolveTarget(record.events, turns, args)
  const user = targetUserMessage(record.events, target)
  if (!user) throw new Error('目标轮没有可回溯的用户消息')
  const hasAttachments = hasUnsupportedContent(user)
  if (hasAttachments && args.defer !== true) {
    throw new Error('attachments-unsupported：带附件的消息请使用 UI 回溯并重新添加附件')
  }
  const originalText = targetUserText(user)
  const text = typeof args.text === 'string' && args.text.trim().length > 0 ? args.text : originalText
  if (text.trim().length === 0) throw new Error('回溯内容不能为空')

  await stopSource(ctx, id)
  await flushSource(ctx, id)

  const removedTurns = turns.filter((turn) => turn.turn >= target.turn).length
  const count = countPriorRewinds(record.events, target.startSeq) + (mode === 'replace' ? 1 : 0)
  const notice = mode === 'replace' ? rewindNotice(target.turn, removedTurns) : ''
  const seedPlan = buildRewindSeed({
    events: record.events,
    target,
    targetEventSeq: user.seq,
    mode,
    count,
    removedTurns,
    sourceSessionId: id,
    ...(mode === 'replace' ? { replaces: id } : {}),
  })
  const options = routeOf(record.events, optionalService(ctx, 'agentDefaultModel')?.currentSelection(), args)
  const warnings = []
  if (mode === 'replace') {
    const branches = await sourceChildren(ctx, id)
    if (branches.length > 0) warnings.push(`源会话还有 ${branches.length} 个旧分支；删除源会话不会删除它们`)
  }

  const presets = optionalService(ctx, 'agentPresets')
  let mountedPreset
  if (presets && typeof record.header.agentPreset === 'string') {
    try {
      mountedPreset = (await presets.resolve(record.header.agentPreset)).id
    } catch {
      mountedPreset = undefined
    }
  }
  const setup = async (agentCtx, agent) => {
    agent?.inbox?.clear()
    if (presets && mountedPreset) await presets.mount(agentCtx, mountedPreset)
    if (notice.length > 0) {
      const prompt = optionalService(agentCtx, 'systemPrompt')
      if (prompt && typeof prompt.context === 'function') {
        try {
          // 预设的 persona 通常是 complete section，会遮蔽追加的 section；
          // runtime context 是独立通道，不受 complete 提示影响，也不会进版本树。
          prompt.context({ name: 'session-manager.rewind', order: 1000, text: notice, required: true })
        } catch (error) {
          warnings.push(`回溯提示注入失败：${error instanceof Error ? error.message : String(error)}`)
        }
      } else if (prompt && typeof prompt.section === 'function') {
        try {
          prompt.section({ name: 'session-manager.rewind', order: 1000, text: notice })
        } catch (error) {
          warnings.push(`回溯提示注入失败：${error instanceof Error ? error.message : String(error)}`)
        }
      } else {
        warnings.push('回溯提示未能写入系统提示，模型可能不知道文件未回滚')
      }
    }
  }
  const meta = {
    isSeeded: true,
    ...(typeof record.header.cwd === 'string' ? { cwd: record.header.cwd } : {}),
    // 与 DSH 原生 fork 一致：分支是独立根会话，不写 parentSession / delegationDepth。
    ...(typeof record.header.agentPreset === 'string' ? { agentPreset: record.header.agentPreset } : {}),
  }

  const newId = `session-${randomUUID()}`
  const title = await titleOf(ctx, id)
  const placement = await placementOf(ctx, id)
  const agents = requireService(ctx, 'agents')
  let child
  let backupFile = null
  try {
    child = await agents.create({
      sessionId: newId,
      seed: seedPlan.seed,
      inheritedEventCount: seedPlan.inheritedEventCount,
      meta,
      agentOptions: options,
      setup,
    })
    warnings.push(...await placeChild(ctx, newId, placement, mode === 'replace' ? placement.color : ''))
    if (typeof args.permission === 'string' && args.permission.length > 0) {
      const permissions = optionalService(ctx, 'permissionPresets')
      if (!permissions || typeof permissions.set !== 'function') throw new Error('当前 DSH 没有权限服务，无法应用权限选择')
      permissions.set(child.agent.session, args.permission)
    }
    if (title) {
      const titles = optionalService(ctx, 'sessionTitle')
      if (titles && typeof titles.rename === 'function') {
        try {
          titles.rename(child.agent.session, title)
        } catch {
          warnings.push('标题继承失败，可在新会话里改名')
        }
      }
    }
    if (args.defer !== true) {
      child.agent.followup({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: 'user' },
      })
    }

    if (mode === 'replace') {
      backupFile = await backupOld(ctx, id, record.header, title)
      await deleteSession(ctx, id, {
        backup: false,
        fallbackCwd: typeof record.header.cwd === 'string' ? record.header.cwd : process.cwd(),
        header: record.header,
        op: 'rewind',
      })
    }
    const sessions = optionalService(ctx, 'sessions')
    if (sessions && typeof sessions.flush === 'function') await sessions.flush(child.agent.session)
    ctx.emit('api-session/added', {
      sessionId: newId,
      updatedAt: Date.now(),
      running: false,
      blank: false,
      agentAvailable: true,
      ...(record.header.cwd ? { cwd: record.header.cwd } : {}),
      ...(mode === 'fork' ? { parentSessionId: id } : {}),
    })
    await recordTransaction({
      op: 'rewind',
      id,
      sessionId: newId,
      mode,
      targetTurn: target.turn,
      count,
      removedTurns,
      backupFile,
      deferred: args.defer === true,
    })
    return {
      ok: true,
      sessionId: newId,
      mode,
      count,
      removedTurns,
      backupFile,
      warnings,
      ...(args.defer === true ? { draftText: text } : {}),
      hasAttachments,
      deferred: args.defer === true,
    }
  } catch (error) {
    let restored = false
    if (child) {
      try {
        await child.dispose?.()
      } catch {
        // 继续尝试清理树/工作区。
      }
      await removeChildPlacement(ctx, newId, placement.workspace)
    }
    if (mode === 'replace') {
      try {
        const persistence = requireService(ctx, 'sessionPersistence')
        const missing = !(await persistence.stat(id).catch(() => undefined))
        if (missing) {
          const backup = backupFile || await backupOld(ctx, id, record.header, title).catch(() => null)
          if (backup) {
            await restoreOld(ctx, backup, id, placement)
            restored = true
          }
        } else {
          restored = true
        }
      } catch {
        // 保留原始错误，恢复失败在 message 里说明。
      }
    }
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`${reason}${mode === 'replace' ? `（旧会话恢复：${restored ? '成功' : '未确认'}）` : ''}`)
  }
}

async function rewindOptions(ctx, args) {
  const id = String(args.id || '').trim()
  if (!id) throw new Error('id 不能为空')
  const record = await readRecord(ctx, id)
  if (!record.header || record.header.id !== id) throw new Error('无法读取源会话头行')
  const turns = closedTurns(record.events)
  const target = resolveTarget(record.events, turns, args)
  const user = targetUserMessage(record.events, target)
  if (!user) throw new Error('目标轮没有可回溯的用户消息')
  const fallback = optionalService(ctx, 'agentDefaultModel')?.currentSelection()
  const config = lastConfig(record.events)
  const model = {
    provider: config?.provider ?? fallback?.provider ?? '',
    model: config?.model ?? fallback?.model ?? '',
    ...(typeof config?.reasoningEffort === 'string' ? { reasoningEffort: config.reasoningEffort } : {}),
    ...(typeof config?.maxTokens === 'number' ? { maxTokens: config.maxTokens } : {}),
  }
  let catalog = null
  try {
    const controller = optionalService(ctx, 'sessionController')
    if (controller && typeof controller.modelCatalog === 'function') catalog = await controller.modelCatalog()
  } catch {
    catalog = null
  }
  let permissions = []
  let permission = ''
  try {
    const presets = optionalService(ctx, 'permissionPresets')
    if (presets && typeof presets.catalog === 'function') {
      const list = presets.catalog()
      permissions = Array.isArray(list?.options) ? list.options : []
      permission = list?.defaultPreset ?? ''
    }
  } catch {
    permissions = []
  }
  const currentPermission = record.events.findLast((event) => event.type === 'permission/preset')?.data?.preset
  if (typeof currentPermission === 'string' && currentPermission.length > 0) permission = currentPermission
  const children = await sourceChildren(ctx, id).catch(() => [])
  return {
    id,
    targetTurn: target.turn,
    latestTurn: turns.at(-1)?.turn ?? target.turn,
    isLatest: turns.at(-1)?.turn === target.turn,
    removedTurns: turns.filter((turn) => turn.turn >= target.turn).length,
    prompt: targetUserText(user),
    hasAttachments: hasUnsupportedContent(user),
    hasChildren: children.length,
    model,
    models: Array.isArray(catalog?.groups) ? catalog.groups : [],
    permissions,
    permission,
  }
}

/** @returns {object[]} 回溯能力 */
export function rewindCapabilities() {
  return [
    {
      id: 'rewind.options',
      toolName: 'rewind-options',
      description: '读回溯数据：目标轮 prompt、是否附件、源会话模型/强度/权限、模型目录、权限目录与子分支数。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '源会话 id' },
          messageId: { type: 'string', description: '助手消息 id；与 turn 二选一' },
          turn: { type: 'integer', description: '目标轮；省略取最后一轮' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      run: rewindOptions,
    },
    {
      id: 'rewind.apply',
      toolName: 'rewind',
      description:
        '回溯到某轮之前：mode=replace 备份并删除源会话，新 id 顶替；mode=fork 保留源会话，新 id 分叉。defer=true 只建分支并把文本留在输入框，不自动发送。',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '源会话 id' },
          mode: { type: 'string', enum: ['replace', 'fork'], description: 'replace=不可逆；fork=保留原会话' },
          messageId: { type: 'string', description: '助手消息 id；与 turn 二选一' },
          turn: { type: 'integer', description: '目标轮；省略取最后一轮' },
          eventSeq: { type: 'integer', description: '目标轮内的用户消息 seq；与 turn 二选一' },
          text: { type: 'string', description: '替换后的提问；省略则重放原提问' },
          defer: { type: 'boolean', description: 'true 时只建分支并返回 draftText，不自动发送' },
          provider: { type: 'string', description: '模型 provider；省略继承源会话' },
          model: { type: 'string', description: '模型 id；省略继承源会话' },
          reasoningEffort: { type: 'string', description: '思考强度；省略继承源会话' },
          maxTokens: { type: 'number', description: '输出上限；省略继承源会话' },
          permission: { type: 'string', description: '权限 preset；省略保持源会话 seed 里的权限' },
        },
        required: ['id', 'mode'],
        additionalProperties: false,
      },
      meta: { destructive: true, needsConfirm: true },
      run: applyRewind,
    },
  ]
}
