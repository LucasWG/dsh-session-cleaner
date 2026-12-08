import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, writeFile, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { apply, deleteSession, deleteSessions, deleteWorkspace } from '../index.js'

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
function context({
  headers, locations, archived = [], workspaces = [], live = [], running = [], active = [],
}) {
  const services = new Map()
  const liveSet = new Set(live)
  const runningSet = new Set(running)
  const activeSet = new Set(active)
  const archivedSet = new Set(archived)
  const archiveCalls = []
  const unarchived = []
  const unpinned = []
  const forgotten = []
  const deletedWorkspaces = []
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
  services.set('workspaceRegistry', {
    get archivedSessionIds() { return [...archivedSet] },
    list: () => workspaces,
    archiveSession: async (id) => {
      archiveCalls.push(id)
      if (activeSet.has(id)) {
        const error = new Error('work in progress')
        error.name = 'WorkspaceActiveSessionError'
        error.activity = []
        throw error
      }
      archivedSet.add(id)
    },
    unarchiveSession: async (id) => { unarchived.push(id); archivedSet.delete(id) },
    unpinSession: async (id) => { unpinned.push(id) },
    delete: async (id) => { deletedWorkspaces.push(id); return true },
  })
  const ctx = {
    get: name => services.get(name),
    logger: { warn: () => {} },
  }
  return { ctx, archiveCalls, unarchived, unpinned, forgotten, deletedWorkspaces }
}

/** Workspace stand-in over a fixed account. */
function workspace(id, sessionIds, forgotten) {
  return {
    id,
    sessionIds,
    detachSession: async (sessionId) => { forgotten.push(sessionId) },
  }
}

test('removes any session, archiving it first, and clears its references', async (t) => {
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
    archived: [],
    workspaces: [workspace('w1', ['session-aaaa'], forgotten)],
  })

  const result = await deleteSession(harness.ctx, 'session-aaaa', { projectionRoot: cacheRoot })

  assert.deepEqual(result, {
    deleted: true, removedSessions: 1, removedSubagents: 0, hiddenIds: ['session-aaaa'],
  })
  assert.deepEqual(harness.archiveCalls, ['session-aaaa'])
  await assert.rejects(access(dir))
  await assert.rejects(access(checkpoint))
  assert.deepEqual(forgotten, ['session-aaaa'])
  assert.deepEqual(harness.unarchived, ['session-aaaa'])
  assert.deepEqual(harness.unpinned, ['session-aaaa'])
})

test('refuses a running turn and a session with work in progress', async (t) => {
  const root = await temp('cleaner-refuse')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const { dir, file } = await sessionDir(root, 'session-aaaa')
  const base = {
    headers: [header('session-aaaa')],
    locations: new Map([['session-aaaa', { kind: 'jsonl', path: file }]]),
  }

  const running = context({ ...base, archived: ['session-aaaa'], running: ['session-aaaa'] })
  await assert.rejects(deleteSession(running.ctx, 'session-aaaa'), (error) => {
    assert.equal(error.code, 'session-running')
    return true
  })
  assert.ok(await readdir(dir))

  const active = context({ ...base, active: ['session-aaaa'] })
  await assert.rejects(deleteSession(active.ctx, 'session-aaaa'), (error) => {
    assert.equal(error.code, 'session-active')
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
  await assert.rejects(deleteSession(harness.ctx, 'session-aaaa'), (error) => {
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
  await assert.rejects(deleteSession(harness.ctx, 'session-aaaa'), (error) => {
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

  const result = await deleteSession(harness.ctx, 'session-root', { projectionRoot: join(root, 'cache') })

  assert.deepEqual(result, {
    deleted: true,
    removedSessions: 3,
    removedSubagents: 2,
    hiddenIds: ['session-child', 'session-grandchild', 'session-root'],
  })
  for (const removed of [rootSession, child, grandchild]) await assert.rejects(access(removed.dir))
  for (const kept of [fork, side]) await assert.ok(await readdir(kept.dir))
})

test('refuses when a subagent session is still running', async (t) => {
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
    running: ['session-child'],
  })
  await assert.rejects(deleteSession(harness.ctx, 'session-root'), (error) => {
    assert.equal(error.code, 'session-running')
    assert.equal(error.details.sessionId, 'session-child')
    return true
  })
  assert.ok(await readdir(rootSession.dir))
})

test('deletes a whole workspace with its sessions and keeps the project directory', async (t) => {
  const root = await temp('cleaner-workspace')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const first = await sessionDir(root, 'session-first')
  const second = await sessionDir(root, 'session-second')
  const child = await sessionDir(root, 'session-child')
  const forgotten = []
  const project = join(root, 'project')
  await mkdir(project)
  const harness = context({
    headers: [
      header('session-first'),
      header('session-second'),
      header('session-child', { origin: 'subagent', parentSession: 'session-first' }),
    ],
    locations: new Map([
      ['session-first', { kind: 'jsonl', path: first.file }],
      ['session-second', { kind: 'jsonl', path: second.file }],
      ['session-child', { kind: 'jsonl', path: child.file }],
    ]),
    workspaces: [{
      id: 'w1',
      path: project,
      sessionIds: ['session-first', 'session-second'],
      detachSession: async (id) => { forgotten.push(id) },
    }],
  })

  const result = await deleteWorkspace(harness.ctx, 'w1', { projectionRoot: join(root, 'cache') })

  assert.equal(result.deleted, true)
  assert.equal(result.removedSessions, 3)
  assert.equal(result.removedWorkspaces, 1)
  assert.deepEqual(new Set(result.hiddenIds), new Set(['session-first', 'session-second', 'session-child']))
  assert.deepEqual(harness.deletedWorkspaces, ['w1'])
  for (const removed of [first, second, child]) await assert.rejects(access(removed.dir))
  assert.ok(await readdir(project))
})

test('refuses a workspace before deleting anything when one session runs', async (t) => {
  const root = await temp('cleaner-workspace-live')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const first = await sessionDir(root, 'session-first')
  const second = await sessionDir(root, 'session-second')
  const harness = context({
    headers: [header('session-first'), header('session-second')],
    locations: new Map([
      ['session-first', { kind: 'jsonl', path: first.file }],
      ['session-second', { kind: 'jsonl', path: second.file }],
    ]),
    workspaces: [{ id: 'w1', sessionIds: ['session-first', 'session-second'], detachSession: async () => {} }],
    running: ['session-second'],
  })
  await assert.rejects(deleteWorkspace(harness.ctx, 'w1'), (error) => {
    assert.equal(error.code, 'session-running')
    return true
  })
  assert.ok(await readdir(first.dir))
  assert.ok(await readdir(second.dir))
  assert.deepEqual(harness.deletedWorkspaces, [])
})

test('deletes several sessions in one call and skips ids already gone', async (t) => {
  const root = await temp('cleaner-many')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const first = await sessionDir(root, 'session-first')
  const second = await sessionDir(root, 'session-second')
  const child = await sessionDir(root, 'session-child')
  const harness = context({
    headers: [
      header('session-first'),
      header('session-second'),
      header('session-child', { origin: 'subagent', parentSession: 'session-first' }),
    ],
    locations: new Map([
      ['session-first', { kind: 'jsonl', path: first.file }],
      ['session-second', { kind: 'jsonl', path: second.file }],
      ['session-child', { kind: 'jsonl', path: child.file }],
    ]),
  })

  const result = await deleteSessions(harness.ctx, ['session-first', 'session-second', 'session-gone'], {
    projectionRoot: join(root, 'cache'),
  })

  assert.equal(result.removedSessions, 3)
  assert.equal(result.removedSubagents, 1)
  assert.equal(result.skipped, 1)
  assert.deepEqual(new Set(result.hiddenIds), new Set(['session-first', 'session-second', 'session-child', 'session-gone']))
  for (const removed of [first, second, child]) await assert.rejects(access(removed.dir))
})

test('answers both delete routes and rejects other methods', async (t) => {
  const root = await temp('cleaner-route')
  t.after(async () => { await rm(root, { recursive: true, force: true }) })
  const first = await sessionDir(root, 'session-first')
  const second = await sessionDir(root, 'session-second')
  const harness = context({
    headers: [header('session-first'), header('session-second')],
    locations: new Map([
      ['session-first', { kind: 'jsonl', path: first.file }],
      ['session-second', { kind: 'jsonl', path: second.file }],
    ]),
  })
  const routes = []
  harness.ctx.webServer = { register: (route) => { routes.push(route); return () => {} } }
  harness.ctx.effect = (callback) => { const disposer = callback(); return disposer }

  apply(harness.ctx, { projectionCacheRoot: join(root, 'cache') })
  assert.equal(routes.length, 4)
  for (const route of routes) assert.equal(route.auth, 'required')
  const byPath = new Map(routes.map(route => [route.path, route]))

  const response = () => ({
    headersSent: false,
    writableEnded: false,
    writeHead(status) { this.status = status; return this },
    end(body) { this.body = body; this.writableEnded = true },
  })

  const get = response()
  await byPath.get('/plugins/dsh-session-cleaner/delete').handler({ method: 'GET' }, get)
  assert.equal(get.status, 405)

  const sessionResponse = response()
  const sessionRequest = Readable.from([JSON.stringify({ sessionId: 'session-first' })])
  sessionRequest.method = 'POST'
  await byPath.get('/plugins/dsh-session-cleaner/delete').handler(sessionRequest, sessionResponse)
  assert.equal(sessionResponse.status, 200)
  assert.deepEqual(JSON.parse(sessionResponse.body), {
    ok: true, deleted: true, removedSessions: 1, removedSubagents: 0, hiddenIds: ['session-first'],
  })

  const workspaceResponse = response()
  const workspaceRequest = Readable.from([JSON.stringify({ workspaceId: 'w1' })])
  workspaceRequest.method = 'POST'
  await byPath.get('/plugins/dsh-session-cleaner/delete-workspace').handler(workspaceRequest, workspaceResponse)
  assert.equal(workspaceResponse.status, 409)
  assert.equal(JSON.parse(workspaceResponse.body).code, 'workspace-not-found')

  const manyResponse = response()
  const manyRequest = Readable.from([JSON.stringify({ sessionIds: ['session-second'] })])
  manyRequest.method = 'POST'
  await byPath.get('/plugins/dsh-session-cleaner/delete-many').handler(manyRequest, manyResponse)
  assert.equal(manyResponse.status, 200)
  assert.equal(JSON.parse(manyResponse.body).removedSessions, 1)

  const storedResponse = response()
  await byPath.get('/plugins/dsh-session-cleaner/stored').handler({ method: 'GET' }, storedResponse)
  assert.equal(storedResponse.status, 200)
  assert.equal(JSON.parse(storedResponse.body).ok, true)
  assert.ok(Array.isArray(JSON.parse(storedResponse.body).ids))
})
