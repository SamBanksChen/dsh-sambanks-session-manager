/**
 * 回溯 / 分叉能力（L2，3.4）。
 *
 * 三条路径：
 *   - fork：保留源会话，新建独立根会话（不写 parentSession）；
 *   - replace（活会话）：先建好新会话，再删掉源会话（原始字节只放内存，失败时写回），新 id 顶替源位置；
 *   - replace（冷会话）：**原地同 id 截断**——删掉旧工件后用同一 id 重写「目标轮之前的前缀 + 一条标记」，
 *     再 `agents.resume` 挂回去。树/颜色/置顶/归档/工作区登记都以 id 为键，全程不用搬。
 *
 * 为什么活会话不复用 id：活会话删除后旧 agent 仍留在 `ctx.agents` 注册表，
 * 同 id 重建会报 `agent "<id>" is already registered`；冷会话没有这个登记问题。
 *
 * 不碰 DSH 私有表；所有能力经 `ctx` 服务表达。
 */

import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parseLog } from '../kernel/codec.js'
import { computeCut } from '../kernel/seed.js'
import {
  branchChildren, buildInPlaceTail, buildRewindSeed, closedTurns, countPriorRewinds, findTargetByMessageId,
  findTargetTurn, hasUnsupportedContent, rewindNotice, targetUserMessage, targetUserText,
} from '../domain/rewind.js'
import { optionalService, requireService, workspaceFlags } from '../domain/index.js'
import {
  ensureFolderPath, folderPathOfSession, makeSessionNode, readStore, removeSessionNodes,
  sessionColors, setSessionColor, setTreeOf, treeOf, withTreeLock, writeStore,
} from '../domain/tree.js'
import { recordTransaction } from '../domain/journal.js'
import { readTranscript } from './transcript.js'
import { deleteSession, dropProjectionCache } from './delete.js'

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

/**
 * 把一个会话**同 id** 的日志整体重写：先建（id 必须已不存在）再按序 append 再 flush。
 *
 * 与 `restoreOld` 的区别：这里不碰工作区树/颜色/挂载（原地回溯时它们本来就还在），
 * 只负责把字节写成一份合法日志。
 *
 * @param {object} ctx 插件上下文
 * @param {object} header 头行（可带 `type`，会被去掉）
 * @param {object[]} events 事件
 * @param {number} inheritedEventCount 继承切点（seeded 会话必须给）
 */
async function rewriteLog(ctx, header, events, inheritedEventCount) {
  const persistence = requireService(ctx, 'sessionPersistence')
  const clean = { ...header }
  delete clean.type
  const handle = await persistence.create(
    clean,
    header.isSeeded === true ? { inheritedEventCount } : undefined,
  )
  try {
    if (events.length > 0) await handle.append(events)
    await handle.flush()
  } finally {
    await handle.close()
  }
}

/**
 * 建一个带 seed 的新 id 会话（fork / 活会话 replace 用）。
 *
 * DSH 0.4 起 `agents.create()` 只建空会话，带种子会报 `AGENT_INVALID_OPTIONS`；
 * 历史种子的正确路径是先 `sessionData.create(header, { seed, inheritedEventCount })`
 * 生成可写会话数据，再 `agents.createFromData(data, ...)` 发布 Agent。
 * 旧版没有 sessionData 服务时退回 `agents.create({ seed, ... })`。
 *
 * @param {object} ctx 插件上下文
 * @param {{ sessionId: string, header: object, seed: object[], inheritedEventCount: number, agentOptions?: object, setup?: Function }} input
 */
async function createSeededChild(ctx, { sessionId, header, seed, inheritedEventCount, agentOptions, setup }) {
  const agents = requireService(ctx, 'agents')
  const sessionData = optionalService(ctx, 'sessionData')
  if (sessionData && typeof sessionData.create === 'function' && typeof agents.createFromData === 'function') {
    const data = await sessionData.create(header, { seed, inheritedEventCount })
    return agents.createFromData(data, { agentOptions, setup })
  }
  const meta = {
    isSeeded: true,
    ...(typeof header.cwd === 'string' ? { cwd: header.cwd } : {}),
    ...(typeof header.agentPreset === 'string' ? { agentPreset: header.agentPreset } : {}),
  }
  return agents.create({ sessionId, seed, inheritedEventCount, meta, agentOptions, setup })
}

/**
 * 原地回溯：冷会话（`sessions.get(id)` 为空）在同 id 上截断重建。
 *
 * 前置：`record` 已在内存里（含完整事件），源会话不在 `ctx.agents`/`ctx.sessions`。
 * 好处：树节点、颜色、置顶、归档、工作区登记都以 id 为键，全程不用搬。
 * 代价：同 id 的同步包会随会话删掉（否则被砍掉的轮次下次同步又被导回），
 *       下次同步时按本地（已截断）内容重新导出。
 *
 * @param {object} input 见调用点
 */
async function inPlaceRewind(input) {
  const {
    ctx, id, record, target, user, text, removedTurns, count, options, setup, args, hasAttachments, title,
  } = input
  const persistence = requireService(ctx, 'sessionPersistence')
  const agents = requireService(ctx, 'agents')
  const warnings = []
  const bytes = await snapshotOld(ctx, id)
  const parsed = parseLog(bytes)
  if (parsed.header?.id !== id) throw new Error('快照头行 id 不匹配')
  const tail = buildInPlaceTail({
    events: record.events,
    target,
    targetEventSeq: user.seq,
    count,
    removedTurns,
    sessionId: id,
  })
  const originalCut = computeCut(record.events)
  const cut = computeCut(tail.events)
  if (record.header.isSeeded === true) {
    // 目标轮落在继承前缀里会把 session/end-seed 一起截掉，日志直接非法。
    if (tail.boundary <= originalCut) throw new Error('目标轮落在继承前缀里，无法原地回溯')
    if (cut !== originalCut) throw new Error('原地回溯会破坏继承切点，已中止')
  }
  const fallbackCwd = typeof record.header.cwd === 'string' ? record.header.cwd : process.cwd()
  await deleteSession(ctx, id, {
    fallbackCwd,
    header: record.header,
    op: 'rewind-inplace',
    keepPlacement: true,
    // 截断后的日志和同步包已经对不上，旧包留着会让下次同步判冲突，清掉。
    keepPackages: false,
  })
  let child
  try {
    await rewriteLog(ctx, record.header, tail.events, cut)
    child = await agents.resume({ resumeSessionId: id, agentOptions: options, setup })
    if (typeof args.permission === 'string' && args.permission.length > 0) {
      const permissions = optionalService(ctx, 'permissionPresets')
      if (!permissions || typeof permissions.set !== 'function') throw new Error('当前 DSH 没有权限服务，无法应用权限选择')
      permissions.set(child.agent.session, args.permission)
    }
    if (typeof title === 'string' && title.length > 0) {
      const titles = optionalService(ctx, 'sessionTitle')
      if (titles && typeof titles.rename === 'function') {
        // 标题事件若在目标轮之后才写，截断后就没有标题了；用截断前读到的那份补写。
        try {
          const current = typeof titles.get === 'function' ? titles.get(child.agent.session) : undefined
          if (!current || !current.title) titles.rename(child.agent.session, title)
        } catch {
          warnings.push('标题继承失败，可在会话里改名')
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
    const sessions = optionalService(ctx, 'sessions')
    if (sessions && typeof sessions.flush === 'function') await sessions.flush(child.agent.session)
  } catch (error) {
    try {
      await child?.dispose?.()
    } catch {
      // 继续恢复。
    }
    let restored = false
    try {
      if (await persistence.stat(id).catch(() => undefined)) {
        await deleteSession(ctx, id, {
          fallbackCwd,
          header: record.header,
          op: 'rewind-inplace-rollback',
          keepPlacement: true,
          keepPackages: false,
        })
      }
      await rewriteLog(ctx, parsed.header, parsed.events, computeCut(parsed.events))
      // 半成品那轮可能已经把投影写进缓存，恢复原日志后必须丢掉，否则读模型还是截断后的。
      await dropProjectionCache(id)
      restored = true
    } catch {
      // 保留原始错误，恢复失败在 message 里说明。
    }
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`${reason}（旧会话恢复：${restored ? '成功' : '未确认'}）`)
  }
  ctx.emit('api-session/added', {
    sessionId: id,
    updatedAt: Date.now(),
    running: false,
    blank: false,
    agentAvailable: true,
    ...(typeof record.header.cwd === 'string' ? { cwd: record.header.cwd } : {}),
  })
  await recordTransaction({
    op: 'rewind',
    id,
    sessionId: id,
    mode: 'replace',
    inPlace: true,
    targetTurn: target.turn,
    count,
    removedTurns,
    deferred: args.defer === true,
  })
  return {
    ok: true,
    sessionId: id,
    mode: 'replace',
    inPlace: true,
    count,
    removedTurns,
    warnings,
    ...(args.defer === true ? { draftText: text } : {}),
    hasAttachments,
    deferred: args.defer === true,
  }
}

/**
 * 取源会话原始字节，只放内存：replace 失败时用它把旧会话写回去。
 * 不落盘（删除就是删除，备份是用户显式「导出」的事）。
 */
async function snapshotOld(ctx, id) {
  const transcript = await readTranscript(ctx, id)
  if (!transcript) throw new Error('找不到旧日志，已停止回溯')
  return transcript.buffer
}

async function restoreOld(ctx, buffer, id, placement) {
  const persistence = requireService(ctx, 'sessionPersistence')
  const parsed = parseLog(buffer)
  if (parsed.header.id !== id) throw new Error('快照头行 id 不匹配')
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

  // 冷/活要在 stopSource 之前判定：活会话只 cancel、不卸载，所以它仍然算「活」。
  const liveBefore = Boolean(optionalService(ctx, 'sessions')?.get?.(id))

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
  const newId = `session-${randomUUID()}`
  const header = {
    version: 4,
    id: newId,
    createdAt: Date.now(),
    isSeeded: true,
    // 与 DSH 原生 fork 一致：分支是独立根会话，不写 parentSession；顶层委托深度为 0。
    delegationDepth: 0,
    ...(typeof record.header.cwd === 'string' ? { cwd: record.header.cwd } : {}),
    ...(typeof record.header.agentPreset === 'string' ? { agentPreset: record.header.agentPreset } : {}),
  }
  const title = await titleOf(ctx, id)
  const placement = await placementOf(ctx, id)

  // 冷会话的 replace 走原地同 id 截断：没有活 agent 要卸载（不碰 already-registered），
  // 树节点、颜色、置顶、归档、工作区登记都以 id 为键，全程不用搬。
  if (mode === 'replace' && !liveBefore) {
    return inPlaceRewind({
      ctx,
      id,
      record,
      target,
      user,
      text,
      removedTurns,
      // 原地截断的标记正好落在 target.startSeq 上，重复截断同一轮时要把它数进去（+1 上界）。
      count: countPriorRewinds(record.events, target.startSeq + 1) + 1,
      options,
      setup,
      args,
      hasAttachments,
      title,
    })
  }

  let child
  let snapshot = null
  try {
    child = await createSeededChild(ctx, {
      sessionId: newId,
      header,
      seed: seedPlan.seed,
      inheritedEventCount: seedPlan.inheritedEventCount,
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
      snapshot = await snapshotOld(ctx, id)
      await deleteSession(ctx, id, {
        fallbackCwd: typeof record.header.cwd === 'string' ? record.header.cwd : process.cwd(),
        header: record.header,
        op: 'rewind',
        // 源会话被截断/替换，旧包对不上新分支，清掉。
        keepPackages: false,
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
      deferred: args.defer === true,
    })
    return {
      ok: true,
      sessionId: newId,
      mode,
      count,
      removedTurns,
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
          const bytes = snapshot || (await snapshotOld(ctx, id).catch(() => null))
          if (bytes) {
            await restoreOld(ctx, bytes, id, placement)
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
        '回溯到某轮之前：mode=replace 删除源会话（不留备份，原始字节只在内存里、失败时写回），新 id 顶替；mode=fork 保留源会话，新 id 分叉。defer=true 只建分支并把文本留在输入框，不自动发送。',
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
