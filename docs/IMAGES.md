# 历史图片省略（原生 image/offload）

图片只算一次性输入，不算长期上下文。本模块不删除、不改写日志里的图片块，只往日志末尾追加 DSH 自带的 `image/offload` 事件；DSH 派生模型请求时把被标记的图片换成文字占位，不再读取附件对象。

## 原生事件

```json
{
  "type": "image/offload",
  "seq": 915,
  "time": 1797512900000,
  "data": {
    "targets": [
      { "seq": 141, "imageIndexes": [0] },
      { "seq": 378, "imageIndexes": [0] }
    ]
  }
}
```

- `targets[].seq`：仍是当前 surface 节点的 `user/message` 或 `tool/result` 事件序号。
- `imageIndexes`：只数图片块，按消息内容里的出现顺序从 0 编号，不是 content 数组下标；同一 message 的索引严格递增，不能重复标记已省略的位置。
- 一条事件可以带多个 target；新事件的 `seq` 固定为原日志事件数（接在末尾），所以日志保持稠密、旧事件逐字节不变。
- 这不是插件的 `ignorable` 标记，也不带 `surfaceOp`；它是 DSH 内置消息投影，`@deepseek-ai/dsh-compaction-image-offload` 挂载后生效（DSH 0.3.0-rc.4 默认挂载）。

## 语义

- **永久**：省略记录进入日志后，再看同一份历史（切路由、带图的机器、更大预算）都不会重新发送这些图片。要恢复只能删掉该标记事件或导出新分支。
- **只影响模型请求**：UI/转录仍可看到原始工具结果里的图片引用；`deriveMessages()` 给模型的是文字占位。
- **只处理当前 surface**：被 compaction `replace` 遮蔽的旧节点不是当前上下文，不列入目标。规划器只按日志的 `surfaceOp` 折叠节点，不依赖 DSH 包。
- **幂等**：已有 `image/offload`（以及理论上已标 `offloaded: true` 的持久化块）不会重复标记；没有待标记图片时不追加任何事件。
- **占位文案由 DSH 提供**：固定是「为满足请求图片限额而省略…」，可能带本机规范副本路径（即使对象已缺失）。文案不准确，但不会再触发图片附件读取。

## 触发点

| 场景 | 行为 |
| --- | --- |
| 设置页「导入」 | `importSessionBuffer` 在写入前规划：把当前 surface 上全部未省略图片并入一条原生标记，接在原事件后一起落盘 |
| 同步导回（`backup.sync-import`） | 同上，走同一个 `importSessionBuffer`；源同步包不改。导回后本地 = 原包事件 + 一条标记，原包仍是本地前缀 |
| 同步写包（`backup.sync-export`） | 本地还有未省略图片时，先给本地会话追加一条标记并 flush，再把规范日志写进包；包与本地一致。没有待标记图片时不写会话 |
| 显式修复 `session_offload-images` / HTTP `action=offload-images` | 用于升级前已经落在本机的会话。活会话走 `Session.append` + `sessions.flush`；冷会话用 `sessionPersistence.open(id,'write')` 追加 + flush；正在运行的会话拒绝 |
| 回溯/分叉 `session_rewind` | 原生省略事件只追加在尾部，截到较早轮次时可能落在被删区间。`buildRewindSeed` 与 `buildInPlaceTail` 都在生成的尾部（继承 cut 与 `session-manager/rewind` 之后）重新规划：保留上下文仍有未省略图片就补一条原生标记；前缀里已经覆盖保留图片的标记不重复。新会话 seed 的 `imageMarkerSeq`、原地尾部的 `imageMarkerSeq` 给出补标位置 |

## 同步语义

追加标记对日志来说是合法的新事件，不改变「只追加、前缀判新旧」：

1. 旧包（原始事件）导回后，本地多一条标记 → `local-newer`；写包一次后两边 `same`。
2. 旧本地会话写包前先打标，包和本地同时得到规范形式；之后继续对话只追加普通事件，仍保持包为本地前缀。
3. 已被判 `same` 且两侧都还是未净化的旧原始日志时，同步计划只读、不会改它们；需要写包一次或调用修复工具来净化。写包之后新产生的包都是规范形式。
4. 混用旧版插件另一台机器又对同一会话继续追加时，内存里不会自动把它变成规范形式；先让各自升级并沿正常同步方向合并，不要拿未净化的旧原始日志反向覆盖规范包。

## 验收

`test/images.test.mjs` 覆盖规划、幂等、surface 遮蔽、冷/活会话追加、回溯 seed 与原地截断补标；`test/sync.test.mjs` 覆盖导回追加、写包规范、再写包不重复与前缀判定。

真实会话回归：`session-5101654a` 首次修复后又被回溯两次，旧版回溯把尾部标记连同被删轮次一起截掉，新分支因此复现缺图；1.7.1 起回溯重新规划。当前活跃分支已在 `session-c2c5a5d5-a7f5-4164-864d-f800370ccee7` 上通过活会话 `Session.append` 追加 `seq 927` 标记（24 张），原始事件不变。
