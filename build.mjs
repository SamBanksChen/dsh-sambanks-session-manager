/**
 * Build the browser half.
 *
 * `client/src/` is ES modules with a CSS import; the host loads exactly one
 * script through `window.__ModuleLoader__.load({ id, factory: (require) => ... })`,
 * so this bundles the source into one CommonJS artifact and wraps it in that
 * factory. Host packages (`react`, UI primitives) stay dynamic requires and
 * resolve against the host's module table at runtime.
 *
 * Run: node build.mjs
 */
import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(await readFile(join(here, 'package.json'), 'utf8'))

const result = await build({
  entryPoints: [join(here, 'client', 'src', 'client.js')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  // Keep non-ASCII readable in the artifact: it makes the shipped bundle
  // greppable when a bug only reproduces in the build.
  charset: 'utf8',
  write: false,
  legalComments: 'none',
  loader: { '.css': 'text' },
})

const code = result.outputFiles[0].text
const banner = `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {
  var module = { exports: {} };
  var exports = module.exports;
  (function (module, exports, require) {
${code}
  })(module, exports, require);
  return module.exports;
}});
`

const outDir = join(here, 'client')
await mkdir(outDir, { recursive: true })
await writeFile(join(outDir, 'client.js'), banner, 'utf8')

console.log('built client/client.js — ' + (banner.length / 1024).toFixed(1) + ' KiB')
