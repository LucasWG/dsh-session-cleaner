/**
 * Host half of the DeepSeek Harness session cleaner.
 *
 * The Harness archives a session but keeps its log forever, and deleting a
 * Workspace only unregisters it: both leave conversation data on disk. This
 * half exposes authenticated routes that permanently remove a session (and its
 * subagent sessions) or a whole Workspace together with its sessions: the
 * JSONL log directories, the projection-cache records, and every sidebar
 * reference.
 *
 * Only public Host services are used: `ctx.sessionPersistence` for the stored
 * log location, `ctx.workspaceRegistry` for references, and `ctx.sessions` /
 * `ctx.agents` to refuse work that is still running. No Harness package is
 * patched.
 *
 * @module dsh-session-cleaner
 */

import { readdir, rm, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

/** Exact path serving one permanent session deletion. */
export const DELETE_PATH = '/plugins/dsh-session-cleaner/delete'

/** Exact path serving one Workspace-and-sessions deletion. */
export const DELETE_WORKSPACE_PATH = '/plugins/dsh-session-cleaner/delete-workspace'

/** Exact path serving a batch of permanent session deletions. */
export const DELETE_MANY_PATH = '/plugins/dsh-session-cleaner/delete-many'

/** Exact path listing the identities the persistence backend still stores. */
export const STORED_PATH = '/plugins/dsh-session-cleaner/stored'

/** Largest accepted request body; the payload is one identity. */
const MAX_BODY_BYTES = 2048

/** One physical Session log generation inside a session-owned directory. */
const GENERATION_LOG = /^session\.v\d+\.jsonl(?:\.zstd)?$/

/** The only non-log entry a session-owned directory may hold. */
const WRITE_LOCK = 'session.lock'

/** Cache-file-safe session id; unsafe ids skip the projection-cache cleanup. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/

/** A refusal with a stable code the Client can translate. */
export class CleanerError extends Error {
  /**
   * @param code - stable failure code.
   * @param message - operator-facing reason.
   * @param details - optional structured facts.
   */
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'CleanerError'
    this.code = code
    this.details = details
  }
}

/**
 * Read the configured projection-cache domain root.
 * @param config - optional Loader `config` object.
 * @returns absolute root holding the `sessions/` record directory.
 */
export function projectionCacheRoot(config) {
  const configured = typeof config?.projectionCacheRoot === 'string'
    ? config.projectionCacheRoot.trim()
    : ''
  if (configured.length > 0) return resolve(configured)
  const home = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
  return join(home, 'storages', 'session_projcache')
}

/**
 * Which Host service still holds one Session.
 * @param ctx - Host context.
 * @param id - session identity.
 * @returns the Session store and Agent registrations and whether the Agent is running.
 */
function liveFacts(ctx, id) {
  const agent = ctx.get('agents')?.get?.(id)
  return {
    session: ctx.get('sessions')?.get?.(id) !== undefined,
    agent: agent !== undefined,
    running: agent?.status === 'running',
  }
}

/**
 * Read every stored Session header, preferring the query service and falling
 * back to a direct persistence listing.
 * @param ctx - Host context.
 * @returns stored headers, in no promised order.
 */
async function storedHeaders(ctx) {
  const query = ctx.get('sessionQuery')
  if (query?.listSessions !== undefined) {
    try {
      return (await query.listSessions()).map(record => record.header)
    } catch {
      // A query-index failure must not block deletion; the persistence listing
      // is authoritative and needs no index.
    }
  }
  const persistence = ctx.get('sessionPersistence')
  return (await persistence.list()).map(snapshot => snapshot.header)
}

/**
 * Collect every subagent Session below `root`, following direct-parent links
 * through subagent-origin children only. Side conversations and forks are
 * independent conversations, so they are not descendants.
 * @param headers - every stored header.
 * @param root - Session whose descendants are collected.
 * @returns descendant identities, children before their own children.
 */
function subagentDescendants(headers, root) {
  const children = new Map()
  for (const header of headers) {
    if (header.origin !== 'subagent' || header.parentSession === undefined) continue
    const siblings = children.get(header.parentSession)
    if (siblings === undefined) children.set(header.parentSession, [header.id])
    else siblings.push(header.id)
  }
  const descendants = []
  const seen = new Set([root])
  const pending = [...(children.get(root) ?? [])]
  while (pending.length > 0) {
    const id = pending.shift()
    if (seen.has(id)) continue
    seen.add(id)
    descendants.push(id)
    pending.push(...(children.get(id) ?? []))
  }
  return descendants
}

/**
 * Plan the removal of one stored Session's directory, refusing any layout that
 * is not the JSONL backend's own session-owned directory.
 * @param ctx - Host context.
 * @param id - session identity.
 * @returns the directory to remove, or `null` when the session has no log.
 */
async function planRemoval(ctx, id) {
  const persistence = ctx.get('sessionPersistence')
  const snapshot = await persistence.stat(id)
  if (snapshot === undefined) return null
  const location = snapshot.location
  if (location === undefined || location.kind !== 'jsonl' || typeof location.path !== 'string') {
    throw new CleanerError(
      'unsupported-backend',
      'this deployment does not use the JSONL session backend, so the plugin cannot locate the stored log',
      { sessionId: id },
    )
  }
  if (!GENERATION_LOG.test(basename(location.path))) {
    throw new CleanerError(
      'unsafe-layout',
      `refusing to delete "${location.path}": it is not a session log artifact`,
      { sessionId: id, path: location.path },
    )
  }
  const directory = dirname(location.path)
  const entries = await readdir(directory).catch((error) => {
    if (error?.code === 'ENOENT') return []
    throw error
  })
  for (const name of entries) {
    if (name === WRITE_LOCK || GENERATION_LOG.test(name)) continue
    throw new CleanerError(
      'unsafe-layout',
      `refusing to delete "${directory}": it contains an unexpected entry "${name}"`,
      { sessionId: id, path: directory },
    )
  }
  return directory
}

/**
 * Remove every durable reference to one deleted Session: Workspace accounts,
 * the registry-global archive set, and the pin set.
 * @param ctx - Host context.
 * @param ids - deleted Session identities.
 */
async function forgetReferences(ctx, ids) {
  const registry = ctx.get('workspaceRegistry')
  if (registry === undefined) return
  for (const id of ids) {
    for (const workspace of registry.list()) {
      try {
        // Unconditional: detachSession is idempotent and also prunes a stale
        // candidate whose stored header disappeared with the log.
        await workspace.detachSession(id)
      } catch (error) {
        ctx.logger?.warn?.(`session-cleaner: removed "${id}" but Workspace "${workspace.id}" still references it:`, error)
      }
    }
    try {
      await registry.unarchiveSession(id)
    } catch (error) {
      ctx.logger?.warn?.(`session-cleaner: removed "${id}" but it stayed in the archive set:`, error)
    }
    try {
      await registry.unpinSession(id)
    } catch (error) {
      ctx.logger?.warn?.(`session-cleaner: removed "${id}" but it stayed in the pin set:`, error)
    }
  }
}

/**
 * Delete the durable projection checkpoint for one Session. The cache is a
 * fold shortcut that keeps projection values such as the title, so it is
 * conversation-derived data that must not outlive the log.
 * @param root - projection-cache domain root.
 * @param id - deleted Session identity.
 */
async function forgetProjectionCheckpoint(root, id) {
  if (!SAFE_ID.test(id)) return
  const file = join(root, 'sessions', `${id}.json`)
  try {
    await unlink(file)
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn(`[dsh-session-cleaner] projection checkpoint "${file}" was not removed:`, error)
    }
  }
}

/**
 * Archive one Session that still starts turns, so the archive admission gate
 * stops every later model step before its log disappears. A Session that has
 * work in progress is refused instead of stopped, because deleting is not a
 * reason to discard someone's running job.
 * @param ctx - Host context.
 * @param id - session identity.
 */
async function ensureArchived(ctx, id) {
  const registry = ctx.get('workspaceRegistry')
  if (registry.archivedSessionIds.includes(id)) return
  try {
    await registry.archiveSession(id)
  } catch (error) {
    if (error?.name === 'WorkspaceActiveSessionError') {
      throw new CleanerError(
        'session-active',
        'the session has work in progress; stop it before deleting it',
        { sessionId: id, activity: error.activity },
      )
    }
    if (error?.name === 'WorkspaceUnknownSessionError') {
      throw new CleanerError('session-not-found', 'the session is not stored in this Harness', { sessionId: id })
    }
    throw error
  }
}

/**
 * Refuse one Session tree whose Agent is still running a turn. An idle live
 * Session is deletable: it is archived first, so the open tab cannot start a
 * new turn against the removed log.
 * @param ctx - Host context.
 * @param ids - every Session the operation will remove.
 */
function assertNotRunning(ctx, ids) {
  for (const id of ids) {
    if (liveFacts(ctx, id).running) {
      throw new CleanerError(
        'session-running',
        'the session still has a running turn; wait for it to stop',
        { sessionId: id },
      )
    }
  }
}

/**
 * Permanently remove many Sessions and their subagent trees in one operation.
 *
 * Every root is archived first when needed (that is what prevents later
 * turns), running work is refused before the first write, and every planned
 * layout is validated before the first removal so an unsafe or unsupported
 * store changes nothing. Ids the Host no longer stores are skipped.
 * @param ctx - Host context.
 * @param sessionIds - Sessions to remove.
 * @param options - optional projection-cache root and pre-read headers.
 * @returns removal facts for the Client.
 */
export async function deleteSessions(ctx, sessionIds, options = {}) {
  if (!Array.isArray(sessionIds) || sessionIds.length === 0) {
    throw new CleanerError('bad-request', 'a non-empty list of session ids is required')
  }
  if (sessionIds.length > 500) {
    throw new CleanerError('bad-request', 'at most 500 sessions can be deleted at once')
  }
  const roots = []
  const missing = []
  for (const id of new Set(sessionIds)) {
    if (typeof id !== 'string' || id.trim().length === 0 || id.length > 512 || id.includes('\0')) {
      throw new CleanerError('bad-request', 'every session id must be a non-empty string without NUL')
    }
    roots.push(id)
  }
  const persistence = ctx.get('sessionPersistence')
  const registry = ctx.get('workspaceRegistry')
  if (persistence === undefined || registry === undefined) {
    throw new CleanerError('unavailable', 'session persistence and the Workspace registry are not mounted')
  }
  const headers = options.headers ?? await storedHeaders(ctx)
  const known = new Set(headers.map(item => item.id))
  const existing = []
  for (const id of roots) {
    if (known.has(id) || liveFacts(ctx, id).session) {
      existing.push(id)
      continue
    }
    // A damaged or unlisted header can still have a durable log; only an id
    // with no log and no live Session counts as already gone.
    if (await persistence.stat(id) !== undefined) existing.push(id)
    else missing.push(id)
  }
  const targets = []
  const seen = new Set()
  for (const root of existing) {
    for (const id of [...subagentDescendants(headers, root), root]) {
      if (seen.has(id)) continue
      seen.add(id)
      targets.push(id)
    }
  }
  assertNotRunning(ctx, targets)
  for (const root of existing) await ensureArchived(ctx, root)
  const plan = []
  for (const id of targets) {
    plan.push({ id, directory: await planRemoval(ctx, id) })
  }

  const cacheRoot = options.projectionRoot ?? projectionCacheRoot()
  const finished = []
  try {
    for (const step of plan) {
      if (step.directory !== null) await rm(step.directory, { recursive: true, force: true })
      finished.push(step.id)
    }
  } catch (error) {
    await forgetReferences(ctx, finished)
    await Promise.all(finished.map(id => forgetProjectionCheckpoint(cacheRoot, id)))
    throw new CleanerError(
      'delete-failed',
      `removal stopped after ${finished.length} of ${plan.length} session(s): ${error instanceof Error ? error.message : String(error)}`,
      { removed: finished },
    )
  }

  const cleanup = [...targets, ...missing]
  await forgetReferences(ctx, cleanup)
  await Promise.all(cleanup.map(id => forgetProjectionCheckpoint(cacheRoot, id)))
  return {
    removedSessions: plan.filter(step => step.directory !== null).length,
    removedSubagents: targets.length - existing.length,
    hiddenIds: [...targets, ...missing],
    skipped: missing.length,
  }
}

/**
 * Permanently remove one Session and its subagent Sessions.
 * @param ctx - Host context.
 * @param sessionId - Session to remove.
 * @param options - optional projection-cache root.
 * @returns removal facts for the Client.
 */
export async function deleteSession(ctx, sessionId, options = {}) {
  if (typeof sessionId !== 'string' || sessionId.trim().length === 0 || sessionId.length > 512) {
    throw new CleanerError('bad-request', 'a non-empty session id is required')
  }
  if (sessionId.includes('\0')) throw new CleanerError('bad-request', 'the session id must not contain NUL')
  const result = await deleteSessions(ctx, [sessionId], options)
  return {
    deleted: result.removedSessions > 0,
    removedSessions: result.removedSessions,
    removedSubagents: result.removedSubagents,
    hiddenIds: result.hiddenIds,
  }
}

/**
 * Permanently remove one Workspace registration together with every Session
 * it accounts for. The project directory and its files are never touched.
 * @param ctx - Host context.
 * @param workspaceId - Workspace registration to remove.
 * @param options - optional projection-cache root.
 * @returns removal facts for the Client.
 */
export async function deleteWorkspace(ctx, workspaceId, options = {}) {
  if (typeof workspaceId !== 'string' || workspaceId.trim().length === 0 || workspaceId.length > 512) {
    throw new CleanerError('bad-request', 'a non-empty Workspace id is required')
  }
  const registry = ctx.get('workspaceRegistry')
  if (registry === undefined) throw new CleanerError('unavailable', 'the Workspace registry is not mounted')
  const workspace = registry.list().find(candidate => String(candidate.id) === workspaceId)
  if (workspace === undefined) {
    throw new CleanerError('workspace-not-found', 'the Workspace is not registered in this Harness', { workspaceId })
  }
  const ids = [...workspace.sessionIds]
  if (ids.length === 0) {
    await registry.delete(workspace.id)
    return {
      deleted: true, workspaceId, removedSessions: 0, removedWorkspaces: 1, hiddenIds: [],
    }
  }
  const removed = await deleteSessions(ctx, ids, options)
  await registry.delete(workspace.id)
  return {
    deleted: true,
    workspaceId,
    removedSessions: removed.removedSessions,
    removedWorkspaces: 1,
    hiddenIds: removed.hiddenIds,
  }
}

/**
 * Read one JSON request body without buffering more than the accepted limit.
 * @param request - incoming HTTP request.
 * @returns the parsed body.
 */
function readJsonBody(request) {
  return new Promise((resolveBody, rejectBody) => {
    let size = 0
    let settled = false
    const chunks = []
    const fail = (error) => {
      if (settled) return
      settled = true
      rejectBody(error)
    }
    request.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        fail(new CleanerError('bad-request', 'request body is too large'))
        return
      }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })
    request.on('end', () => {
      if (settled) return
      settled = true
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        rejectBody(new CleanerError('bad-request', 'request body must be JSON'))
      }
    })
    request.on('error', fail)
  })
}

/**
 * Write one JSON response unless the socket already closed.
 * @param response - outgoing HTTP response.
 * @param status - HTTP status code.
 * @param body - JSON-serializable payload.
 * @param headOnly - omit the body for a HEAD request.
 */
function sendJson(response, status, body, headOnly = false) {
  if (response.headersSent || response.writableEnded) return
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(headOnly ? undefined : JSON.stringify(body))
}

/** Map one failure to its HTTP status. */
function statusOf(code) {
  switch (code) {
    case 'bad-request': return 400
    case 'session-running':
    case 'session-active':
    case 'session-not-found':
    case 'workspace-not-found':
    case 'unsupported-backend':
    case 'unsafe-layout': return 409
    case 'unavailable': return 503
    default: return 500
  }
}

/**
 * Run one route body under the common method, parse, and failure handling.
 * @param request - incoming HTTP request.
 * @param response - outgoing HTTP response.
 * @param operation - body-performing operation.
 */
async function answer(request, response, operation) {
  if (request.method !== 'POST') {
    sendJson(response, 405, { ok: false, code: 'method-not-allowed', message: 'use POST' })
    return
  }
  try {
    const body = await readJsonBody(request)
    const result = await operation(body)
    sendJson(response, 200, { ok: true, ...result })
  } catch (error) {
    const code = error instanceof CleanerError ? error.code : 'delete-failed'
    const message = error instanceof Error ? error.message : String(error)
    if (!(error instanceof CleanerError)) {
      console.error('[dsh-session-cleaner] deletion failed:', error)
    }
    const details = error instanceof CleanerError ? error.details : {}
    sendJson(response, statusOf(code), { ok: false, code, message, ...details })
  }
}

/**
 * Register the permanent-deletion routes.
 * @param ctx - Host context owning the web server.
 * @param config - optional Loader row configuration.
 */
export function apply(ctx, config) {
  const projectionRoot = projectionCacheRoot(config)
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: DELETE_PATH,
    auth: 'required',
    handler: (request, response) => answer(request, response, async body =>
      await deleteSession(ctx, body?.sessionId, { projectionRoot })),
  }), 'dsh-session-cleaner: delete route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: DELETE_WORKSPACE_PATH,
    auth: 'required',
    handler: (request, response) => answer(request, response, async body =>
      await deleteWorkspace(ctx, body?.workspaceId, { projectionRoot })),
  }), 'dsh-session-cleaner: delete workspace route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: DELETE_MANY_PATH,
    auth: 'required',
    handler: (request, response) => answer(request, response, async body =>
      await deleteSessions(ctx, body?.sessionIds, { projectionRoot })),
  }), 'dsh-session-cleaner: delete many route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: STORED_PATH,
    auth: 'required',
    handler: async (request, response) => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendJson(response, 405, { ok: false, code: 'method-not-allowed', message: 'use GET' })
        return
      }
      try {
        const persistence = ctx.get('sessionPersistence')
        if (persistence === undefined) {
          throw new CleanerError('unavailable', 'session persistence is not mounted')
        }
        const ids = (await persistence.list()).map(snapshot => snapshot.header.id)
        sendJson(response, 200, { ok: true, ids }, request.method === 'HEAD')
      } catch (error) {
        const code = error instanceof CleanerError ? error.code : 'delete-failed'
        sendJson(response, statusOf(code), {
          ok: false,
          code,
          message: error instanceof Error ? error.message : String(error),
        }, request.method === 'HEAD')
      }
    },
  }), 'dsh-session-cleaner: stored ids route')
}

/** The web server is the only service needed at load; the rest are read per request. */
export const inject = ['webServer']
