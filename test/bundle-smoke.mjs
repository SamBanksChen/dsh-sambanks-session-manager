/**
 * Bundle smoke test: load the built artifact under the host's module-loader
 * contract with a stub React / primitives package, then run `apply` and render
 * both registered surfaces once. This catches broken imports and top-level
 * render references without a browser.
 *
 * Run: <node> test/bundle-smoke.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const code = readFileSync(new URL('../client/client.js', import.meta.url), 'utf8')

const captured = []
const document = {
  body: {},
  head: { appendChild() {} },
  createElement() {
    return { setAttribute() {}, remove() {}, textContent: '' }
  },
}
const sandbox = {
  window: {
    __ModuleLoader__: {
      load(spec) {
        captured.push(spec)
      },
    },
  },
  document,
  console,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(code, sandbox, { filename: 'client/client.js' })

assert.equal(captured.length, 1, 'bundle registers exactly one module')
const spec = captured[0]
assert.equal(spec.id, 'dsh-sambanks-session-manager')

const React = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children }
  },
  useState(init) {
    return [typeof init === 'function' ? init() : init, () => {}]
  },
  useEffect() {},
  useCallback(fn) {
    return fn
  },
  useMemo(fn) {
    return fn()
  },
  useRef(init) {
    return { current: init }
  },
}
React.default = React

const requireStub = (id) => {
  if (id === 'react') return React
  if (id === 'react-dom') return { createPortal: (node) => node }
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return {}
  return null
}

const mod = spec.factory(requireStub)
assert.equal(mod.name, 'dsh-sambanks-session-manager')
assert.deepEqual([...mod.inject], ['slots', 'contextMenus'])
assert.equal(typeof mod.apply, 'function')

const effects = []
const slots = []
const menus = []
const ctx = {
  effect(fn, label) {
    const dispose = fn()
    effects.push({ label, dispose })
    return dispose
  },
  get() {
    return undefined
  },
  slots: {
    register(slot, component) {
      slots.push({ slot, component })
      return () => {}
    },
    inject(name, fn) {
      for (const item of fn()) {
        // The generator only yields the disposers from register(); register()
        // already recorded the icon slots above.
        void item
      }
    },
  },
  contextMenus: {
    register(item) {
      menus.push(item)
      return () => {}
    },
    open() {},
    close() {},
    notify() {},
  },
}

mod.apply(ctx)

const slotNames = slots.map((entry) => (entry.slot ? entry.slot.name : entry.injected))
assert.ok(slotNames.includes('settings.section'), 'registers the settings section')
assert.ok(slotNames.includes('shell.overlay'), 'registers the confirm host')
assert.ok(slotNames.includes('sidebar.workspaces'), 'registers the sidebar tree')
assert.ok(slotNames.includes('conversation.chat.assistant-actions'), 'registers the primary rewind action')
assert.ok(slotNames.includes('conversation.chat.turnTail'), 'registers the interrupted-turn rewind fallback')
assert.equal(slotNames.filter((name) => name === 'contextMenu.icon').length, 3, 'registers all three menu icons')
assert.deepEqual(
  menus.map((menu) => menu.id).sort(),
  ['session-manager.color', 'session-manager.delete', 'session-manager.folder', 'session-manager.sync'],
)
assert.ok(effects.length >= 6, 'apply installs its effects')

const section = slots.find((entry) => entry.slot && entry.slot.name === 'settings.section')
const tree = slots.find((entry) => entry.slot && entry.slot.name === 'sidebar.workspaces')
assert.equal(typeof section.component, 'function')
assert.equal(typeof tree.component, 'function')

const sectionElement = section.component({})
assert.ok(sectionElement && sectionElement.type === 'div')
const treeElement = tree.component({})
assert.ok(treeElement && treeElement.type === 'div')

const fallback = slots.find((entry) => entry.slot && entry.slot.name === 'conversation.chat.turnTail')
assert.equal(typeof fallback.component, 'function')
const fallbackElement = fallback.component({ sessionId: 'session-test', turn: { turn: 3 } })
assert.ok(fallbackElement && fallbackElement.type === 'div')

const syncHost = slots.find((entry) => entry.slot && entry.slot.id === 'session-manager.sync')
assert.equal(typeof syncHost.component, 'function')
assert.equal(syncHost.component({}), null, '同步弹窗宿主在未请求时渲染空')

console.log('PASS  bundle: loader contract, apply registrations and first render of both surfaces')
