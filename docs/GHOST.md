# 幽灵会话规范

本文件讲两类「幽灵」：怎么产生、DSH 怎么对待它们、`gc` / `gc-clean` 的契约与边界。
工具选择与参数见 `README.md`，分层与接口见 `ARCHITECTURE.md`。

## 1. 两类幽灵

| 类型 | 判定 | 面板表现 |
| --- | --- | --- |
| **磁盘幽灵** | 会话目录存在，`sessionQuery.listSessions()` 查不到 | 侧栏不显示；会话既不能打开也不能删 |
| **悬空子会话登记** | 父日志里 `subagent/catalog` 的 `childId` 在磁盘上没有对应目录 | 父会话的子智能体面板继续列出这条，点开报错 |

两类方向相反：磁盘幽灵是「有实体、无登记」，悬空登记是「有登记、无实体」。

## 2. 悬空登记为什么会产生

- 子智能体面板的数据源就是父日志里的 `subagent/catalog` 事件（`data.childId` /
  `childCreatedAt` / `mode` / `label` / `name`）。事件流是 append-only，DSH 不会因为
  子会话消失而回收登记，也没有删除登记的接口。
- 所以删掉子会话（`session_delete`、批量删、同步里的「删本地」）之后，父会话面板里
  那条登记就悬空了。这是删子会话的唯一副作用；删父会话会级联删子会话，不产生悬空。
- DSH 对这种情况有明确诊断：读子会话报 `subagent/not-found`（`subagent is unavailable`），
  读登记报 `subagent/catalog-diagnostic`（reason = `corrupt` / `unsupported` / `unavailable`）。
  也就是说 DSH 预期会缺件，但只报错、不清理。

## 3. 清理契约（`gc-clean` 收到悬空 childId 时）

1. **只改父日志**，不碰其它会话；父会话正在运行时拒绝（日志正在被追加，改写会打架）。
2. **把原始字节读进内存**（不落盘）：回写失败时用它把父日志原样写回去；
   没有备份文件，也没有「拷回原路径」这一说。
3. 从事件流里剔除该 `childId` 的 `subagent/catalog` 事件，**其余事件原样保留**。
4. **全量重编号** `seq = 0..n-1`，并同步改掉指向别的事件的 seq 引用。DSH 读日志时有两条硬校验：
   - seq 必须稠密：`seq gap (expected N, got M)` 直接抛 `SessionFormatError`；
   - `sourceEventSeqs` 必须指向**本事件之前**、唯一、严格递增的 seq，否则
     `corrupt session log: sourceEventSeqs ranges must contain unique earlier seqs`。

   需要一起重映射的结构性引用字段（`domain/dangling.js` 的白名单）：
   `sourceEventSeqs`（顶层，`tool/result` 指向它的 `tool/call`，成员是数字或 `[start, end]` 区间）、
   `data.messageSeqs`（`session/title` 的命名依据消息）、`data.requestSeq`（`plugin:*` 结果指向它的请求事件）。
   出现白名单之外的「名字以 seq 结尾的数字字段」→ **拒绝改写**（宁可不动也不写坏）。
   引用指向被剔除的事件 → 同样拒绝（语义无法保持）。
⚠️ 第一次实现只重排了顶层 `seq`，漏了这三类引用，DSH 直接把父会话判 corrupt（已按内存原文回滚）；
   自检必须包含 `checkSeqRefs`，不能只查稠密。
5. 按「帧1 = 头行、帧2+ = 全部事件」重新编码（多帧 zstd 拼接），先写临时文件再 rename。
6. **回写后重读自校验**：头行白名单、seq 稠密、种子 invariant、seq 引用（`checkSeqRefs`）、
事件数 = 原数 − 删除数、该 childId 的登记确实没了；任一项不过就用内存原文写回原文件并报错。
7. 清父会话的投影缓存（`storages/session_projcache/sessions/<id>.json`），下次打开从日志重建；
落一条事务 `op: gc-clean-dangling`（含 `removedEvents`、`eventsBefore/After`）。

前置检查：父日志本身必须合格（`checkLog` 通过）才动手——不合格的日志先修再清，否则改完
分不清是新错还是旧错。含压缩块事件（`firstSeq` / `eventCount`）的日志拒绝重编号。

## 5. 生效条件：为什么清完界面还在

- DSH 读投影（子智能体面板就是投影）时，**会话若加载在 Host 内存里**（`ctx.sessions.get(id)` 有对象）
  就服务内存快照 `ctx.sessionProjections.snapshot(live)`——父日志改了它也不认；只有会话不在内存里
  时才按磁盘日志现算。所以「打开着 / 后台标签留着」的父会话，清完必须重启 DSH 才看得到效果。
- 因此 `gc-clean` 默认拒绝改写这种父会话（提示先切到别的会话）；传 `detach: true` 会先 `flush`
  再 `detachEntered`，把它从 Host 会话表卸下（客户端上那个会话会被关闭，下次点开从磁盘重读），
  然后才改写。`gc` 的每项带 `parentLive`，能提前看出要不要先切走。
- 投影缓存文件 `storages/session_projcache/sessions/<id>.json` 删掉只清了磁盘那一份，内存里的存档
  归 DSH 自己管；它不是「界面还在」的主因，主因是上面那条活会话快照。

## 6. 边界与已知缺口

- **同步包不会自动更新**：`SessionsExport/<文件夹>/<标题>-<id8>.jsonl.zstd` 里仍带着旧登记；
  从那个包导回父会话，幽灵会一起回来。要一并消掉就重新导出该会话（覆盖同名包）。
- **还原子会话是另一条路**：从 `SessionsExport/` 里的同步包或你之前显式导出的副本还原；
  把子会话导回去、登记重新有主体，面板自愈（不需要改父日志）。`gc` 报告里的
  `restorable` / `copies` 就是查这个。目前没有「按父会话一键还原全部子会话」的入口。
- **多个父会话登记同一个 childId** 时会一起改写（例如 fork 出来的同族父会话各有一份登记）。
- 只处理显式 ids：`gc` 出报告，清理由调用方决定，工具不自己扫完就删。
