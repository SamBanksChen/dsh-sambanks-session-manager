/**
 * 宿主契约核对（需要能读 app.asar 的 Electron Node，不是普通 node --test）：
 *
 *   $env:ELECTRON_RUN_AS_NODE = '1'
 *   & "$env:LOCALAPPDATA\Programs\DeepSeek Harness\DeepSeek Harness.exe" scripts/host-contract.cjs
 *   Remove-Item Env:ELECTRON_RUN_AS_NODE
 *
 * 作用：单元测试用手写假宿主，假宿主必须对齐当前安装的 DSH。本脚本直接读
 * 当前 app.asar 里 DSH 的编译产物与源码，核对会话管理插件依赖的外部契约：
 *   1. Workspace 形态（无 path；主目录经 environments.mainDirectory 取）
 *   2. agents.create 只允许空会话；带 seed 的创建入口是 sessionData.create + agents.createFromData
 *   3. 数据层 / 持久化层 / 工作区层被插件调用的方法仍在原型上
 *   4. 用真实会话日志生成的 rewind seed 能通过 DSH 自带 checkSessionLog
 *
 * 只读：不改 DSH、不改会话。DSH 升级后先跑这一项，再信任单元测试。
 */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

function findAsar() {
  if (process.env.DSH_APP_ASAR && fs.existsSync(process.env.DSH_APP_ASAR)) return process.env.DSH_APP_ASAR
  const besideExe = path.join(path.dirname(process.execPath), 'resources', 'app.asar')
  if (fs.existsSync(besideExe)) return besideExe
  const installDir = process.env.DSH_INSTALL_DIR || ''
  const at = installDir.indexOf('app.asar')
  if (at > 0) {
    const fromEnv = path.join(installDir.slice(0, at), 'app.asar')
    if (fs.existsSync(fromEnv)) return fromEnv
  }
  throw new Error('找不到 DSH 的 app.asar：用 ELECTRON_RUN_AS_NODE=1 通过 DSH 可执行文件运行，或设置 DSH_APP_ASAR')
}

function load(asarDsh, pkg) {
  return require(path.join(asarDsh, 'node_modules', '@deepseek-ai', pkg, 'lib', 'index.js'))
}

function expectMethods(proto, names, label) {
  for (const name of names) {
    assert.equal(typeof proto[name], 'function', `${label}.${name} 不存在（DSH 契约已变）`)
  }
}

async function main() {
  assert.equal(Boolean(process.versions.electron), true, '必须用 Electron-as-Node 运行（普通 node 读不了 app.asar）')
  const asar = findAsar()
  const asarDsh = path.join(asar, 'dsh')
  const version = JSON.parse(fs.readFileSync(path.join(asarDsh, 'package.json'), 'utf8')).version
  console.log(`DSH ${version} @ ${asar}`)

  // 1. Workspace：DSH 0.4 起无 Workspace.path，主目录在 environments.mainDirectory。
  const workspaceTypes = fs.readFileSync(path.join(asarDsh, 'node_modules', '@deepseek-ai', 'dsh-workspace', 'src', 'types.ts'), 'utf8')
  const workspaceBlock = /export interface Workspace \{([\s\S]*?)\n\}/.exec(workspaceTypes)
  assert.ok(workspaceBlock, '找不到 dsh-workspace 的 Workspace 接口')
  assert.match(workspaceBlock[1], /\bdefaultEnvironmentId\b/, 'Workspace 应带 defaultEnvironmentId')
  assert.doesNotMatch(workspaceBlock[1], /^\s*readonly path\s*:/m, 'Workspace 不应再声明 path（假宿主不能再用 workspace.path）')
  const envStoreBlock = /export interface EnvironmentStore \{([\s\S]*?)\n\}/.exec(workspaceTypes)
  assert.ok(envStoreBlock, '找不到 EnvironmentStore 接口')
  assert.match(envStoreBlock[1], /\bmainDirectory\s*\(/, 'EnvironmentStore 应提供 mainDirectory')
  const { WorkspaceRegistry } = load(asarDsh, 'dsh-workspace')
  expectMethods(WorkspaceRegistry.prototype, [
    'list', 'get', 'resolveByPath', 'findByMainDirectory', 'archiveSession', 'unarchiveSession',
    'pinSession', 'unpinSession', 'insertBefore', 'resolveBySession',
  ], 'WorkspaceRegistry')

  // 2. Agent 创建：create 只允许空会话；带 seed 要走 createFromData + sessionData.create。
  const agentSource = fs.readFileSync(path.join(asarDsh, 'node_modules', '@deepseek-ai', 'dsh-agent', 'src', 'index.ts'), 'utf8')
  assert.match(agentSource, /ctx\.agents\.create\(\) starts an empty Session\. Use ctx\.agents\.createFromData\(\)/,
    'agents.create 不再拒绝带种子调用？需重新核对假宿主')
  assert.match(agentSource, /seed\?\.length/, 'freshSessionMeta 应把 seed 判为非法输入')
  const { AgentRegistry } = load(asarDsh, 'dsh-agent')
  expectMethods(AgentRegistry.prototype, ['create', 'resume', 'createFromData'], 'AgentRegistry')
  const dataSource = fs.readFileSync(path.join(asarDsh, 'node_modules', '@deepseek-ai', 'dsh-session-data', 'src', 'data.ts'), 'utf8')
  const createOptionsBlock = /export interface SessionDataCreateOptions \{([\s\S]*?)\n\}/.exec(dataSource)
  assert.ok(createOptionsBlock, '找不到 SessionDataCreateOptions 接口')
  assert.match(createOptionsBlock[1], /readonly seed\?:/, 'SessionDataCreateOptions 应接受 seed')
  assert.match(createOptionsBlock[1], /readonly inheritedEventCount\?:/, 'SessionDataCreateOptions 应接受 inheritedEventCount')
  const { SessionDataService } = load(asarDsh, 'dsh-session-data')
  expectMethods(SessionDataService.prototype, ['create'], 'SessionDataService')
  assert.match(dataSource, /abstract open\(\s*id: SessionId/, 'SessionDataService 应声明 abstract open（由持久化服务实现）')

  // 3. 持久化层被插件用到的运行时方法（含 delete.js 反射调用的 locate）。
  const { JsonlSessionPersistence } = load(asarDsh, 'dsh-session-persistence-jsonl')
  expectMethods(JsonlSessionPersistence.prototype, [
    'create', 'open', 'stat', 'flush', 'reserveDeletion', 'locate',
  ], 'JsonlSessionPersistence')

  // 4. 用真实日志生成的 rewind seed 校验 DSH 的事件/头格式。
  const { checkSessionLog } = load(asarDsh, 'dsh-session')
  const modRoot = path.join(__dirname, '..')
  const { parseLog } = await import(pathToFileURL(path.join(modRoot, 'src', 'kernel', 'codec.js')).href)
  const { buildRewindSeed, closedTurns, targetUserMessage } = await import(pathToFileURL(path.join(modRoot, 'src', 'domain', 'rewind.js')).href)
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const sessionsRoot = path.join(home, 'sessions')
  const files = []
  if (fs.existsSync(sessionsRoot)) {
    for (const project of fs.readdirSync(sessionsRoot, { withFileTypes: true })) {
      if (!project.isDirectory()) continue
      for (const dir of fs.readdirSync(path.join(sessionsRoot, project.name), { withFileTypes: true })) {
        if (!dir.isDirectory()) continue
        try {
          const file = path.join(sessionsRoot, project.name, dir.name, 'session.v4.jsonl.zstd')
          const stat = fs.statSync(file)
          if (stat.size < 4_000_000) files.push({ file, size: stat.size })
        } catch {}
      }
    }
  }
  files.sort((left, right) => left.size - right.size)
  let validated = 0
  for (const item of files) {
    if (validated >= 3) break
    let parsed
    try { parsed = parseLog(fs.readFileSync(item.file)) } catch { continue }
    const turns = closedTurns(parsed.events).filter((turn) => turn.startSeq > 0)
    if (turns.length === 0) continue
    const target = turns.at(-1)
    const user = targetUserMessage(parsed.events, target)
    if (!user) continue
    const now = Date.now()
    const plan = buildRewindSeed({
      events: parsed.events, target, targetEventSeq: user.seq, mode: 'fork', count: 0, removedTurns: 0,
      sourceSessionId: parsed.header.id, now,
    })
    const header = {
      version: 4,
      id: `session-rewind-contract-${validated}`,
      createdAt: now,
      isSeeded: true,
      delegationDepth: 0,
      ...(typeof parsed.header.cwd === 'string' ? { cwd: parsed.header.cwd } : {}),
      ...(typeof parsed.header.agentPreset === 'string' ? { agentPreset: parsed.header.agentPreset } : {}),
    }
    try {
      checkSessionLog(header.id, header, plan.seed, plan.inheritedEventCount, 'snapshot')
      validated += 1
    } catch (error) {
      console.error(`FAILED seed from ${parsed.header.id}: ${error instanceof Error ? error.message : error}`)
      process.exitCode = 1
      return
    }
  }
  console.log(validated > 0
    ? `OK 宿主契约：Workspace / agents / sessionData / persistence 方法都在；${validated} 份真实日志生成的 rewind seed 通过 checkSessionLog`
    : 'OK 宿主契约：Workspace / agents / sessionData / persistence 方法都在；没有可用的历史会话做 seed 校验（跳过）')
}

main().catch((error) => {
  console.error('FAILED 宿主契约：', error instanceof Error ? error.message : error)
  process.exitCode = 1
})
