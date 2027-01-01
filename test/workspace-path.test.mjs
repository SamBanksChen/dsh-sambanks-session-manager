/**
 * 工作区主目录解析：兼容 DSH 0.4 前（workspace.path）后（environments.mainDirectory）
 * 两种 Workspace 形态，并校验总览仍把工作区目录带给界面。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'

import { workspacePathOf } from '../src/kernel/paths.js'
import { buildOverview } from '../src/domain/overview.js'

test('workspacePathOf：旧宿主 Workspace 自带 path 时直接使用', () => {
  assert.equal(workspacePathOf(undefined, { path: 'D:/ws' }), 'D:/ws')
  assert.equal(workspacePathOf({ environments: { mainDirectory: () => 'X:/other' } }, { path: 'D:/ws' }), 'D:/ws')
})

test('workspacePathOf：DSH 0.4 经 environments.mainDirectory(defaultEnvironmentId) 取主目录', () => {
  const calls = []
  const registry = {
    environments: {
      mainDirectory: (id) => {
        calls.push(id)
        return 'D:/ws'
      },
    },
  }
  assert.equal(workspacePathOf(registry, { id: 'ws-1', defaultEnvironmentId: 'env-1' }), 'D:/ws')
  assert.deepEqual(calls, ['env-1'])
})

test('workspacePathOf：拿不到目录时返回空串', () => {
  assert.equal(workspacePathOf(undefined, null), '')
  assert.equal(workspacePathOf(undefined, undefined), '')
  assert.equal(workspacePathOf({}, { id: 'ws-1' }), '')
  assert.equal(workspacePathOf({ environments: {} }, { id: 'ws-1', defaultEnvironmentId: 'env-1' }), '')
  assert.equal(workspacePathOf({ environments: { mainDirectory: () => '' } }, { id: 'ws-1', defaultEnvironmentId: 'env-1' }), '')
  assert.equal(
    workspacePathOf(
      { environments: { mainDirectory: () => { throw new Error('找不到 environment') } } },
      { id: 'ws-1', defaultEnvironmentId: 'env-1' },
    ),
    '',
  )
})

test('buildOverview：新形态工作区仍带 path，会话按工作区归组', async () => {
  const base = join(process.cwd(), '.build', 'tmp')
  await mkdir(base, { recursive: true })
  process.env.DSH_HOME = await mkdtemp(join(base, 'overview-home-'))
  const header = { type: 'session', version: 4, id: 'session-overview-1', createdAt: 1, cwd: 'D:/ws', isSeeded: false, delegationDepth: 0 }
  const ctx = {
    get: (key) => {
      if (key === 'sessionQuery') {
        return { listSessions: async () => [{ header, live: false, persisted: true }] }
      }
      if (key === 'workspaceRegistry') {
        return {
          list: () => [{ id: 'ws-1', title: 'WS', defaultEnvironmentId: 'env-1', sessionIds: [header.id] }],
          environments: { mainDirectory: (id) => (id === 'env-1' ? 'D:/ws' : '') },
        }
      }
      return undefined
    },
  }
  const overview = await buildOverview(ctx)
  assert.equal(overview.workspaces.length, 1)
  assert.equal(overview.workspaces[0].path, 'D:/ws')
  assert.equal(overview.workspaces[0].sessions.length, 1)
  assert.equal(overview.ungrouped.length, 0)
})
