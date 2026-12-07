/**
 * 轻量事务日志：把破坏性操作（删除/导入/幽灵清理）的可逆信息追加到
 * `<DSH_HOME>/storages/session-manager-tx.jsonl`。
 *
 * 不做自动回滚；`doctor` 会把它作为「最近操作」报告，备份文件就是逆操作入口。
 */

import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { dshHome } from '../kernel/paths.js'

/** 事务日志位置。 */
export function transactionFile() {
  return join(dshHome(), 'storages', 'session-manager-tx.jsonl')
}

/** 追加一条事务记录（失败不影响主操作）。 */
export async function recordTransaction(entry) {
  try {
    const file = transactionFile()
    await mkdir(dirname(file), { recursive: true })
    await appendFile(file, `${JSON.stringify({ time: Date.now(), ...entry })}\n`, 'utf8')
  } catch {
    // 事务日志是辅助信息，写不进去不阻断删除/导入。
  }
}

/** 读取最近的事务记录（新的在前）。 */
export async function readTransactions(limit = 50) {
  try {
    const raw = await readFile(transactionFile(), 'utf8')
    const rows = raw
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => {
        try {
          return JSON.parse(line)
        } catch {
          return null
        }
      })
      .filter(Boolean)
    return rows.slice(-Math.max(1, Math.min(1000, Number(limit) || 50))).reverse()
  } catch {
    return []
  }
}
