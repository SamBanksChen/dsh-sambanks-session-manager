# 架构

DSH 会话管理插件 `dsh-sambanks-session-manager` 的实现结构。本文只描述分层、数据形状与接口契约，不记录版本历史。

## 1. 形态与边界

一个 DSH 插件包含两个进程侧，两侧都只经宿主契约通信：

| 侧 | 运行位置 | 入口 | 对外 |
| --- | --- | --- | --- |
| Host 半 | DSH 主进程（Node，cordis context） | `index.js` | agent 工具 `session_*`、HTTP `/api/session-manager/*` |
| 浏览器半 | Web GUI（浏览器 / Electron 渲染进程） | `client/src/client.js` → 构建产物 `client/client.js` | slot 占位、右键菜单、设置页 |

Host 半不 `import` 任何 DSH 包，全部能力经 `ctx` 注入（`sessionQuery`、`sessionPersistence`、`sessionController`、`workspaceRegistry`、`agents`、`presets`、`systemPrompt`、`permissionPresets`、`sessionTitle`、`workspaces`、`tools`、`webServer`），不猴补宿主服务。浏览器半同样只从宿主模块表 `require` `react`、`react-dom`、`@deepseek-ai/dsh-client-ui-primitives`。

插件触碰的三类持久数据：

| 数据 | 位置 | 读写方式 |
| --- | --- | --- |
| 会话日志 | `<DSH_HOME>/sessions/<project>/<sessionId>/session.v4.jsonl.zstd` | 读走 `sessionPersistence` / `sessionQuery`，写走 `sessionPersistence.create/append`；备份与导出按字节复制 |
| 会话树与颜色 | `<DSH_HOME>/storages/session-manager.json` | 本模块自有存储，原子写 + Promise 链串行 |
| 同步包 | `<工作区>/SessionsExport/<文件夹...>/<标题>-<id8>.jsonl.zstd` | 直接写文件系统（`mkdir` + `writeFile`），一个会话一份 |
| 常规备份 | `<工作区>/SessionsExport/backup/` | 只有用户显式「导出」会写这里；同步扫描跳过该目录（其余操作不再自动备份） |

## 2. 分层

```mermaid
graph BT
    L0["L0 格式内核<br/>src/kernel"]
    L1["L1 领域模型<br/>src/domain"]
    L2["L2 能力层<br/>src/capabilities"]
    L3["L3 表面层<br/>src/surfaces"]
    L4["L4 客户端<br/>client/src"]
    L0 --> L1 --> L2 --> L3 --> L4
```

| 层 | 目录 | 职责 | 约束 |
 
| L0 | `src/kernel/` | 日志编解码、头行白名单、种子与 cut、自有标记信封、路径与导出命名 | 纯函数，不 import 上层，不接触 cordis 服务 |
| L1 | `src/domain/` | 会话索引、轮次投影、轮次图、谱系、树存储操作、回溯规划、事务日志 | 只 import `src/kernel/`；读模型容错降级，不写会话日志 |
| L2 | `src/capabilities/` | 能力对象：输入 schema + 执行函数 + 副作用 | 唯一写数据的层；能力之间不互相调用，经 `src/domain/` 协作 |
| L3 | `src/surfaces/` | 把能力表映射成 agent 工具与 HTTP 路由 | 只做参数映射与错误映射，不含业务逻辑 |
| L4 | `client/src/` | 侧栏树、设置页、回溯入口、确认弹窗 | 只经 `/api/session-manager/*` 取数与动作 |

依赖方向单向，`src/kernel/` 不 import `src/domain/`，`src/domain/` 不 import `src/capabilities/`，L4 不 import L0–L3 任何文件。

## 3. L0 格式内核

| 文件 | 导出 | 实现要点 |
| --- | --- | --- |
| `codec.js` | `splitFrames`、`decodeLog`、`parseLogText`、`parseLog`、`encodeLog` | 按 zstd 魔数 `28 b5 2f fd` 切帧，逐帧解压后拼 UTF-8；`encodeLog` 固定两帧：帧 1 = 头行，帧 2+ = 全部事件；解压失败的帧只计入 `skipped` |
| `header.js` | `REQUIRED_FIELDS`、`OPTIONAL_FIELDS`、`RETIRED_FIELDS`、`validateHeader`、`normalizeHeader`、`rewriteHeader`、`isAbsolutePath` | 白名单校验，白名单外键与退役字段都判 corrupt |
| `seed.js` | `checkDenseSeq`、`computeCut`、`computeSeed`、`checkSeededInvariant`、`checkLog` | seq 稠密性、继承切点、`isSeeded` 与标记一致性 |
| `markers.js` | `MARKER_NAMESPACE`、`MARKER_TYPES`、`MARKER_SCHEMA_VERSION`、`createMarker`、`listMarkers`、`validateMarkerEnvelope` | 自有事件统一 `ignorable: true`，`data.schemaVersion` 固定 1 |
| `paths.js` | `dshHome`、`workspaceFile`、`projcacheFile`、`sessionsRoot`、`exportDir`、`backupDir`、`sanitizeTitle`、`shortId`、`exportFileName`、`syncFileName`、`formatStamp`、`samePath` | 全部路径由环境和入参拼出，不写死盘符 |

### 3.1 日志布局

```text
<DSH_HOME>/sessions/<project>/<sessionId>/session.v4.jsonl.zstd
```

`<DSH_HOME>` 取环境变量 `DSH_HOME`（trim 后 resolve），否则 `homedir()/.dsh`。日志文件名由 `/^session(?:\.v[1-9][0-9]*)?\.jsonl(?:\.zstd)?$/` 匹配，会话 id 即 `<sessionId>` 目录名。

### 3.2 头行

帧 1 只有一行 JSON，即会话头行：

| 类别 | 字段 |
| --- | --- |
| 必填 | `type`（必须 `'session'`）、`version`（number）、`id`（非空 string）、`createdAt`（有限 number）、`isSeeded`（boolean）、`delegationDepth`（非负整数） |
| 可选 | `cwd`（必须绝对路径）、`parentSession`、`origin`（只允许 `'subagent'`）、`agentPreset` |
| 退役 | `sandboxMode`、`approvalPolicy`（出现即拒读） |

### 3.3 事件与种子

事件行形状 `{seq, type, data, time?}`，`seq` 从 0 起连续。内核用到的事件类型：`session/end-seed`、`turn/start`、`turn/end`、`user/message`、`assistant/message`、`tool/call`，以及本模块的 `session-manager/*` 事件。

- 种子切点 cut = 最后一条 `type === 'session/end-seed' && data.inherited === true` 事件的 `seq`，无匹配返回 `-1`；多条 inherited 标记合法。
- `isSeeded === true` 要求至少一条 inherited 标记，`false` 要求一条都没有。
- seed 事件集 = `seq < boundaryExclusive` 的前缀，不稠密即抛错。

### 3.4 自有标记

命名空间固定 `session-manager`，两种类型：

```json
{ "type": "session-manager/rewind", "ignorable": true,
  "data": { "schemaVersion": 1, "kind": "replace|fork|notice", "count": 2,
            "targetTurn": 3, "targetEventSeq": 37, "removedTurns": 1, "removedEvents": 12,
            "sourceSessionId": "…", "replaces": "…", "convertedFrom": "user/message" } }
```

`session-manager/rewind` 的 `count` = 前缀内 `kind === 'replace'` 标记数 + 1（replace 模式），fork 模式写当前值不递增。旧版写在 `user/message` 里的回溯提示由 `sanitizeRewindNotices` 就地改写为 `kind: 'notice'` 标记，保留原 `seq` 与 `time`。

## 4. L1 领域模型

| 文件 | 导出 | 职责 |
| --- | --- | --- |
| `index.js` | `requireService`、`optionalService`、`workspaceFlags`、`sessionPlacement`、`titlesOf`、`statsOf`、`blankIds`、`buildIndex`、`resolveId` | 一次扫描组装会话读模型；辅助查询失败时返回空集合而不抛 |
| `journal.js` | `transactionFile`、`recordTransaction`、`readTransactions` | 追加 `<DSH_HOME>/storages/session-manager-tx.jsonl`，失败不阻断主操作 |
| `lineage.js` | `ancestorsOf`、`familyOf` | 按 `parentSession` 在索引上推祖先链（根在前）与同根家族；父记录缺失标 `missing: true` |
| `tree.js` | `treeFile`、`withTreeLock`、`readStore`、`writeStore`、`treeOf`、`setTreeOf`、`findNode`、`childrenOf`、`makeFolder`、`normalizeColor`、`sessionColors`、`setSessionColor`、`makeSessionNode`、`detachNode`、`moveNode`、`folderPathOfSession`、`ensureFolderPath`、`moveNodes`、`removeSessionNodes`、`sessionIdsInTree` | 会话树读写与节点操作 |
| `overview.js` | `isSessionTreeRow`、`buildOverview` | 工作区 → 会话的聚合读模型（侧栏与设置页共用） |
| `turns.js` | `extractTurns`、`blocksText`、`clip` | 事件流折成轮次投影，全模块唯一实现 |
| `turn-tree.js` | `buildTurnTree` | 家族轮次 DAG（前缀去重、分叉、ghost、当前路径） |
| `rewind.js` | `closedTurns`、`findTargetTurn`、`targetUserMessage`、`findTargetByMessageId`、`isRewindNotice`、`sanitizeRewindNotices`、`branchChildren`、`targetUserText`、`hasUnsupportedContent`、`countPriorRewinds`、`rewindNotice`、`buildRewindSeed`、`buildInPlaceTail` | 回溯/分叉的纯规划：定轮、算边界、拼 seed 与标记；尾部被截掉的图片省略标记按保留上下文重新规划并返回 `imageMarkerSeq` |
| `images.js` | `IMAGE_OFFLOAD_TYPE`、`currentSurfaceNodes`、`existingImageOffloads`、`planImageOffload` | 历史图片省略规划：按 `surfaceOp` 折叠当前节点，收集 `user/message` 与 `tool/result` 的未省略图片，生成一条原生 `image/offload` 事件（`targets:[{seq,imageIndexes}]`）；不改旧事件 |

### 4.1 会话记录（`buildIndex().sessions[]`）

```text
id, title, blank, createdAt, cwd, parentSession, origin, isSeeded, delegationDepth,
agentPreset, formatStatus, live, archived, pinned, workspaceId, bytes, events
```

顶层返回 `{workspace, total, sessions}`；`workspace` 在 `all` 模式下为 `null`。`limit` 夹在 1..1000（缺省 200），`includeArchived` 缺省 `true`，排序按 `createdAt` 降序。`blank` 优先取 `sessionController.list()` 的 `blank` 标记，取不到则逐会话扫描是否存在 `user/message`。

### 4.2 会话树存储

```json
{ "schemaVersion": 1,
  "trees": { "<workspaceId>": { "version": 1, "updatedAt": 0, "nodes": [] } },
  "colors": { "<sessionId>": "#rrggbb" },
  "view": { "sort": "recent", "showArchived": false } }
```

`nodes` 里两种节点：

| 类型 | 字段 | 说明 |
| --- | --- | --- |
| 文件夹 | `id: "folder-<uuid>"`、`type: "folder"`、`title`、`collapsed`、`children` | 只读 `id/type/children/sessionId/title/color`，其余字段原样保留 |
| 会话 | `id: "node-<sessionId>"`、`type: "session"`、`sessionId` | 不存标题快照；会话颜色存顶层 `colors` 表，不存节点 |

移动即把同一节点对象搬到新位置。层级操作约束：目标必须是含 `children` 的文件夹；禁止把文件夹移进自身或子孙（`containsNode`）；`index` 非法时追加到末尾；删文件夹时子节点上移，不连带删除会话。颜色只接受 `#rrggbb`（小写化后校验），空值清除。`view` 是侧栏视图偏好：`sort` 只认 `recent` / `manual`，`showArchived` 只认布尔值，非法值回落默认，单字段更新不影响另一字段。写入为原子写（`<file>.<pid>.tmp` + `rename`），读写在 `withTreeLock` 的 Promise 链上串行；文件缺失或损坏退化为空 store，不覆盖其它状态。

### 4.3 轮次与轮次图

轮次投影 `{turn, startSeq, endSeq, endReason, startedAt, askedAt, endedAt, user, assistant[], toolCalls[], interrupted}`；`closedTurns` = `startSeq` 与 `endSeq` 均非 `null` 的轮次。

轮次图节点：

```text
id, sessionId, turn, parentId, lane, prompt, response, askedAt, startedAt, endedAt,
endReason, current, count, removedTurns, branchKind, deleted, onPath
```

节点 id 为 `<sessionId>#t<turn>`，边由 `parentId` 表示，根节点 `parentId = null`。ghost 节点 id 为 `ghost:<sessionId>`，`deleted: true`，`branchKind: 'replace'`，用于表示已被回溯删除的前身会话。分支会话只保留 `turn >= marker.targetTurn` 的节点，挂载点回退规则为「先找 `nodeId(attachId, startTurn-1)`，再找同会话更早的最后一个节点，最后退回根」。`onPath` 从当前会话最后一个节点沿 `parentId` 回溯（带环检测）。

### 4.4 回溯计划

`buildRewindSeed(input)` 返回 `{seed, inheritedEventCount, prefixLength, markerSeq}`，其中 `inheritedEventCount === prefixLength === target.startSeq`，`markerSeq = prefix.length + 1`。`seed` 由三段拼成：`[0, target.startSeq)` 前缀（旧 notice 已降级）→ `session/end-seed {inherited: true}` → `session-manager/rewind` 标记。前缀不连续即抛错。

两种模式的差异只在标记内容：`kind = mode`；`removedTurns` / `removedEvents` 仅 replace 填真实值，fork 为 `0`。`replaces` 与 `sourceSessionId` 可选，用于把新分支挂回谱系图。

## 5. L2 能力层

### 5.1 注册表契约

`createRegistry()` 返回 `{register, get, list, byToolSuffix}`，内部 `Map<id, capability>`。一个能力对象：

| 字段 | 必填 | 校验与用途 |
| --- | --- | --- |
| `id` | 是 | `/^[a-z][a-z0-9]*(\.[a-z][a-z0-9-]*)+$/`，Map 键，重复注册抛错 |
| `toolName` | 是 | 工具名后缀，不含前缀 |
| `description` | 是 | 原样成为工具描述 |
| `parameters` | 是 | JSON Schema 原文透传，统一 `{type:'object', properties, required?, additionalProperties:false}` |
| `run` | 是 | `async (ctx, input, exec) => 可 JSON 序列化值`，唯一执行点 |
| `guards` | 否 | 顺序执行，返回真值即失败（字符串作为错误 message） |
| `meta` | 否 | 只取 `{destructive, needsConfirm}`，传给工具注册 |
| `agentTool` | 否 | `false` 时只供 HTTP 面使用，不注册为 agent 工具（按文件选择的导入与同步） |
| `outputSchema` | 否 | 工具输出 schema |

`register` 逐项校验后 `Object.freeze`。两个表面共用同一个执行函数：

```js
executeCapability(capability, ctx, args, exec)
// args 非对象按 {} 处理 → 顺序跑 guards → return capability.run(ctx, input, exec)
```

异常一律 `throw`，不设错误码。

### 5.2 能力清单（22 条，其中 19 条注册为 agent 工具）

| id | 工具名 | 输入 | 输出要点 | 副作用 |
| --- | --- | --- | --- | --- |
| `read.list` | `list` | `all?`, `include_archived?`, `limit?`, `with_stats?` | `buildIndex` 结果 | 无 |
| `read.overview` | `overview` | — | `buildOverview` 结果 | 无 |
| `read.get` | `read` | `id`, `turn?`, `max_chars?` | 会话头字段 + `turns[]` | 无 |
| `read.lineage` | `lineage` | `id` | `{id, rootId, ancestors, members, missingAncestor}` | 无 |
| `lifecycle.rename` | `rename` | `id`, `title` | `{id, title, via}` | 写用户标题 |
| `lifecycle.archive` | `archive` | `id?`, `ids?`, `archived?` | `{archived, ids, failures}` | 改归档集合；无标题草稿拒归档 |
| `lifecycle.delete` | `delete` | `ids` | `{requested, deleted[], failures[]}` | 删目录/文件 → 卸载活会话 → 弃归档/工作区记账 → 清树节点；默认保留 `SessionsExport/` 同步包（`keepPackages: false` 仅供回溯等内部路径清旧包）；不留备份 |
| `backup.export` | `export` | `ids?`, `all?`, `include_archived?`, `archive?` | `{dirs, exportedCount, exported[], failures[]}` | 按字节写 `SessionsExport/backup/`；`archive` 时顺带归档 |
| `backup.import` | `import` | `path`, `workspace?`, `overwrite?` | `{target, importedCount, overwrittenCount, imported[], failures[]}` | 写日志 → 挂工作区/树；`overwrite` 直接替换同 id（不备份，导入的包保留） |
| `backup.sync-plan` | `sync-plan` | `workspaceId?`, `nodeId?`, `sessionId?`, `direction?`, `overrides?` | `{scope, entries[], summary, packagesScanned}`（条目带 `status`、`local`、`package`、`actions[]`、`action`、`defaultAction`、`reversed`、`overridden`、`followsParent`、`children[]`；`summary` 含 `direction`、`suggested` 与计数） | 无；**`agentTool:false`** |
| `backup.sync-apply` | `sync-apply` | `workspaceId?`, `nodeId?`, `sessionId?`, `direction?`, `overrides?` | `{scope, exported[], imported[], deletedPackages[], skipped[], failures[]}` | 按每项 `action` 写包 / 覆盖本地（`keepPackages` 保留源包）/ 删包；**`agentTool:false`** |
| `backup.deepseek-scan` | `scan-deepseek` | `path`, `workspace?` | `{archive, conversations[]}` | 无（`workspace` 参数未被使用） |
| `backup.deepseek-import` | `import-deepseek` | `path`, `workspace?`, `ids?` | `{archive, importedCount, imported[], failures[]}` | 新建会话 + 写树，一律新 id，不覆盖 |
| `tree.get` | `tree` | `workspaceId` | `{workspaceId, tree, sessionIds, colors}` | 无 |
| `tree.mutate` | `tree-edit` | `op` + `workspaceId?`、`nodeId?`、`nodeIds?`、`parentId?`、`sessionId?`、`title?`、`color?`、`index?` | 同上 | 写会话树存储 |
| `rewind.options` | `rewind-options` | `id`, `messageId?`, `turn?` | `{targetTurn, latestTurn, isLatest, removedTurns, prompt, hasAttachments, hasChildren, model, models, permissions, permission}` | 无 |
| `rewind.apply` | `rewind` | `id`, `mode`, `messageId?`, `turn?`, `eventSeq?`, `text?`, `defer?`, `provider?`, `model?`, `reasoningEffort?`, `maxTokens?`, `permission?` | `{ok, sessionId, mode, count, removedTurns, backupFile, warnings, draftText?, hasAttachments, deferred}` | 新建会话、写树/工作区/备份，replace 删除源会话（失败时回滚重建） |
| `rewind.tree` | `turn-tree` | `id` | `buildTurnTree` 结果 | 无（家族 > 200 抛错） |
| `maintenance.gc-report` | `gc` | `limit?` | `{knownCount, scannedCount, ghostCount, ghosts[], danglingCount, dangling[]}` | 无；`dangling[]` 每项 `{parentId, parentTitle, childId, label, name, mode, seq, registeredAt, restorable, copies[]}` |
| `maintenance.doctor` | `doctor` | — | `{checked, scanned, issueCount, issues[], treeIssues[], transactions[]}` | 无 |
| `maintenance.gc-clean` | `gc-clean` | `ids`, `detach?` | `{cleaned[], rewritten[], detached[], failures[]}` | 磁盘幽灵：删目录、清投影缓存/记账/树节点；悬空登记：剔除 → 全量重编号 → 回写 → 自校验，失败用内存原文写回；不留备份 |
| `maintenance.offload-images` | `offload-images` | `id` | `{ok, id, mode:'live'\|'disk', addedEvents, markerSeq, totalImages, alreadyOffloaded, newlyOffloaded, remainingImages}` | 显式修复：给当前上下文里的全部未省略图片追加一条 DSH 原生 `image/offload`（活会话 `Session.append`+flush；冷会话 `sessionPersistence.open(id,'write')`+flush）；只追加不改旧事件、幂等、永久生效；运行中拒绝；HTTP 面 `POST /action {action:'offload-images',ids:[id]}` 同能力 |

`tree.mutate` 的 `op` 取值：`createFolder` / `rename` / `delete` / `move` / `moveMany` / `addSession` / `removeSession` / `color` / `view`。`view` 写侧栏视图偏好（`sort`、`showArchived`），与 `color` 一样不需要 `workspaceId`。

### 5.3 共享工具

`registry.js` 与 `shared.js` 之外的公共实现：

| 符号 | 文件 | 说明 |
| --- | --- | --- |
| `callerCwd(ctx, exec)` | `capabilities/shared.js` | `exec.agent.session.header.cwd` → `workingDirectory.defaultDirectory` → `process.cwd()` |
| `jsonOutput(schema, renderLimit = 60000)` | `capabilities/shared.js` | 统一工具输出渲染，超限截断并追加「输出已截断」 |
| `readTranscript(ctx, id)` | `capabilities/transcript.js` | 返回 `{buffer, bytes, source: 'file' \| 'memory', mtimeMs}`；文件不存在时用内存事件经 `encodeLog` 重新编码 |
| `importSessionBuffer(ctx, options)` | `capabilities/import-core.js` | 把一份日志字节重放成会话（保留 id/谱系/isSeeded、重算 cut、可覆盖并保留树位置） |
| `placeInWorkspace(ctx, workspace, id, folders, {keepNode})` | `capabilities/import-core.js` | 挂工作区 + 写树；`keepNode` 时已有树节点原样保留 |
| `offloadSessionImages(ctx, id)` | `capabilities/image-offload.js` | 对单个会话规划并追加原生 `image/offload` 标记；返回追加序号/计数，已全部省略时不写；被导入、同步写包与显式工具共用 |

### 5.4 同步语义

`backup.sync-plan` / `backup.sync-apply` 的输入是「工作区 + 文件夹节点」或「工作区 + 会话」，二选一；两者都可带可选 `direction`（`export` / `import`）覆盖自动方向，`sync-apply` 另可带 `overrides`。

- **配对**：以包内 `header.id` 为准（不是文件名）。同一 id 有多个包时取 mtime 最新的一份；文件夹范围里「本地不存在的包」才作为「仅包」候选。
- **一致判定**：内容指纹 = 事件数组 + 除 `cwd` 外的头字段（id / createdAt / isSeeded / delegationDepth / parentSession / origin / agentPreset）。导入会按目标工作区重写 `cwd`，所以不比原始字节。
- **单项状态判定**：会话日志只追加，比较前先去掉尾部连续的 `session/end-seed` 恢复标记（DSH 打开/恢复会话时会在日志尾追加它，不代表内容变化），再比较两侧事件的**前缀关系**：包内容是本地前缀 → `local-newer`；本地内容是包前缀 → `package-newer`；互不为前缀 → `conflict`；指纹相同 → `same`。这一步不看 mtime。
- **条目状态**：`same` / `local-newer` / `package-newer` / `local-only` / `package-only` / `conflict`。
- **整体方向（只给默认行为）**：`directionOf()` 每次只返回一个默认方向（`export` / `import`，没有 `mixed`；无待同步项时 `none`），自动判断只定默认值、不替用户决定。判定顺序：先看两边都有且不一致的项（`local-newer` / `package-newer` / `conflict`），有就用它们；没有（或它们全部一致）才看单边项（`local-only` / `package-only`）。候选项按「更新那一侧」的**最后真实内容事件时间**（`local.contentTimeMs` / `package.contentTimeMs`，去掉尾部恢复标记后的最后一条事件 `time`，不是文件 mtime）取最晚的一项：`local-newer` / `local-only` 取本机，`package-newer` / `package-only` 取包，`conflict` 取两侧较晚者；时间相同或读不到时间固定 `export`。`summary.suggested` 是自动方向，`summary.direction` 是最终方向（显式 `direction` 优先）。文件 mtime 只用于同 id 多包时选最新包（兜底），不参与方向与面板时间显示。
- **默认动作**：`defaultAction(status, direction)` 全部服从整体方向：`same` → `skip`；`local-only` 在 `import` 方向下 → `skip`（没包可导，不动），否则 `export`；`package-only` 在 `export` 方向下 → `drop-package`，否则 `import`；`local-newer` / `package-newer` / `conflict` 一律 `import`（导回方向）或 `export`（写包方向）。**单个会话/包与整体方向不符时只能由用户决定改向**：自动判断不会为该项生成反向动作，反向只能来自用户的逐项 `overrides` 或显式 `direction`。
- **可选动作**：见 `ACTIONS`，列序固定、不随方向重排：第一列写包（`local-newer` / `package-newer` / `conflict` / `local-only` 为 `export`；`package-only` 为 `drop-package`——删除是写包的一种特定形式），第二列导回（`import`）。`local-only` 的第二项 `import` 标 `noop: true`（包里没有东西：UI 上可选，`resolveAction` 把它解析成 `skip`，执行时什么都不做）；**同步不会单独删本地会话**，`import` 只在同 id 两侧都存在时替换本地（`keepPackages`），所以导回没有「删本地」的对应动作。每项的默认动作由 `defaultAction` 字段给出（动作数组顺序只表示列序，不表示默认）。`reversed` 只标记用户改动后与默认动作不同的项（`skip` 不算），反向执行要二次确认（GUI 两段式按钮），`summary.reversed` 给出反向项数。`overrides`（`{会话 id: action}`）只改当次执行，非法值回落默认。
- **删除类动作**：只有 `drop-package`（真删包，不留备份）。
- **执行**：`export` 写包（`<标题>-<id8>.jsonl.zstd`，并清掉同一 id 的旧包文件）；`import` 用原 id 原地重建（`keepPlacement` 保留树位置，`keepPackages` 保住正在导入的那个包）；`drop-package` 直接删该 id 的包（含改名残留）。都不写备份。运行中的会话会被删除管线拒绝并记入 `failures[]`。
- **子会话**：顶层会话的后代（`origin === 'subagent'`）随父会话一起比对，包放父会话所在文件夹；以 `children[]` 携带。父会话有动作时子会话跟随（`followsParent`），父会话 `same` 时才用自己的默认动作；子会话的单独覆盖与反向同样只能由用户决定（`noop` 继承/覆盖解析成 `skip`）。
- **目录越界**：范围内的目录若解析到 `SessionsExport/backup/`（即树文件夹恰好叫 `backup`）直接报错，要求改名。
- **历史图片省略**：`importSessionBuffer` 写入前调用 `planImageOffload`，把当前 surface 上全部未省略图片并入一条原生 `image/offload` 事件接在原事件末尾（原事件不改，seq 稠密）。同步写包 `exportOne` 若发现本地还有未省略图片，先调用 `offloadSessionImages` 给本地追加标记并 flush，再写包；包与本地字节一致。导回后本地是「原包 + 标记」，原包仍是前缀，状态从 `package-only`/`package-newer` 收敛为 `local-newer`，写包一次后 `same`。已被判 `same` 的未净化旧原始日志不在计划阶段改写，由写包或显式修复处理。详见 [docs/IMAGES.md](./docs/IMAGES.md)。

## 6. L3 表面层

### 6.1 装配

`index.js` 导出 `name`、`inject = []`、`apply(ctx, config)`；工具前缀常量 `DEFAULT_TOOL_PREFIX = 'session_'`，`config.toolPrefix` 可覆盖。`apply` 按顺序：建注册表 → 合并 12 个能力工厂（22 条）→ 逐条注册 → `ctx.inject(['tools'], …)` 注册工具面（跳过 `agentTool:false`）、`ctx.inject(['webServer'], …)` 在 `webCtx.effect` 内注册路由。

### 6.2 工具面

`registerTools(scopedCtx, registry, {prefix})` 遍历能力表，工具名 = `prefix + toolName`；构造 `{name, description, parameters, output: jsonOutput(outputSchema ?? 宽松对象), meta, execute}`，在 `scopedCtx.effect` 内 `tools.register`。同名工具已存在时只告警并跳过，不覆盖。

### 6.3 HTTP 面

前缀 `/api/session-manager`，全部 `kind: 'exact'`：

| 方法 | 路径 | 能力 |
| --- | --- | --- |
| GET / HEAD | `overview` | `read.overview` |
| GET / HEAD | `preview` | `read.get`（`?id=&turn=&max_chars=`，`max_chars` 非正数落 1200） |
| POST | `action` | 按 `body.action` 分派：`archive` / `unarchive` → `lifecycle.archive`；`delete`；`rename`；`rewind`；`doctor`；`gc-clean`；`deepseek-scan`；`deepseek-import`；`deepseek-cleanup` |
| POST | `export` | `backup.export`（固定 `{ids, all: true}`） |
| GET / HEAD | `sync-plan` | `backup.sync-plan`（`?workspaceId=&nodeId=&sessionId=&direction=`） |
| POST | `sync-apply` | `backup.sync-apply`（body `{workspaceId, nodeId?, sessionId?, direction?, overrides?}`） |
| GET / HEAD / POST | `tree` | GET → `tree.get`（`?workspaceId=`）；POST → `tree.mutate`（body 原样） |
| GET / HEAD | `turn-tree` | `rewind.tree`（`?id=`） |
| GET / HEAD | `rewind-options` | `rewind.options`（`?id=&turn=&messageId=`） |
| POST | `import-upload` | `backup.import`；原始字节，头 `x-session-manager-name` / `-workspace` / `-overwrite`，写入 `tmpdir()` 后删除 || POST | `deepseek-upload` | `backup.deepseek-scan`；原始字节，强制 `.zip` 后缀落临时目录 |

响应封装：

```json
{ "ok": true, "data": { } }
{ "ok": false, "error": "<message>" }
```

固定头 `content-type: application/json; charset=utf-8`、`cache-control: no-store`。状态码：403 信任检查失败（`x-session-manager: 1` + 回环 socket + 缺省或同源的 `sec-fetch-site` + host/origin 校验）；405 方法不符（只写 `allow` 头，无 body）；400 参数或能力异常（`preview` / `tree` / `sync-plan` / `sync-apply` / `turn-tree` / `rewind-options` / `action` 体非法）；`doctor` / `deepseek-*` 属免 ids 白名单；500 其余异常。体积上限：JSON 体 64 KiB，上传 128 MiB，超限按 400 处理。

### 6.4 包契约

```json
{ "main": "./index.js",
  "exports": { ".": "./index.js", "./client": "./client/client.js", "./package.json": "./package.json" },
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" }, "client": { "platform": "web" } } }
```

`cordis.patch.yml` 只有一条插入：

```yaml
- insert:
    - id: dsh-sambanks-session-manager
      name: dsh-sambanks-session-manager
```

## 7. L4 客户端

浏览器半受 DSH 加载契约限制，发布物只有一份 `client/client.js`；源码在 `client/src/`，构建时合并。

### 7.1 装载

`client/src/client.js` 导出 `name`、`inject = ['slots', 'contextMenus']`、`apply(ctx)`。样式经 `ctx.effect` 注入 `<style data-session-manager="1">`。

| slot | id | order / priority | 组件 |
| --- | --- | --- | --- |
| `settings.section` | `session-manager` | order 45 | `SessionManagerSection` |
| `shell.overlay` | `session-manager.confirm` | — | `ConfirmDialogHost` |
| `shell.overlay` | `session-manager.sync` | — | `SyncDialogHost` |
| `sidebar.workspaces` | — | `priority: -1` | `TreeSidebar` |
| `conversation.chat.assistant-actions` | `session-manager.rewind` | order 20（`inject` 加 `openSession`） | `RewindAction` |
| `conversation.chat.turnTail` | `session-manager.rewind-fallback` | order 10（`inject` 加 `openSession`） | `RewindFallback` |
| `conversation.input.dock` | `session-manager.rewind-draft` | order 100 | `RewindDraftHost` |
| `contextMenu.icon` | `sm.color` / `sm.folder-add` | — | 颜色点、加文件夹图标 |

`contextMenus.register` 四条：`session-manager.folder`（目标族 `session-manager.folder`，order 100，项：新建子文件夹 / 重命名 / 同步… / 颜色… / 删除文件夹）、`session-manager.color`（目标 `session`，order 500）、`session-manager.sync`（目标 `session`，order 550）、`session-manager.delete`（目标 `session`，order 700，`afterContent`）。

### 7.2 模块

| 文件 | 导出 | 职责 |
| --- | --- | --- |
| `client.js` | `name`、`inject`、`apply` | 注册 slot、菜单、样式 |
| `api.js` | `API`、`call`、`loadOverview`、`act`、`doExport`、`loadTree`、`loadTurnTree`、`loadRewindOptions`、`editTree`、`loadSyncPlan`、`applySync` | 所有 HTTP 调用，统一带 `x-session-manager: 1`，`ok !== true` 即抛错 |
| `buses.js` | `colorBus`、`confirmBus`、`folderMenuBus`、`syncBus`、`repairing`、`currentSessionRef`、`requestConfirm`、`requestInfo`、`FOLDER_TARGET` | 跨组件总线，单例挂 `globalThis['__dshSambanksSessionManagerBuses']`（热替换后新旧组件共用同一通道） |
| `host.js` | `hostRequire` | 只调宿主模块表 `require`，失败返回 `null` |
| `react.js` | `React`、`h`、`ReactDOM` | React 取用与 `createPortal` |
| `ui.js` | `UI`、`portalToBody`、图标集、`StateDot`、`HoverCard`、`MenuUi`、`TooltipUi`、`SessionIcon`、`COLOR_PALETTE`、`isHexColor`、`ColorDotIcon` | 原语包封装与 24 色预设 |
| `format.js` | `formatTime`、`formatSize`、`sameFsPath`、`shortTime`、`longTime` | 时间与体积格式化 |
| `settings/parts.js` | `Chevron`、`FolderIcon`、`SessionRow`、`ManagerTree`、`WorkspaceGroup` | 设置页行与分组 |
| `settings/Section.js` | `SessionManagerSection` | 设置页主体 |
| `sidebar/TreeSidebar.js` | `TreeSidebar` | 侧栏树 |
| `sidebar/ConfirmDialogHost.js` | `ConfirmDialogHost` | 全局确认弹窗宿主 |
| `sync/SyncDialog.js` | `SyncDialogHost` | 同步计划 / 执行弹窗 |
| `rewind/RewindTurnAction.js` | `RewindAction`、`RewindFallback`、`RewindDraftHost` | 回溯入口与草稿回填 |
| `rewind/pending.js` | `queueRewindDraft`、`takeRewindDraft` | 分支 id → 待填草稿，TTL 10 分钟 |

### 7.3 侧栏树

数据流：`loadOverview()` 取 `workspaces`、`ungrouped`、`colors`；每个工作区再 `loadTree(id)` 取 `nodes`；运行态来自宿主 hooks `props.useSessionStatus`、`props.useSessions`、`props.useWorkspaces`。刷新触发点：挂载、归档集合变化 120 ms 防抖、标题快照变化 400 ms 防抖、8 s 轮询、`window` 事件 `session-manager:refresh`、动作成功后显式刷新。刷新时顺手清理跨工作区残留节点（`editTree` 的 `removeSession`）。

渲染函数：`renderWorkspace`、`renderFolderRow`、`renderSessionRow`、`renderNode`、`renderBlankRow`。同级显示顺序是会话先、文件夹后（只影响显示，不改存储顺序）；`origin === 'subagent'` 的会话行跳过渲染。

交互：

| 操作 | 触发 | 落点 |
| --- | --- | --- |
| 折叠/展开 | 工作区行、文件夹行点击 | 本地 state |
| 行内插入（手动排序） | 会话行上/下半各 50%；文件夹行上/下 25% | `editTree` `addSession` / `move` 带 `index`，插到该行前/后 |
| 拖进文件夹 | 文件夹行中间 50%，或直接拖到工作区行 | `editTree` `move` / `addSession`，省略 `index` 追加到目标末尾 |
| 跨工作区拖拽、拖进自身子孙 | 拖拽 | 行闪红 700 ms，不发请求 |
| 工作区排序 | 拖拽到目标行上半/下半 | `props.moveWorkspace(id, beforeId)` |
| 重命名会话 | 双击标题 | `act('rename')` |
| 归档/取消归档 | 行悬停按钮 | `act('archive' / 'unarchive')` |
| 新建会话/文件夹 | 行悬停按钮、工作区菜单 | `props.startSession` / `editTree` `createFolder` |
| 颜色 | 右键「颜色…」 | 文件夹写 `editTree` `color`（`node.color`），会话写 `colors` 表 |
| 同步 | 右键「同步…」 | `syncBus.send(...)` → `SyncDialogHost`，读 `sync-plan` / 写 `sync-apply` |
| 删除 | 右键、确认弹窗 | `act('delete')` / 文件夹 `tree-edit delete`；工作区走 `props.deleteWorkspace` |

颜色是渲染层派生，不写额外状态。`rowPaint(color, archived)` 对归档行或非 `#rrggbb` 返回 `null`，否则给出 `smt-colored` 类与 `--smt-row-bg`：

```css
.smt-row.smt-colored { background-color: color-mix(in srgb, var(--smt-row-bg) 14%, var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base))); }
.smt-row.smt-colored::before { background: var(--smt-row-bg); }   /* 2.5px 左色条 */
```

文件夹设色且未折叠且有子节点时，子树包进 `.smt-frame`（`--smt-frame-color`，底色 9% 预混 + 1 px `box-shadow` 描边，`margin-left: 14px` 等于一级缩进），子项渲染深度不 +1。子项自设颜色优先于框色；所有颜色都先与侧栏底色 `--dsw-specific-sidebar-fill` 混成不透明色再铺，嵌套不叠色。

### 7.4 设置页

`SessionManagerSection` 结构：统计行（会话 / 已归档 / 工作区）→ 常驻按钮行（全选 / 取消选择 / 全部导出 / 导入 / 官网包导入）→ 工作区分组列表（`WorkspaceGroup`，含「已归档 N」可折叠子分组）→ 两个 portal 到 `body` 的浮层（选文件导入、官网包导入）→ 删除确认弹窗 → toast。10 s 轮询刷新。没有「全部导入」入口：批量读取整个 SessionsExport 太容易误操作，跨机器更新改用会话树右键「同步…」。

会话行右键菜单项：归档 / 取消归档 / 导出 / 删除；删除弹窗说明「删除日志、不写备份，`SessionsExport/` 里的同步包保留」。多选支持复选框、全选、左键拖框（`Shift` 增选、`Ctrl/Cmd` 减选、空白处清除）。无标题草稿不显示，也不可在此归档/删除。

### 7.5 回溯交互

- 入口：`RewindAction` 挂在助手消息操作行（需要 `sessionId` 与 `messageId`）；`RewindFallback` 在 `conversation.chat.turnTail` 兜底中断轮次，正常轮次由 CSS 让位。
- 确认弹窗经 `requestConfirm`，文案含模式说明、附件提示、子分支提示与「不会自动发送 / 工作区文件不回滚」。
- 模式判定：`isLatest === true` 且无附件 → `replace`，否则 `fork`。
- 执行：`loadRewindOptions` → `act('rewind', [id], {mode, defer: true, …})` → `queueRewindDraft(sessionId, draftText)` → `openSession(result.sessionId)` → 触发 `session-manager:refresh`。`RewindDraftHost` 挂载后 `inputActions.setDraft` 并聚焦输入框，用户自行发送。

### 7.6 状态边界

组件状态（折叠、拖拽目标、弹窗、颜色选择器、错误提示）只在 React state，不使用 `localStorage` / `sessionStorage`。持久状态只有三处：会话树、颜色与视图偏好（Host 存储 `storages/session-manager.json`）、回溯草稿（`globalThis` Map + TTL）、跨组件总线单例。视图偏好在首屏由 `buildOverview().view` 读入并写入组件状态，改动经 `tree-edit` 的 `op: 'view'` 落盘；后续刷新不再回写，避免覆盖本地选择。样式类前缀 `sm-`（设置页与共用控件）、`smt-`（侧栏树与弹窗）、`sm-rewind-`（回溯入口），主题耦合只用 `--dsw-*` token。

### 7.7 构建

`build.mjs` 用 esbuild 打包 `client/src/client.js`：`bundle: true`、`format: 'cjs'`、`platform: 'browser'`、`target: 'es2022'`、`charset: 'utf8'`、`loader {'.css': 'text'}`、`legalComments: 'none'`，产物包成

```js
window.__ModuleLoader__.load({ id: '<package name>', factory: (require) => { /* bundle */ } })
```

写入 `client/client.js`。宿主包（`react`、`react-dom`、原语包）保持运行时 `require`。改客户端必须重新 `node build.mjs`，不直接改产物。

## 8. 数据不变量

| 编号 | 不变量 |
| --- | --- |
| I1 | 日志帧 1 只含会话头行，帧 2+ 只含事件 |
| I2 | 头行只允许白名单字段，退役字段不得出现 |
| I3 | 自有事件必须 `ignorable: true`，并在 `session-manager/` 命名空间内 |
| I4 | 种子 seq `0..n` 稠密；`isSeeded` 与 inherited 标记一致；cut 取最后一条 inherited 标记 |
| I5 | 破坏性操作不再自动留备份：删除、导入覆盖、同步覆盖/删包、幽灵清理都直接生效；唯一的备份入口是用户显式「导出」到 `SessionsExport/backup/` |
| I6 | 导入不破坏 seq 稠密性，宁可拒绝 |
| I7 | 不猴补宿主服务，不 `import` DSH 包 |
| I8 | 每个事实只有一个写入方：标题经 `sessionTitle` / `sessionController.rename`，归档经 `workspaceRegistry`，树归属只在本模块 storages |
| I9 | 同步包按 `header.id` 唯一：一个会话在 `SessionsExport` 下只有一个包；导出时清掉同 id 的旧文件名，导入一律覆盖同 id 会话 |
| I10 | 改写会话日志只有一个入口（`gc-clean` 抹悬空子会话登记）：先读原文进内存 → 剔除登记 → 全量重编号 seq 并重映射 `sourceEventSeqs`/`messageSeqs`/`requestSeq` → 回写 → 重读自校验，失败用内存原文写回；日志只有这一个写入口 |
| I11 | 历史图片省略只追加 DSH 原生 `image/offload`，不改写原始消息事件、不删除附件；仅覆盖当前 surface 节点，序号为消息内图片块的零基序号；导入/同步导回/同步写包/回溯 seed/原地回溯全部走同一 planner，已省略的位置绝不重复标记；回溯截掉尾部旧标记时必须按保留上下文补标，不能让分支带着未省略的历史图片继续 |

## 9. 构建、测试与验证

```pwsh
$node = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
& $node build.mjs     # 浏览器半 → client/client.js

```

测试只保留两类，开发期测试（领域投影、轮次图、回溯 seed 组装、命名、可见性等）已移出，留档在 `.build/archive/tests-1.0.2/`：

| 类别 | 范围 | 文件 |
| --- | --- | --- |
| 兼容性探查 | 日志格式：多帧 zstd、头行白名单与退役字段、seq 稠密、cut 推导、标记信封 | `test/kernel.test.mjs` |
| 兼容性探查 | 真实会话日志「解码 → 校验 → 重编码 → 再解码」，本机没有日志时自动跳过 | `test/real-log.test.mjs` |
| 兼容性探查 | 客户端契约：`__ModuleLoader__` 装载、`apply` 的 slot/菜单注册、首屏渲染 | `test/bundle-smoke.mjs` |
| 数据保证 | 会话树存储：节点原样搬运、防环、`index` 插入与重排、颜色校验、删文件夹不连坐 | `test/tree.test.mjs` |
| 数据保证 | 删除管线：删目录 → 摘工作区登记，运行中拒删，不写备份，同步包保留（`keepPackages: false` 才删） | `test/delete.test.mjs` |
| 数据保证 | 同步：包命名、按 id 配对、单项事件前缀判定（忽略尾部 `session/end-seed` 恢复标记）、整体默认方向（两边不一致项按最新真实内容时间 / 单边项按最新真实内容时间 / 同分写包 / 全一致 none）、文件 mtime 不参与方向、默认动作服从方向、动作列固定（第一列写包/删包、第二列导回）、仅本地在导回方向下不动、冲突、删包真删、导回不删源包、子会话跟随父会话、删会话后包保留并显示为「仅包」；导回/写包自动追加原生图片省略标记且不破坏前缀语义 | `test/sync.test.mjs` |
| 数据保证 | 历史图片省略：当前 surface 的用户/工具图片规划、原生事件形状、已有标记去重与幂等、replace 遮蔽节点排除、冷会话 write 句柄追加 + flush、活会话 `Session.append` + flush、显式工具注册；回溯 seed 与原地截断在旧标记被截掉后补标、已有标记不重复、seq/cut 自洽 | `test/images.test.mjs` |
| 数据保证 | 幽灵：磁盘幽灵报告与清理、悬空子会话登记报告（含可还原副本与 `parentLive`）、改写父日志（剔除登记 → 全量重编号并重映射 seq 引用 → 备份 → 重读自校验）、运行中/已加载会话拒绝与 `detach` 卸载、幂等 | `test/maintenance.test.mjs` |

发布物打包：只装 `package.json`、`cordis.patch.yml`、`index.js`、`README.md`、`ARCHITECTURE.md`、`docs/`、`src/`、`client/client.js`，用 `tar -czf` 打成 tgz，经 `plugin_manager.install_bundle` 安装。

## 10. 代码地图

```text
index.js                  装配：能力表 → 工具面 + HTTP 面
cordis.patch.yml          bundle 插入声明
src/kernel/               L0 编解码 / 头行 / 标记 / 种子-cut / 路径
src/domain/               L1 索引 / 总览 / 轮次 / 轮次图 / 谱系 / 树 / 回溯规划 / 图片省略规划 / 事务 / 悬空登记
src/capabilities/         L2 注册表 + 22 条能力 + 共享工具（含 image-offload 追加与修复）
src/surfaces/             L3 tools.js + http.js
client/src/               L4 源码（settings / sidebar / sync / rewind / ui / api / buses / styles）
client/client.js          L4 打包产物（唯一发布文件）
build.mjs                 esbuild 打包脚本
docs/REWIND.md            回溯与分叉的接口与标记规范
docs/GHOST.md             幽灵会话规范（磁盘幽灵 + 悬空子会话登记）
docs/IMAGES.md            历史图片省略规范（原生 image/offload、同步前缀语义）
test/                     单测 + 真实日志回归 + 客户端冒烟
```
