# dsh-sambanks-session-manager

DSH（DeepSeek Harness）的会话管理插件：接管左侧栏工作区树、提供设置区「会话管理」页、会话导出/导入与同步、回溯/分叉，以及 18 个 `session_*` agent 工具。

一套日志内核、一套读模型、一层能力，同时供 agent 工具与图形界面使用。架构见 [ARCHITECTURE.md](./ARCHITECTURE.md)，回溯语义见 [docs/REWIND.md](./docs/REWIND.md)，幽灵会话见 [docs/GHOST.md](./docs/GHOST.md)。

当前版本 `1.2.0`。以 [MIT 协议](./LICENSE) 开源。

## 功能

**侧栏工作区树**（接管 `sidebar.workspaces`）

- 工作区 → 文件夹 → 会话的树形浏览；同级会话排在子文件夹前面；工作区可拖拽排序。
- 拖拽移动会话/文件夹：会话行按上/下半插到该行前面或后面；文件夹行**中间 50%** 是「移进这个文件夹」，**上下 25%** 是插到它前面/后面。两者都能按拖拽顺序手动排序；跨工作区与拖进自身子孙会被拒绝并闪红。
- 右键菜单：文件夹（新建子文件夹 / 重命名 / 同步… / 颜色 / 删除）、会话（颜色 / 同步… / 删除，删除排在归档之后）、工作区（新建会话 / 新建文件夹 / 重命名 / 删除）。
- 双击标题改名，悬停 0.7 秒显示信息卡片，行内显示运行中/完成未读状态点。
- 归档/改名/新会话在几百毫秒内静默刷新，8 秒轮询兜底。
- 顶部视图菜单的「排序（最近更新 / 手动）」和「已归档」会记进 `<DSH_HOME>/storages/session-manager.json` 的 `view`，刷新页面、重启 DSH 后保持原样。
- 会话与文件夹可上色：文件夹设色后子树被一个圆角框包住并继承该颜色，子项自设颜色优先；颜色只影响显示，不写入日志、不迁移数据。

**设置区「会话管理」**

- 工作区分组列表，每组内「已归档」可折叠。
- 第一行统计（会话 / 已归档 / 工作区），第二行常驻按钮：全选、取消选择、全部导出、导入、官网包导入。
- 会话行右键：归档 / 取消归档 / 导出 / 删除（删除不留备份，也不再问「要不要备份」）。
- 左键拖框多选（`Shift` 增选、`Ctrl/Cmd` 减选）。无标题草稿不显示、不可归档或删除。

**导出 / 导入 / 同步**

- 常规导出（设置页与 `session_export`）：原始日志按会话树路径写到该会话工作区的 `SessionsExport/backup/<文件夹...>/<标题>.jsonl.zstd`；重名才补 id8 或时间戳。这是**唯一的备份入口**，不参与同步，不会被自动导回。
- 导入：选中若干 `.jsonl.zstd` 文件，指定目标工作区，可选覆盖同 id（直接替换，不备份）；目录导入会还原成会话树文件夹。没有「一口气导入整个 SessionsExport」的入口。
- 官网包导入：选择 `deepseek_data-*.zip`，扫描后勾选对话导入（一律新 id，不覆盖）。
- 同步（右侧栏文件夹/会话右键「同步…」）：只读写 `SessionsExport/<树文件夹...>/` 下的同步包，一个会话一个 `<标题>-<id8>.jsonl.zstd`。按包内会话 id 配对，**方向看内容不看文件时间**：会话日志只追加，包内容是本地前缀 → 写包；本地内容是包前缀 → 导回；互不为前缀 → 「两侧都改过」。
- **一次同步只有一个整体方向**：能确定的项（本地较新 / 仅本地 / 包较新）定方向，「仅包」这种内容判不出来的项跟着走——写包方向下当过期包删掉，导回方向下跟着导回；两类证据同时出现才算混合，逐项按自己状态走。
- 面板把每张卡片整块涂成方向色（蓝=写包、青=导回；删包只有按钮是红的），点一行就在两个方向间切换；顶部「全部」把能走同一方向的项一次设好。反向只发生在两侧都有同 id 的项上（写包 ↔ 导回、删包 ↔ 导回）；仅本地没有包，「导回」按钮照常可选（只为和其他行对齐），但选了就是不执行——这一项等于不动，也不会删本地。与判断方向相反的项，执行前要再点一次确认。同步不会单独删掉本地会话。
- 子智能体会话不单独决策：父会话定了方向，子会话跟着走；父会话「一致」时才逐条列出自己的方向。
  - 子智能体会话跟在父会话下面单独列出，每个也能选方向；父会话选删除类方向时子行会一起选上。

**回溯 / 分叉**

- 入口在助手消息操作行；中断的轮次没有 durable messageId，由轮次尾部按钮兜底。
- 最近一轮：源会话内容留在内存里（不落盘）后删除源会话，用新 id 顶替其位置，失败时按原样写回；更早轮次或带附件的消息：保留源会话，新 id 从目标轮之前开始。
- 新分支是独立会话（不写 `parentSession`），直接打开，原提问填进输入框但不自动发送。
- 完整语义、边界与失败恢复见 [docs/REWIND.md](./docs/REWIND.md)。

## 安装

从预打包的 tgz 安装：

```pwsh
# 在工作区根目录
plugin_manager → install_bundle
# target: <工作区>\modules\dsh-sambanks-session-manager-1.2.0.tgz
```

从源码安装（克隆本仓库后）：

```pwsh
& $node build.mjs          # 先构建浏览器半 → client/client.js
pnpm pack                  # 产出 dsh-sambanks-session-manager-<版本>.tgz
# 再用 plugin_manager → install_bundle 指向该 tgz
```

不要从源码目录直接装（会记成 `link:`，卸载时可能连带清空源目录）。

## agent 工具

工具前缀由 `index.js` 的 `DEFAULT_TOOL_PREFIX` 决定（默认 `session_`），可用插件配置 `toolPrefix` 覆盖。

| 工具 | 作用 |
| --- | --- |
| `session_list` | 列会话（当前工作区 / 全部） |
| `session_overview` | 按工作区给出会话总览（含归档数与隐藏草稿数） |
| `session_read` | 按轮次读会话内容 |
| `session_lineage` | 谱系：祖先链与同家族会话 |
| `session_rename` | 改名（写用户标题） |
| `session_archive` | 归档 / 取消归档（单个或批量，草稿拒绝） |
| `session_delete` | 删除（不留备份，级联子代理并删掉它们的同步包，运行中拒绝）；GUI 删完会自己重拉会话列表，删的若是当前打开的会话就切到别的会话 |
| `session_export` | 常规备份：按树路径导出原始日志到 `SessionsExport/backup/` |
| `session_scan-deepseek` | 扫描官网导出 zip，列出可导入对话 |
| `session_import-deepseek` | 从官网导出 zip 导入选中对话 |
| `session_tree` | 读某工作区会话树（节点 + 已挂入会话 + 颜色） |
| `session_tree-edit` | 改树：新建文件夹 / 改名 / 删除 / 移动 / 挂入 / 移出 / 上色 |
| `session_rewind-options` | 回溯候选信息：目标轮、附件、模型/强度/权限、同族分支数 |
| `session_rewind` | 回溯/分叉：`mode=replace` 删除源会话，`mode=fork` 保留；`defer=true` 只返回草稿 |
| `session_turn-tree` | 家族轮次图数据（前缀去重、分叉、ghost、当前路径） |
| `session_doctor` | 自检头行 / seq 稠密 / 种子 cut / 半删目录 / 树悬空节点 |
| `session_gc` | 幽灵报告（两类，只读）：磁盘幽灵 + 悬空子会话登记（父日志登记了、子会话已不在） |
| `session_gc-clean` | 按显式 ids 清理幽灵（不留备份）：删幽灵目录 / 抹掉父日志里的悬空登记并全量重编号，失败用内存里的原文写回；父会话还加载在内存里时默认拒绝，`detach=true` 先卸载再改 |

> 按文件选择的「导入」和同步（`/sync-plan`、`/sync-apply`）只走 GUI，不注册成 agent 工具：agent 拿到一批文件没法逐个挑，误操作会一口气读入大量老会话。

## 数据位置

| 数据 | 路径 |
| --- | --- |
| 会话日志 | `<DSH_HOME>/sessions/<project>/<sessionId>/session.v4.jsonl.zstd` |
| 会话树与颜色 | `<DSH_HOME>/storages/session-manager.json` |
| 操作事务日志 | `<DSH_HOME>/storages/session-manager-tx.jsonl` |
| 同步包 | `<工作区>/SessionsExport/<树文件夹...>/<标题>-<id8>.jsonl.zstd` |
| 常规导出的备份 | `<工作区>/SessionsExport/backup/`（只有用户显式导出才会写这里） |

`<DSH_HOME>` 取环境变量 `DSH_HOME`，未设置时用 `~/.dsh`。

## 开发

```pwsh
$node = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"

& $node build.mjs     # 构建浏览器半 → client/client.js
& $node --test        # 39 项（含同步方向前缀判定/删包/子会话跟随、删除连坐同步包、幽灵登记改写）
```

改客户端后必须重新构建，不要直接改 `client/client.js`。

## 目录

```text
index.js                  装配：能力表 → 工具面 + HTTP 面
src/kernel/               L0 编解码 / 头行 / 标记 / 种子-cut / 路径
src/domain/               L1 索引 / 总览 / 轮次 / 轮次图 / 谱系 / 树 / 回溯规划
src/capabilities/         L2 注册表 + 21 条能力（含只走 GUI 的导入与同步）
src/surfaces/             L3 agent 工具 + /api/session-manager/*
client/src/               L4 浏览器半源码（settings / sidebar / sync / rewind / ui / api / styles）
client/client.js          L4 打包产物（唯一发布文件）
build.mjs                 esbuild 打包脚本
docs/REWIND.md            回溯/分叉规范
docs/GHOST.md             幽灵会话规范（磁盘幽灵 + 悬空子会话登记）
test/                     日志格式兼容探查 + 真实日志回归 + 数据保证 + 客户端冒烟
```

## 边界

- 不做会话搜索。本模块接管左侧栏时把 DSH 原生的搜索框一起遮蔽了，而原生搜索本身较弱；把它塞回会话树只会让树的功能越来越杂。要搜会话请另装专门的搜索插件。
- 不做置顶/收藏（交给会话树）、跨工作区移动会话、完整家族版本树。
- 同步只做「按会话 id / 包」的镜像：方向由事件前缀判定（追加关系），不靠 mtime；两侧互不为前缀时判冲突，默认保留本地并写包，需要时可手动选「用包覆盖」。
- 不 `import` DSH 包、不猴补宿主服务；所有能力经 `ctx` 注入。
- 回溯不能同 id 重建活会话，因此不可逆回溯一律用新 id 顶替；被删除的活会话，其 agent 注册项会保留到 DSH 重启或插件重载。
- 回溯只编辑纯文本，带附件的消息强制走分叉；上下文预算检查、同家族运行中轮次扫描尚未实现。
