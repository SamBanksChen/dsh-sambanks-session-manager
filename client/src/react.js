/**
 * React / ReactDOM, taken from the host's module table.
 *
 * `require('react')` may hand back either an ES module namespace or the plain
 * React object; pick whichever carries `createElement`.
 */
import { hostRequire } from './host.js'

const ReactModule = hostRequire('react') || {}

/** The React runtime. */
export const React = ReactModule.default || ReactModule

/** Short alias for `React.createElement` (no JSX in this bundle). */
export const h = React.createElement

/** ReactDOM, used only for portals; null when unavailable. */
export const ReactDOM = hostRequire('react-dom')
