/**
 * 真实日志回归：直接对磁盘上的会话日志跑「解码 → 校验 → 重编码 → 再解码」。
 * 没有日志的环境自动跳过；有日志但在某份上失败就是硬失败。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { parseLog, encodeLog, decodeLog } from '../src/kernel/codec.js'
import { checkLog } from '../src/kernel/seed.js'
import { dshHome } from '../src/kernel/paths.js'

const LOG_NAME = /^session(\.v\d+)?\.jsonl(\.zstd)?$/

/** 找几个真实会话日志。 */
async function sampleLogs(limit = 5) {
  const root = join(dshHome(), 'sessions')
  const found = []
  let projects = []
  try {
    projects = await readdir(root, { withFileTypes: true })
  } catch {
    return found
  }
  for (const project of projects) {
    if (!project.isDirectory()) continue
    let sessionDirs = []
    try {
      sessionDirs = await readdir(join(root, project.name), { withFileTypes: true })
    } catch {
      continue
    }
    for (const dir of sessionDirs) {
      if (found.length >= limit) return found
      if (!dir.isDirectory()) continue
      const sessionDir = join(root, project.name, dir.name)
      let files = []
      try {
        files = await readdir(sessionDir, { withFileTypes: true })
      } catch {
        continue
      }
      const log = files.find((file) => LOG_NAME.test(file.name))
      if (log) found.push({ id: dir.name, path: join(sessionDir, log.name) })
    }
  }
  return found
}

test('真实日志：解码、校验、重编码后事件完全一致', async (t) => {
  const samples = await sampleLogs(5)
  if (samples.length === 0) {
    t.skip('本机没有可用的会话日志')
    return
  }
  for (const sample of samples) {
    const buffer = await readFile(sample.path)
    const decoded = decodeLog(buffer)
    assert.equal(decoded.skipped, 0, `${sample.id} 有解不出来的帧`)

    const parsed = parseLog(buffer)
    const check = checkLog(parsed.header, parsed.events)
    assert.equal(check.ok, true, `${sample.id} 校验失败：${check.errors.join('；')}`)

    const reencoded = encodeLog(parsed.header, parsed.events)
    const again = parseLog(reencoded)
    assert.deepEqual(again.header, parsed.header, `${sample.id} 头行重编码不一致`)
    assert.deepEqual(again.events, parsed.events, `${sample.id} 事件重编码不一致`)
  }
})
