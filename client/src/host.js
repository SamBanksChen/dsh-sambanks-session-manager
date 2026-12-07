/**
 * Host module table access.
 *
 * The browser half is bundled to one CommonJS artifact and wrapped in the
 * host's `window.__ModuleLoader__.load({ id, factory: (require) => ... })`
 * contract, so `require` here resolves against the host's module table.
 * Dynamic ids keep the bundler from inlining (or failing on) host packages.
 */
export function hostRequire(id) {
  try {
    return typeof require === 'function' ? require(id) : null
  } catch {
    return null
  }
}
