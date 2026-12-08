/**
 * Host half of the DeepSeek Harness session cleaner.
 *
 * The Harness archives a session but keeps its log forever. This half exposes
 * one authenticated route that permanently removes an archived session and its
 * subagent sessions: the JSONL log directories, the projection-cache record,
 * and every sidebar reference (Workspace membership, archive set, pin set).
 *
 * Only public Host services are used: `ctx.sessionPersistence` for the stored
 * log location, `ctx.workspaceRegistry` for references, and `ctx.sessions` /
 * `ctx.agents` to refuse a session a running Agent still owns. No Harness
 * package is patched.
 *
 * @module dsh-session-cleaner
 */

import { readdir, rm, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

/** Exact path serving one permanent-deletion request. */
export const DELETE_PATH = '/plugins/dsh-session-cleaner/delete'

/** Largest accepted request body; the payload is one session id. */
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
 * Permanently remove one archived Session and its subagent Sessions.
 *
 * Admission: the Session must be archived, and neither it nor any subagent
 * Session below it may have a live Agent. Every planned layout is validated
 * before the first removal, so an unsafe or unsupported store changes
 * nothing.
 * @param ctx - Host context.
 * @param sessionId - archived Session to remove.
 * @param options - optional projection-cache root.
 * @returns removal facts for the Client.
 */
export async function deleteArchivedSession(ctx, sessionId, options = {}) {
  if (typeof sessionId !== 'string' || sessionId.trim().length === 0 || sessionId.length > 512) {
    throw new CleanerError('bad-request', 'a non-empty session id is required')
  }
  if (sessionId.includes('\0')) throw new CleanerError('bad-request', 'the session id must not contain NUL')
  const persistence = ctx.get('sessionPersistence')
  const registry = ctx.get('workspaceRegistry')
  if (persistence === undefined || registry === undefined) {
    throw new CleanerError('unavailable', 'session persistence and the Workspace registry are not mounted')
  }
  if (!registry.archivedSessionIds.includes(sessionId)) {
    throw new CleanerError(
      'session-not-archived',
      'archive the session before deleting it permanently',
      { sessionId },
    )
  }
  const rootFacts = liveFacts(ctx, sessionId)
  if (rootFacts.running) {
    throw new CleanerError('session-running', 'the session still has a running turn; wait for it to stop', { sessionId })
  }
  if ((rootFacts.session || rootFacts.agent) && options.force !== true) {
    throw new CleanerError(
      'session-live',
      'the session is still open in the running Harness; deleting it will invalidate that tab',
      { sessionId, force: true },
    )
  }
  const headers = await storedHeaders(ctx)
  const descendants = subagentDescendants(headers, sessionId)
  for (const id of descendants) {
    const facts = liveFacts(ctx, id)
    if (facts.running) {
      throw new CleanerError('session-running', 'a subagent session still has a running turn', { sessionId: id })
    }
    if ((facts.session || facts.agent) && options.force !== true) {
      throw new CleanerError(
        'session-live',
        'a subagent session is still open in the running Harness; deleting it will invalidate that tab',
        { sessionId: id, root: sessionId, force: true },
      )
    }
  }
  const targets = [...descendants, sessionId]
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

  await forgetReferences(ctx, targets)
  await Promise.all(targets.map(id => forgetProjectionCheckpoint(cacheRoot, id)))
  return {
    deleted: plan.some(step => step.id === sessionId && step.directory !== null),
    removedSessions: finished.length,
    removedSubagents: descendants.length,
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
    case 'session-live':
    case 'session-running':
    case 'session-not-archived':
    case 'unsupported-backend':
    case 'unsafe-layout': return 409
    case 'unavailable': return 503
    default: return 500
  }
}

/**
 * Register the permanent-deletion route.
 * @param ctx - Host context owning the web server.
 * @param config - optional Loader row configuration.
 */
export function apply(ctx, config) {
  const projectionRoot = projectionCacheRoot(config)
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: DELETE_PATH,
    auth: 'required',
    handler: async (request, response) => {
      if (request.method !== 'POST') {
        sendJson(response, 405, { ok: false, code: 'method-not-allowed', message: 'use POST' })
        return
      }
      try {
        const body = await readJsonBody(request)
        const sessionId = body?.sessionId
        const result = await deleteArchivedSession(ctx, sessionId, {
          projectionRoot,
          force: body?.force === true,
        })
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
    },
  }), 'dsh-session-cleaner: delete route')
}

/** The web server is the only service needed at load; the rest are read per request. */
export const inject = ['webServer']
