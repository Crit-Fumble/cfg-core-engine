#!/usr/bin/env node
/**
 * check-layer-order — every file in its home, as docs/layout.md describes.
 *
 * `src/` is one package, and its top-level folders are its layers (LAYERS, below). An import may point sideways or down
 * a layer, never up: an upward import welds a layer to everything above it. Beside the layer order this checks the rest
 * of docs/layout.md that a file's own text shows:
 *   upwardImports      an import that points up a layer, a test's included: a test imports what the file beside it may,
 *                      and testing/ (the stand-in game system and test world)
 *   impureUtils        a utils/ file with I/O, the DOM, module state, or an import above utils
 *   envReads           a `process.env` read anywhere: the engine reads no environment
 *   reExports          a module that exports what another module holds, so its importers depend on both
 *   indexFiles         an index.ts anywhere (no barrels)
 *   over400Lines       a file over 400 lines, which becomes a folder (800 is the hard cap)
 *   testsBesideNothing a test whose name does not start with the name of the file beside it
 *
 * Every rule holds at zero: there is no list of exceptions. Exit 1 (with a list) on any break, a top-level entry LAYERS
 * does not name, or an internal import that resolves to no file.
 *
 * `npm test` runs it first. It needs the TypeScript JS compiler API, which TypeScript 7 removes.
 */
import ts from 'typescript'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// Overridable so the self-test (check-layer-order.test.mjs) can run the shipped code path over a fixture tree.
const FIXTURE = Boolean(process.env.CFG_LAYERS_SRC)
const SRC = process.env.CFG_LAYERS_SRC ?? path.join(ROOT, 'src')

/**
 * Lowest layer first. Names on one line are one layer and may import each other. A new top-level folder has to be added
 * here before the check passes: a folder this list does not name would be checked by nothing.
 */
const LAYERS = [['types'], ['config', 'utils'], ['dom'], ['protocol'], ['content'], ['clients'], ['world'], ['stage'], ['testing']]

/** What a utils/ file may import from src/: the layers at or below its own. */
const UTILS_MAY_IMPORT = new Set(['types', 'config', 'utils'])
/** Packages that do I/O or draw: a pure function imports none of them. */
const IMPURE_PACKAGES = [
  'fs', 'fs/promises', 'net', 'dns', 'dns/promises', 'http', 'https', 'http2', 'child_process', 'worker_threads', 'cluster',
  'dgram', 'tls', 'readline', 'ws', 'three',
]
const isImpurePackage = (spec) => {
  const bare = spec.replace(/^node:/, '')
  return IMPURE_PACKAGES.some((name) => bare === name || bare.startsWith(`${name}/`))
}
/** The browser's globals for the page and the network: a pure function reads none of them. */
const BROWSER_GLOBALS = new Set([
  'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'fetch', 'XMLHttpRequest', 'WebSocket', 'requestAnimationFrame',
])

const MAX_LINES = 400
const HARD_MAX_LINES = 800

/** A scanner that silently finds nothing reports a clean repo. If the number of internal imports collapses, fail. */
const MIN_EXPECTED_IMPORTS = FIXTURE ? 1 : 500

const toPosix = (p) => p.split(path.sep).join('/')
const headOf = (rel) => rel.split('/')[0]
const isTest = (name) => name.endsWith('.test.ts')

/** The layer of a `src/`-relative path, or -1 when LAYERS does not name its top-level folder. */
function layerOf(rel) {
  return LAYERS.findIndex((names) => names.includes(headOf(rel)))
}

function collectFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...collectFiles(p))
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(toPosix(path.relative(SRC, p)))
  }
  return out
}

/**
 * Where a relative import lands inside `src/`.
 *   null                  — a package, or a path that leaves src/: outside this rule
 *   { to }                — the `src/`-relative file it names
 *   { unresolved: true }  — a relative specifier that names no file
 */
function resolveInternal(fromRel, spec) {
  // `./x` and `../x` only: a package name may start with a dot.
  if (!/^\.\.?(\/|$)/.test(spec)) return null
  const target = toPosix(path.relative(SRC, path.resolve(path.dirname(path.join(SRC, fromRel)), spec)))
  if (target.startsWith('..')) return null
  const full = path.join(SRC, target)
  return fs.existsSync(full) && fs.statSync(full).isFile() ? { to: target } : { unresolved: true }
}

/** Whether a file reads `process.env`, by the syntax tree, so a comment or a string that names it does not count. */
function readsEnv(source) {
  let found = false
  const visit = (node) => {
    if (found) return
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'env' && ts.isIdentifier(node.expression) && node.expression.text === 'process') {
      found = true
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

/** Whether a file names one of the browser's globals as a value: a property or a binding of the same name does not count. */
function readsBrowserGlobals(source) {
  let found = false
  const visit = (node) => {
    if (found) return
    if (ts.isIdentifier(node) && BROWSER_GLOBALS.has(node.text)) {
      const { parent } = node
      const named = (ts.isPropertyAccessExpression(parent) && parent.name === node) || (parent && 'name' in parent && parent.name === node)
      if (!named && !ts.isTypeReferenceNode(parent)) {
        found = true
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

/**
 * Whether a file holds state of its own at module level: a `let`, a class (an error type aside), or a collection made at
 * load. A collection typed ReadonlySet or ReadonlyMap is a fixed table, not state.
 */
function holdsModuleState(source) {
  const STATEFUL = /^(Map|Set|WeakMap|WeakSet)$/
  const READONLY = /^Readonly(Set|Map)\b/
  const isErrorType = (node) => node.heritageClauses?.some((clause) => clause.types.some((type) => /Error$/.test(type.expression.getText(source))))
  for (const statement of source.statements) {
    if (ts.isClassDeclaration(statement) && !isErrorType(statement)) return true
    if (!ts.isVariableStatement(statement)) continue
    if ((statement.declarationList.flags & ts.NodeFlags.Let) !== 0) return true
    for (const decl of statement.declarationList.declarations) {
      const init = decl.initializer
      if (decl.type && READONLY.test(decl.type.getText(source))) continue
      if (init && ts.isNewExpression(init) && ts.isIdentifier(init.expression) && STATEFUL.test(init.expression.text)) return true
    }
  }
  return false
}

/** What a module exports of another's: `export … from`, or `export { name }` of a name it imported. */
function reExportsOf(source) {
  const imported = new Set()
  for (const statement of source.statements) {
    const clause = ts.isImportDeclaration(statement) ? statement.importClause : undefined
    if (!clause) continue
    if (clause.name) imported.add(clause.name.text)
    const bindings = clause.namedBindings
    if (bindings && ts.isNamespaceImport(bindings)) imported.add(bindings.name.text)
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) imported.add(element.name.text)
  }
  const out = []
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement)) continue
    if (statement.moduleSpecifier) {
      out.push(`export … from ${statement.moduleSpecifier.getText(source)}`)
      continue
    }
    const clause = statement.exportClause
    if (!clause || !ts.isNamedExports(clause)) continue
    for (const element of clause.elements) {
      const local = (element.propertyName ?? element.name).text
      if (imported.has(local)) out.push(`export { ${local} }`)
    }
  }
  return out
}

/** Whether a test sits beside a file its name starts with: `foo.test.ts` or `foo.<aspect>.test.ts` beside `foo.ts`. */
function besideItsFile(rel) {
  const stem = path.posix.basename(rel).split('.')[0]
  return fs.existsSync(path.join(SRC, path.posix.dirname(rel), `${stem}.ts`))
}

// ── scan ─────────────────────────────────────────────────────────────────────
const unclassified = fs
  .readdirSync(SRC, { withFileTypes: true })
  .filter((entry) => !entry.name.endsWith('.d.ts'))
  .map((entry) => entry.name)
  .filter((name) => layerOf(name) === -1)
  .sort()

const files = collectFiles(SRC)
const unresolved = []
const found = {
  upwardImports: new Set(),
  impureUtils: new Set(),
  envReads: new Set(),
  reExports: new Set(),
  indexFiles: new Set(),
  over400Lines: new Set(),
  testsBesideNothing: new Set(),
}
let internalImports = 0

for (const from of files) {
  const text = fs.readFileSync(path.join(SRC, from), 'utf8')
  const head = headOf(from)
  const test = isTest(from)
  const source = ts.createSourceFile(from, text, ts.ScriptTarget.Latest, true)
  if (path.posix.basename(from) === 'index.ts') found.indexFiles.add(from)
  if (test && !besideItsFile(from)) found.testsBesideNothing.add(from)
  if (readsEnv(source)) found.envReads.add(from)

  // The compiler's own pre-scan: static imports, `export ... from`, `require()` and `import()` with a literal,
  // type-only included. A type-only import upward is still a dependency on the layer above.
  let impure = head === 'utils' && !test && (holdsModuleState(source) || readsBrowserGlobals(source))
  for (const { fileName: spec } of ts.preProcessFile(text, true, true).importedFiles) {
    if (head === 'utils' && !test && isImpurePackage(spec)) impure = true
    const hit = resolveInternal(from, spec)
    if (!hit) continue
    if (hit.unresolved) {
      unresolved.push(`${from} imports ${spec}`)
      continue
    }
    internalImports += 1
    // A test imports what the file beside it may import, and the stand-in game system and test world (testing/) too.
    if (test && headOf(hit.to) === 'testing') continue
    if (layerOf(hit.to) > layerOf(from)) found.upwardImports.add(`${from} -> ${hit.to}`)
    if (head === 'utils' && !test && !UTILS_MAY_IMPORT.has(headOf(hit.to))) impure = true
  }
  if (impure) found.impureUtils.add(from)
  if (test) continue
  for (const each of reExportsOf(source)) found.reExports.add(`${from}: ${each}`)
  const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
  if (lines > MAX_LINES) found.over400Lines.add(lines > HARD_MAX_LINES ? `${from} (${lines} lines, past the ${HARD_MAX_LINES}-line cap)` : from)
}

// ── report ───────────────────────────────────────────────────────────────────
const fail = (headline, lines, advice) => {
  console.error(`\n✗ layout: ${headline}\n`)
  for (const line of lines) console.error(`  ${line}`)
  console.error(`\n${advice}`)
}

let failed = false

if (unclassified.length) {
  failed = true
  fail(
    `${unclassified.length} top-level entr${unclassified.length === 1 ? 'y' : 'ies'} under src/ that LAYERS does not name`,
    unclassified,
    'Add it to LAYERS in scripts/check-layer-order.mjs, at the lowest layer its imports allow, and to docs/layout.md.',
  )
}
if (unresolved.length) {
  failed = true
  fail(
    `${unresolved.length} internal import(s) that resolve to no file`,
    unresolved.sort(),
    'Fix the specifier: import a file by its path with its .ts ending.',
  )
}
if (!unclassified.length && internalImports < MIN_EXPECTED_IMPORTS) {
  failed = true
  fail(
    `found ${internalImports} internal import(s) in ${files.length} file(s), expected at least ${MIN_EXPECTED_IMPORTS}`,
    [],
    'The scan is broken (a moved src/, a changed import style), not the code. Fix the scan.',
  )
}
const ADVICE = {
  upwardImports:
    'Move the imported file down to the layer of its lowest consumer, or pass the value in from above. A test that goes\n' +
    'through a higher layer belongs beside the highest file it goes through (docs/layout.md, Tests).\n' +
    `Layers, lowest first: ${LAYERS.map((names) => names.join(', ')).join(' < ')}`,
  impureUtils: 'utils/ holds pure functions: move I/O to clients/, the DOM to dom/ or stage/, and state to the layer that owns it.',
  envReads: 'The engine reads no environment: take the value as an option from the game that uses the engine.',
  reExports: 'Export a name only from the module that holds it, and import it from there.',
  indexFiles: 'Name the file for what it holds and import it by that name; a barrel makes every importer depend on all.',
  over400Lines: 'Split it into a folder: foo/foo.ts with its parts beside it (docs/layout.md).',
  testsBesideNothing: 'Name a test for the file beside it: foo.test.ts or foo.<aspect>.test.ts beside foo.ts.',
}

for (const [rule, actual] of Object.entries(found)) {
  if (!actual.size) continue
  failed = true
  fail(`${actual.size} ${rule} break(s)`, [...actual].sort(), ADVICE[rule])
}

if (failed) process.exit(1)
console.log(`✓ layout: nothing breaks docs/layout.md (files: ${files.length}, internal imports: ${internalImports})`)
