# 回溯 / 分叉规范

回溯指「从某一轮之前重新开始」。本文规定它的语义、边界、重建算法、标记格式与界面契约。分层位置见 [ARCHITECTURE.md](../ARCHITECTURE.md) §4.4 与 §5.2。

## 1. 目标与边界

- 支持全部已结束轮次；最近一轮是主路径，更早轮次默认走分叉。
- DSH 不回滚工作区文件，回溯后必须让模型知道「文件可能已被修改」，避免它按旧状态继续操作。
- 不复制 `message-tree/version` 一类旧实现；新事实写自己的 `session-manager/*` 标记。
- 不依赖原生「在新对话中分支」的 UI；原生 fork 只作为可选底层，不承担语义。

## 2. 两种模式

| | 最近一轮（不可逆） | 更早轮次 / 带附件（分叉） |
| --- | --- | --- |
| 原会话 | 内存留档后删除 | 保留 |
| 新会话 | 新 id，替换原位置（独立根会话） | 新 id，独立根会话（不写 `parentSession`） |
| 旧输入/输出 | 从新日志中消失 | 仍在原会话 |
| 上下文提示 | 系统提示注入 | 不插入 |
| 回溯计数 | 前缀计数 +1 | 不增加；写分叉标记 |
| 树/工作区 | 新 id 复用原文件夹/工作区 | 新 id 挂到源会话工作区 |
| 当前视图 | 切到新 id，原提问填入原生输入框 | 切到新 id，原提问填入原生输入框 |

### 2.1 同 id 重建的约束

- 冷会话（`sessions.get(id) === undefined`）可以同 id 重建：内存留档 → 删旧目录 → 用同 id 与目标轮之前的前缀重建，能打开、能读，树/工作区保持。
- 活会话删除后 `agent` 仍留在 `ctx.agents` 注册表；`agent.scope.dispose()` 只释放 scope，不注销注册，同 id 重建报 `agent "<id>" is already registered`。
- 因此主路径是**新 id 替换**；同 id 重建只作为冷会话特例，不进 UI 主流程。
- 已知代价：被删除的活会话会留下一个已停止但未注销的 agent 注册项，直到 DSH 重启或插件重载。不为此访问 `ctx.agents` 私有表。

### 2.2 替换后的谱系

- 新会话是独立根会话，不写 `parentSession`，也不继承源会话的父指针；树节点、工作区、标题、颜色仍放回源会话的位置。
- 旧式带 `parentSession` 的分支保留原样；删除源会话不会删除它们，只会在它们头上留下悬空父指针，原生版本图可能显示 ghost。本模块的新分支不产生这种指针。
- 因为分支是独立会话，源会话是否还有分支不作为 replace 的前置条件，只给一条 warning。
- 标题：前缀里通常已有标题；若标题是在目标轮之后才改的，重建后补写标题。

### 2.3 与同步的关系

- **每次回溯都生成新 id**（`session-<uuid4>`），不复用源 id：replace 的源会话被删掉，fork 的源会话原样保留。因此多次回溯 + 同步会自然产生多个独立会话、各自一个包（`-<id8>` 后缀区分），这是「回溯出的会话与旧会话并存」的正常形态，不是重复同步。
- 新会话头行**没有**指向旧会话的字段：`sourceSessionId` / `replaces` 只在事件层的 `session-manager/rewind` 标记里。
- replace 的源会话**不留备份**（原始字节只放内存，失败时写回）；如果它在该文件夹里已有同步包，删会话时会顺带删包，同步不会把它导回来。想找回旧内容只能靠之前显式「导出」的副本。
- 落在 `SessionsExport/` 根层的旧备份（1.1.x 及更早的 rewind 产物）不会被文件夹范围的同步认成包，但和同步包长得一样：不要把它们移进 `<工作区>/SessionsExport/<文件夹>/`，否则下次同步会当成仅包导回。

## 3. 边界与前置检查

1. 目标轮必须是已结束轮次（有 `turn/end`）。
2. 边界 `boundary = target.startSeq - 1`；前缀为 `events[0..boundary]`，必须 seq 稠密。
3. 同一家族中正在跑的轮次先 `cancel({kind:'user'})`，再 `whenIdle()`；失败则中止，不先删。
4. 当前版本只支持纯文本：带图片/文件附件的目标轮强制走分叉，只保留文本并提示重新添加附件，不静默丢附件。
5. 不可逆模式若源会话还有旧式 `parentSession` 分支，不拒绝，只提示「删除源会话不会删除它们」；`origin='subagent'` 的子智能体不算分支。
6. UI 提交用 `defer=true`：建分支时不自动发送，原提问只填进 DSH 原生输入框。
7. 上下文预算检查（`tokenMeter.measure` 在未落盘 seed 上测，超窗口拒绝）尚未实现，见 §10。

## 4. 重建算法

### 4.1 seed 组成

```text
prefix = 目标轮 turn/start 之前的事件（旧 rewind notice 在这里降级成可忽略标记）
cut    = session/end-seed { inherited: true }        // 放在 prefix 末尾
marker = session-manager/rewind（ignorable: true）
seed   = prefix + cut + marker
inheritedEventCount = prefix.length
```

- `cut` 让新会话成为 seeded 会话；`prefix` 是继承部分，`marker` 是子会话自有事件。
- 分叉与替换都创建独立根会话：`meta` 不写 `parentSession`。
- 替换模式：先创建独立新会话，再删除源会话；树节点、工作区、标题、颜色迁回源位置。
- `meta.cwd`、`agentPreset`、`delegationDepth` 从源会话或前缀继承；`origin` 不伪装成 `subagent`。
- `setup` 里清空继承的 inbox 并挂载 preset；不可逆模式额外把提示注册到子 agent 的 `systemPrompt.context`。
- `defer=false` 时创建后立即 `followup` 新提问；UI 用 `defer=true`，只建分支并返回 `draftText`。

### 4.2 提交提示

不可逆模式在 `setup(agentCtx, agent)` 里注册子 agent 作用域的 `systemPrompt.context`：

- `name: 'session-manager.rewind'`，`order: 1000`，`required: true`，纯文本不包 `<system-reminder>`：

```text
本会话是从更早的会话回溯建立的分支。
用户已删除第 N 轮及之后的提问与回复（共 X 轮）。
工作区文件变更不会被回滚；继续前请检查相关文件，不要假设之前的操作没有发生。
```

- 走 runtime context 而不是 `systemPrompt.section`：预设 persona 是 `complete` section，会遮蔽追加 section；runtime context 走独立通道。
- `systemPrompt.context` 不可用时退回 `systemPrompt.section`；两者都不可用则返回 warning。
- 提示是 agent 作用域的运行时上下文，不写进日志，因此导入/恢复的分支不会重放它（见 §10）。
- 构造 seed 时，前缀里旧的 `user/message` notice 经 `sanitizeRewindNotices()` 换成 `session-manager/rewind { kind: 'notice' }` 可忽略标记，`seq` 与 `time` 不变；源会话本身不改，只影响新分支。
- 分叉模式不插提示。

### 4.3 标记 schema

```json
{
  "type": "session-manager/rewind",
  "ignorable": true,
  "seq": 49,
  "time": 1796562377241,
  "data": {
    "schemaVersion": 1,
    "kind": "replace",
    "count": 1,
    "targetTurn": 2,
    "targetEventSeq": 50,
    "removedTurns": 1,
    "removedEvents": 121,
    "source": "ui"
  }
}
```

- `kind`：`replace`（不可逆）/ `fork`（保留原会话）。
- `count`：前缀中同类标记数 +1；分叉不增加，但写当前值。
- `removedTurns` / `removedEvents`：本次删除的轮数与事件数；分叉模式为 `0`。
- `targetEventSeq`：目标轮第一条 `user/message` 的 seq；没有则用 `turn/start`。
- 标记是导入/导出、版本图与计数点阵的唯一事实来源，不依赖本地存储。
- 旧 `message-tree/version` 不解析。

## 5. 模型 / 思考强度 / 权限

- 不由回溯面板收集。新分支创建时继承源会话最后一条 `request/header` 的 provider/model/reasoningEffort，权限沿用 seed 或源会话。
- 用户在新分支的 DSH 原生输入框里改模型/强度/权限，只影响该分支当前会话。
- Host 能力参数仍保留 `provider/model/reasoningEffort/maxTokens/permission`，供 agent 工具调用；UI 不传。
- 权限通过 `ctx.permissionPresets.set(session, preset)` 设置；Full access / Auto 由 DSH 自己的权限控件负责风险确认。
- 模型路由解析失败则拒绝创建分支，避免造出每轮都失败的孤儿。

## 6. 界面

- 注册 `conversation.chat.assistant-actions`，按钮放在原生操作行，CSS 顺序为「原生分叉 → 回溯 → 用量」。
- 中断的轮次没有 durable messageId，操作行不会挂载入口，由 `conversation.chat.turnTail` 的兜底按钮提供同一动作；正常轮次由 CSS 让位，避免重复。
- 点击只做一次确认，模式判定：`isLatest === true` 且无附件 → `replace`；否则 `fork`。
- 确认后调用 `rewind.apply`，带 `defer=true`；Host 建分支并返回 `draftText`。
- 客户端在打开新会话前把草稿放进进程内队列（`queueRewindDraft`，TTL 10 分钟）；新会话的 `conversation.input.dock` 挂载后调用 `inputActions.setDraft` 填入原生输入框并聚焦编辑器。
- 不自动发送；附件消息强制分叉，只保留文本，确认框明确提示重新添加附件。
- 旧会话里已有的历史 notice 不在读路径改写，只有新建分支会清理。
- 原生 fork 保留，不自己重做。

## 7. 失败与恢复

- 删除前把源会话原始字节读进内存（不落盘）；新会话建好后再删源会话。
- 新会话创建失败：用内存里的原始字节重建旧日志（`persistence.create` + append + flush），树/工作区保持原样。
- 替换模式下旧 id 已删除、新 id 未创建时失败：恢复旧日志并报告，不把半截状态当成功。
- 运行中的源会话：先取消/等待；`deleteSession` 自身仍拒绝运行中会话。
- 不做自动重放；事务日志记录 `replace`/`fork` 的模式与结果。

## 8. 测试覆盖

| 测试点 | 手段 |
| --- | --- |
| 边界 / 前缀 / 稠密 | 纯函数单测（第 1 轮、第 N 轮、中断轮） |
| 计数与标记 | 多轮回溯后 `count` 递增；分叉不递增 |
| 提示注入 | seed 无 `user/message` notice；旧 notice 降级为标记；runtime context 注册成功 |
| 冷会话同 id | 内存留档 → 删目录 → 重建 → 可打开可读、cut 正确、`session_doctor` 无问题 |
| 活会话替换 | 新 id 创建、旧会话删除、树/工作区/标题迁移 |
| 活会话同 id | 已证实失败（`agent already registered`），不作为主路径 |
| 失败恢复 | 注入删除后失败，内存留档恢复成功；创建前失败保持源会话 |
| 导出 / 导入 | seeded 新会话 cut 重算正确、可续聊 |
| 模型 / 强度 / 权限 | 新会话 `request/header` 与 permission 事件正确 |
| 界面 | 操作行位置、确认框、草稿填入、附件强制分叉 |
| 轮次图数据 | 根 / 分叉 / ghost / `onPath` 正确 |
| 中断轮回溯 | 无 durable messageId 时的 turnTail 兜底 |
| 子智能体可见性 | `origin=subagent` 不进 overview/侧栏/计数，导入不挂树 |
| 分支独立 | 新 replace/fork 不写 `parentSession`；旧分支只警告；`branchChildren` 排除子智能体 |

## 9. 接口

```text
capability rewind.apply       （工具 session_rewind）
  { id, mode: 'replace'|'fork', messageId?, turn?, eventSeq?, text?, defer?,
    provider?, model?, reasoningEffort?, maxTokens?, permission? }
→ { ok, sessionId, mode, count, removedTurns, warnings, draftText?, hasAttachments, deferred }

capability rewind.options     （工具 session_rewind-options）
  { id, messageId?, turn? }
  → { id, targetTurn, latestTurn, isLatest, removedTurns, prompt, hasAttachments,
      hasChildren, model, models, permissions, permission }

capability rewind.tree        （工具 session_turn-tree）
  { id }
  → { rootId, currentSessionId, nodes, sessions }
```

- GUI 面：`POST /api/session-manager/action` 的 `rewind`、`GET /api/session-manager/rewind-options`、`GET /api/session-manager/turn-tree`。
- `rewind.apply` 是唯一写入点；UI 只负责确认，并在 `defer=true` 时把 `draftText` 填进原生输入框。
- `messageId` 来自 `conversation.chat.assistant-actions`；Host 从 `assistant/message.data.message.id` 反查 turn。
- 预检错误用稳定 code：`not-closed`、`not-dense`、`context-overflow`、`running`、`attachments-unsupported`。

## 10. 已知边界

- 同名回溯/分叉分支在侧栏保留各自行，不按家族折叠。
- 旧式带 `parentSession` 的分支不在迁移范围；删除源会话后它们保留，原生版本图可能出现 ghost。
- 导入/恢复的分支不会重放运行时上下文提示，继续聊时不再提醒文件未回滚。
- 原生 fork 没有本插件标记，不计入「分叉次数」。
- 上下文预算检查与「同家族运行中轮次扫描」尚未实现。
- 被删除活会话的 agent 注册项泄漏到进程重启或插件重载。
- 完整家族版本树不做。

## 11. 参考

- DSH `SessionCommandController.fork`：新 id、`buildForkSeed` 复制前缀、`meta` 只写 `cwd/isSeeded/agentPreset`，不写 `parentSession`。
- `permissionPresets`：`ctx.permissionPresets.set(session, preset)`。
- `systemPrompt.context`：agent 作用域运行时上下文通道，与 `systemPrompt.section` 相互独立。
