import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, writeFile, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import {
  apply, CleanerError, deleteArchivedSession, projectionCacheRoot,
} from '../index.js'

let counter = 0

/** One temp root, removed by the caller. */
async function temp(prefix) {
  return await mkdtemp(join(tmpdir(), `${prefix}-${++counter}-`))
}

/** Session header for the descendant map. */
function header(id, { origin, parentSession } = {}) {
  return {
    version: 4,
    id,
    createdAt: 1,
    isSeeded: false,
    cwd: '/workspace',
    ...(origin === undefined ? {} : { origin }),
    ...(parentSession === undefined ? {} : { parentSession }),
  }
}

/** Create one session-owned directory with a generation log and lock. */
async function sessionDir(root, id, generation = 'session.v4.jsonl') {
  const dir = join(root, '--workspace--', id)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, generation), '')
  await writeFile(join(dir, 'session.lock'), '')
  return { dir, file: join(dir, generation) }
}

/** Host context stand-in over explicit services. */
function context({ headers, locations, archived = [], workspaces = [], live = [], running = [] }) {
  const services = new Map()
  const liveSet = new Set(live)
  const runningSet = new Set(running)
  services.set('sessions', { get: id => liveSet.has(id) ? {} : undefined })
  services.set('agents', {
    get: id => runningSet.has(id) ? { status: 'running' } : (liveSet.has(id) ? { status: 'idle' } : undefined),
  })
  services.set('sessionQuery', {
    listSessions: async () => headers.map(item => ({ header: item, live: false, persisted: true })),
  })
  services.set('sessionPersistence', {
    list: async () => headers.map(item => ({ header: item })),
    stat: async (id) => {
      const location = locations.get(id)
      return location === undefined ? undefined : { header: headers.find(h => h.id === id), location }
    },
  })
  const forget = []
  const unarchived = []
  const unpinned = []
  services.set('workspaceRegistry', {
    archivedSessionIds: [...archived],
    list: () => workspaces,
    unarchiveSession: async (id) => { unarchived.push(id) },
    unpinSession: async (id) => { unpinned.push(id) },
  })
  const ctx = {
    get: name => services.get(name),
    logger: { warn: () => {} },
  }
  return { ctx, forget, unarchived, unpinned }
}

/** Workspace stand-in that records detach requests. */
function workspace(id, forgotten) {
  return {
    id,
    detachSession: async (sessionId) => { forgotten.push(sessionId) },
  }
}

test('removes the session directory, reference, and projection checkpoint', async (t) => {
  const root = await temp('cleaner-sessions')
  const cacheRoot = await temp('cleaner-cache')
  t.after(async () => { await rm(root, { recursive: true, force: true }); await rm(cacheRoot, { recursive: true, force: true }) })
  const { dir, file } = await sessionDir(root, 'session-aaaa')
  await mkdir(join(cacheRoot, 'sessions'), { recursive: true })
  const checkpoint = join(cacheRoot, 'sessions', 'session-aaaa.json')
  await writeFile(checkpoint, '{}')
  const forgotten = []
  const harness = context({
    headers: [header('session-aaaa')],
    locations: new Map([['session-aaaa', { kind: 'jsonl', path: file }]]),
    archived: ['session-aaaa'],
    workspaces: [workspace('w1', forgotten)],
  })

  const result = await deleteArchivedSession(harness.ctx, 'session-aaaa', { projectionRoot: cacheRoot })

  assert.deepEqual(result, { deleted: true, removedSessions: 1, removedSubagents: 0 })
  await assert.rejects(access(dir))
  await assert.rejects(access(checkpoint))
  assert.deepEqual(forgotten, ['session-aaaa'])
  assert.deepEqual(harness.unarchived, ['session-aaaa'])
  assert.deepEqual(harness.unpinned, ['session-aaaa'])
})

test('refuses live and unarchived sessions before touching the store', async (t) => {
  const root = await temp('cleaner-refuse')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const { dir, file } = await sessionDir(root, 'session-aaaa')

  const live = context({
    headers: [header('session-aaaa')],
    locations: new Map([['session-aaaa', { kind: 'jsonl', path: file }]]),
    archived: ['session-aaaa'],
    live: ['session-aaaa'],
  })
  await assert.rejects(deleteArchivedSession(live.ctx, 'session-aaaa'), (error) => {
    assert.equal(error.code, 'session-live')
    return true
  })
  assert.ok((await readdir(dir)).length > 0)

  const unarchived = context({
    headers: [header('session-aaaa')],
    locations: new Map([['session-aaaa', { kind: 'jsonl', path: file }]]),
    archived: [],
  })
  await assert.rejects(deleteArchivedSession(unarchived.ctx, 'session-aaaa'), (error) => {
    assert.equal(error.code, 'session-not-archived')
    return true
  })
  assert.ok((await readdir(dir)).length > 0)
})

test('deletes an archived, live, idle session only with force', async (t) => {
  const root = await temp('cleaner-force')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const { dir, file } = await sessionDir(root, 'session-aaaa')
  const make = () => context({
    headers: [header('session-aaaa')],
    locations: new Map([['session-aaaa', { kind: 'jsonl', path: file }]]),
    archived: ['session-aaaa'],
    live: ['session-aaaa'],
  })

  await assert.rejects(deleteArchivedSession(make().ctx, 'session-aaaa'), (error) => {
    assert.equal(error.code, 'session-live')
    return true
  })
  assert.ok(await readdir(dir))

  const result = await deleteArchivedSession(make().ctx, 'session-aaaa', { force: true })
  assert.equal(result.deleted, true)
  await assert.rejects(access(dir))
})

test('refuses a running turn even with force', async (t) => {
  const root = await temp('cleaner-running')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const { dir, file } = await sessionDir(root, 'session-aaaa')
  const harness = context({
    headers: [header('session-aaaa')],
    locations: new Map([['session-aaaa', { kind: 'jsonl', path: file }]]),
    archived: ['session-aaaa'],
    live: ['session-aaaa'],
    running: ['session-aaaa'],
  })
  await assert.rejects(deleteArchivedSession(harness.ctx, 'session-aaaa', { force: true }), (error) => {
    assert.equal(error.code, 'session-running')
    return true
  })
  assert.ok(await readdir(dir))
})

test('refuses a directory holding an unexpected entry', async (t) => {
  const root = await temp('cleaner-layout')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const { dir, file } = await sessionDir(root, 'session-aaaa')
  await writeFile(join(dir, 'notes.txt'), 'do not delete me')
  const harness = context({
    headers: [header('session-aaaa')],
    locations: new Map([['session-aaaa', { kind: 'jsonl', path: file }]]),
    archived: ['session-aaaa'],
  })
  await assert.rejects(deleteArchivedSession(harness.ctx, 'session-aaaa'), (error) => {
    assert.equal(error.code, 'unsafe-layout')
    return true
  })
  assert.deepEqual((await readdir(dir)).sort(), ['notes.txt', 'session.lock', 'session.v4.jsonl'])
})

test('refuses a backend with no per-session artifact', async (t) => {
  const root = await temp('cleaner-backend')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const harness = context({
    headers: [header('session-aaaa')],
    locations: new Map([['session-aaaa', { kind: 'sqlite' }]]),
    archived: ['session-aaaa'],
  })
  await assert.rejects(deleteArchivedSession(harness.ctx, 'session-aaaa'), (error) => {
    assert.equal(error.code, 'unsupported-backend')
    return true
  })
})

test('deletes every subagent session and keeps forks and side conversations', async (t) => {
  const root = await temp('cleaner-tree')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const rootSession = await sessionDir(root, 'session-root')
  const child = await sessionDir(root, 'session-child')
  const grandchild = await sessionDir(root, 'session-grandchild')
  const fork = await sessionDir(root, 'session-fork')
  const side = await sessionDir(root, 'session-side')
  const headers = [
    header('session-root'),
    header('session-child', { origin: 'subagent', parentSession: 'session-root' }),
    header('session-grandchild', { origin: 'subagent', parentSession: 'session-child' }),
    header('session-fork', { parentSession: 'session-root' }),
    header('session-side', { origin: 'side', parentSession: 'session-root' }),
  ]
  const locations = new Map([
    ['session-root', { kind: 'jsonl', path: rootSession.file }],
    ['session-child', { kind: 'jsonl', path: child.file }],
    ['session-grandchild', { kind: 'jsonl', path: grandchild.file }],
    ['session-fork', { kind: 'jsonl', path: fork.file }],
    ['session-side', { kind: 'jsonl', path: side.file }],
  ])
  const harness = context({ headers, locations, archived: ['session-root'] })

  const result = await deleteArchivedSession(harness.ctx, 'session-root', { projectionRoot: join(root, 'cache') })

  assert.deepEqual(result, { deleted: true, removedSessions: 3, removedSubagents: 2 })
  for (const removed of [rootSession, child, grandchild]) await assert.rejects(access(removed.dir))
  for (const kept of [fork, side]) await assert.ok(await readdir(kept.dir))
})

test('refuses when a subagent session is still live', async (t) => {
  const root = await temp('cleaner-subagent-live')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const rootSession = await sessionDir(root, 'session-root')
  const child = await sessionDir(root, 'session-child')
  const harness = context({
    headers: [
      header('session-root'),
      header('session-child', { origin: 'subagent', parentSession: 'session-root' }),
    ],
    locations: new Map([
      ['session-root', { kind: 'jsonl', path: rootSession.file }],
      ['session-child', { kind: 'jsonl', path: child.file }],
    ]),
    archived: ['session-root'],
    live: ['session-child'],
  })
  await assert.rejects(deleteArchivedSession(harness.ctx, 'session-root'), (error) => {
    assert.equal(error.code, 'session-live')
    assert.equal(error.details.sessionId, 'session-child')
    return true
  })
  assert.ok(await readdir(rootSession.dir))
})

test('answers the delete route and rejects other methods', async (t) => {
  const root = await temp('cleaner-route')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const { file } = await sessionDir(root, 'session-aaaa')
  const harness = context({
    headers: [header('session-aaaa')],
    locations: new Map([['session-aaaa', { kind: 'jsonl', path: file }]]),
    archived: ['session-aaaa'],
  })
  const routes = []
  harness.ctx.webServer = { register: (route) => { routes.push(route); return () => {} } }
  harness.ctx.effect = (callback) => { const disposer = callback(); return disposer }

  apply(harness.ctx, { projectionCacheRoot: join(root, 'cache') })
  assert.equal(routes.length, 1)
  assert.equal(routes[0].auth, 'required')

  const response = () => ({
    headersSent: false,
    writableEnded: false,
    writeHead(status) { this.status = status; return this },
    end(body) { this.body = body; this.writableEnded = true },
  })

  const get = response()
  await routes[0].handler({ method: 'GET' }, get)
  assert.equal(get.status, 405)

  const post = response()
  const request = Readable.from([JSON.stringify({ sessionId: 'session-aaaa' })])
  request.method = 'POST'
  await routes[0].handler(request, post)
  assert.equal(post.status, 200)
  assert.deepEqual(JSON.parse(post.body), { ok: true, deleted: true, removedSessions: 1, removedSubagents: 0 })
})
