import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

/** Minimal React surface: the plugin's apply() registers components, it does not render them. */
const React = {
  createElement: () => ({}),
  useState: () => [undefined, () => {}],
  useEffect: () => {},
  useRef: () => ({ current: null }),
  useSyncExternalStore: () => undefined,
}

/** One snapshot source with a no-op subscription. */
function source(value) {
  return { getSnapshot: () => value, subscribe: () => () => {} }
}

test('client module registers both menus, the manager, and the session actions', async () => {
  const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const menus = []
  const overlays = []
  const registrations = []
  let loaded
  const sandbox = {
    console,
    React,
    window: {
      __ModuleLoader__: { load: (definition) => { loaded = definition } },
      setTimeout: () => 0,
      clearTimeout: () => {},
    },
    document: {
      body: {},
      head: { appendChild: () => {} },
      createElement: () => ({ dataset: {}, remove: () => {} }),
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    MutationObserver: class { observe() {} disconnect() {} },
    navigator: { language: 'pt-BR' },
    fetch: async () => ({ ok: false }),
  }
  vm.runInNewContext(code, sandbox)
  assert.ok(loaded, 'module loader was called')
  assert.equal(loaded.id, 'dsh-session-cleaner')

  const module = loaded.factory(name => {
    assert.equal(name, 'react')
    return React
  })
  const ctx = {
    get: name => name === 'workspaces'
      ? {
          list: source({
            items: [{
              workspaceId: 'w1', title: 'W', path: '/tmp/w1',
              sessionIds: ['session-aaaa'], createdAt: '', updatedAt: '',
            }],
            archivedSessionIds: [],
            pinnedSessionIds: [],
          }),
        }
      : { list: source({ ids: [], byId: {} }) },
    locale: { bind: () => key => key, register: () => () => {} },
    effect: callback => callback(),
    on: () => () => {},
    slots: {
      inject: (_name, callback) => callback(),
      register: (entry, component) => {
        registrations.push({ entry, component })
        if (entry.name === 'shell.overlay') overlays.push(entry)
        return () => {}
      },
    },
    contextMenus: {
      register: (contribution) => { menus.push(contribution); return () => {} },
    },
  }
  module.apply(ctx)

  assert.deepEqual(menus.map(menu => menu.target).sort(), ['session', 'session', 'workspace'])
  assert.equal(overlays.length, 2)

  // The session menu now covers every row, not only archived ones.
  const sessionMenus = menus.filter(menu => menu.target === 'session')
  assert.equal(sessionMenus.length, 2)
  const deleteActions = sessionMenus[0].resolve({ sessionId: 'session-aaaa', displayTitle: 'A' })
  assert.equal(deleteActions.length, 1)
  assert.equal(deleteActions[0].danger, true)
  const manageActions = sessionMenus[1].resolve({ sessionId: 'session-aaaa', displayTitle: 'A' })
  assert.equal(manageActions.length, 1)

  const workspaceMenu = menus.find(menu => menu.target === 'workspace')
  const workspaceActions = workspaceMenu.resolve({ workspaceId: 'w1', displayTitle: 'W' })
  assert.equal(workspaceActions.length, 1)
  assert.equal(workspaceActions[0].danger, true)
  const emptyActions = workspaceMenu.resolve({ workspaceId: 'missing', displayTitle: 'M' })
  assert.equal(emptyActions.length, 0, 'an unknown workspace has no sessions to delete')
})
