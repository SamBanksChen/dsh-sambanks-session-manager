/** HTTP surface of the session-manager host half. */
export const API = {
  overview: '/api/session-manager/overview',
  action: '/api/session-manager/action',
  export: '/api/session-manager/export',
  tree: '/api/session-manager/tree',
  turnTree: '/api/session-manager/turn-tree',
  rewindOptions: '/api/session-manager/rewind-options',
  importUpload: '/api/session-manager/import-upload',
  deepseekUpload: '/api/session-manager/deepseek-upload',
}

/** Same-origin marker required by the host routes. */
export const TRUST = { 'x-session-manager': '1' }

export async function call(path, init) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { ...TRUST, ...(init && init.headers ? init.headers : {}) },
  })
  let payload = null
  try {
    payload = await response.json()
  } catch (error) {
    payload = null
  }
  if (!response.ok || !payload || payload.ok !== true) {
    throw new Error(payload && payload.error ? payload.error : `HTTP ${response.status}`)
  }
  return payload.data
}

export const loadOverview = () => call(API.overview)

export const act = (action, ids, extra) => {
  const body = { action, ids }
  if (typeof extra === 'boolean') body.backup = extra
  else if (extra && typeof extra === 'object') Object.assign(body, extra)
  return call(API.action, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

export const doExport = (ids) =>
  call(API.export, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ids }),
  })

export const loadTree = (workspaceId) => call(`${API.tree}?workspaceId=${encodeURIComponent(workspaceId)}`)

export const loadTurnTree = (id) => call(`${API.turnTree}?id=${encodeURIComponent(id)}`)

export const loadRewindOptions = (id, turn, messageId) =>
  call(`${API.rewindOptions}?id=${encodeURIComponent(id)}${Number.isInteger(turn) ? `&turn=${turn}` : ''}${messageId ? `&messageId=${encodeURIComponent(messageId)}` : ''}`)

export const editTree = (body) =>
  call(API.tree, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
