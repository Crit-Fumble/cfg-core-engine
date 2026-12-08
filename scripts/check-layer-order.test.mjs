/**
 * check-layer-order.mjs — the layout rules, each held at zero.
 *
 * The check is only worth having if it fails when it should: on a break of any rule, on a folder nobody classified, on an
 * import it cannot place, and on a scan that found nothing. Each of those is a way for a structural guard to go green
 * while guarding nothing, so each has a case here. It runs the real script over a fixture tree (CFG_LAYERS_SRC), so it
 * tests the shipped code path rather than a copy of it.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-layer-order.mjs')

/** A tree that obeys docs/layout.md: a world over content and utils over types and config, a test beside its file. */
const CLEAN = {
  'types/grid.ts': `export type Vec = { x: number; y: number }\n`,
  'config/grid.ts': `export const ORIGIN = { x: 0, y: 0 }\n`,
  'utils/grid.ts': `import type { Vec } from '../types/grid.ts'\nimport { ORIGIN } from '../config/grid.ts'\nexport const at = (v: Vec) => v.x - ORIGIN.x\n`,
  'utils/grid.test.ts': `import { at } from './grid.ts'\nimport { makeWorld } from '../testing/world.ts'\nat({ x: 1, y: 1 }); makeWorld()\n`,
  'content/scene.ts': `import { at } from '../utils/grid.ts'\nexport const scene = at\n`,
  'world/world.ts': `import { scene } from '../content/scene.ts'\nexport class World { scene = scene }\n`,
  'testing/world.ts': `import { World } from '../world/world.ts'\nexport const makeWorld = () => new World()\n`,
}

/** Runs the checker over a fixture tree: its combined output and exit code. */
function runChecker(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'layers-fixture-'))
  try {
    const src = path.join(dir, 'src')
    for (const [rel, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(src, rel)), { recursive: true })
      fs.writeFileSync(path.join(src, rel), body)
    }
    try {
      const out = execFileSync('node', [SCRIPT], { encoding: 'utf8', env: { ...process.env, CFG_LAYERS_SRC: src }, stdio: ['ignore', 'pipe', 'pipe'] })
      return { code: 0, out }
    } catch (error) {
      return { code: error.status ?? -1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/** Asserts the checker fails on a tree, naming `id`. */
function failsNaming(files, id) {
  const { code, out } = runChecker(files)
  assert.equal(code, 1, out)
  assert.ok(out.includes(id), out)
}

/** A file of exactly `n` lines. */
const lines = (n) => `${Array.from({ length: n }, (_, i) => `export const v${i} = ${i}`).join('\n')}\n`

describe('check-layer-order: the layer order', () => {
  test('passes a tree that obeys every rule', () => {
    const { code, out } = runChecker(CLEAN)
    assert.equal(code, 0, out)
    assert.ok(out.includes('nothing breaks docs/layout.md'))
  })

  test('fails on an import that points up a layer, naming both files', () => {
    failsNaming({ ...CLEAN, 'content/bad.ts': `import { World } from '../world/world.ts'\nexport const again = World\n` }, 'content/bad.ts -> world/world.ts')
  })

  test('counts a type-only import', () => {
    const held = `import type { World } from '../world/world.ts'\nexport type Held = World\n`
    failsNaming({ ...CLEAN, 'types/world.ts': held }, 'types/world.ts -> world/world.ts')
  })

  test('lets a test import testing/, above everything it tests', () => {
    assert.equal(runChecker(CLEAN).code, 0)
  })

  test('fails on a test that imports above the file beside it', () => {
    const reaching = `import { at } from './grid.ts'\nimport { World } from '../world/world.ts'\nat({ x: 0, y: 0 }); new World()\n`
    failsNaming({ ...CLEAN, 'utils/grid.world.test.ts': reaching }, 'utils/grid.world.test.ts -> world/world.ts')
  })

  test('passes the same test as an integration test beside the highest file it goes through', () => {
    const through = `import { World } from './world.ts'\nimport { at } from '../utils/grid.ts'\nat({ x: 0, y: 0 }); new World()\n`
    const { code, out } = runChecker({ ...CLEAN, 'world/world.grid.integration.test.ts': through })
    assert.equal(code, 0, out)
  })

  test('ignores packages and paths that leave src/', () => {
    const version = `import pkg from '../../package.json'\nimport { z } from 'zod'\nexport const all = [pkg, z]\n`
    const { code, out } = runChecker({ ...CLEAN, 'config/version.ts': version })
    assert.equal(code, 0, out)
  })
})

describe('check-layer-order: nothing passes by not being looked at', () => {
  test('fails on a top-level folder LAYERS does not name', () => {
    const { code, out } = runChecker({ ...CLEAN, 'widgets/thing.ts': `export const thing = 1\n` })
    assert.equal(code, 1)
    assert.match(out, /^ {2}widgets$/m)
  })

  test('fails on a file directly in src/', () => {
    const { code, out } = runChecker({ ...CLEAN, 'loose.ts': `export const loose = 1\n` })
    assert.equal(code, 1)
    assert.match(out, /^ {2}loose\.ts$/m)
  })

  test('fails on an internal import that resolves to no file', () => {
    const lost = `import { nope } from '../config/missing.ts'\nexport const lost = nope\n`
    failsNaming({ ...CLEAN, 'content/lost.ts': lost }, 'content/lost.ts imports ../config/missing.ts')
  })

  test('fails on an import without its .ts ending, which names no file', () => {
    failsNaming({ ...CLEAN, 'content/bare.ts': `import { at } from '../utils/grid'\nexport const bare = at\n` }, 'content/bare.ts imports ../utils/grid')
  })

  test('fails when the scan finds no internal imports at all', () => {
    failsNaming({ 'config/grid.ts': `export const ORIGIN = { x: 0, y: 0 }\n` }, 'The scan is broken')
  })
})

describe('check-layer-order: the rest of docs/layout.md', () => {
  const breaks = [
    ['a util that reads a file', { 'utils/read.ts': `import fs from 'node:fs'\nexport const read = () => fs.readFileSync('x')\n` }, 'utils/read.ts'],
    ['a util that draws', { 'utils/mesh.ts': `import { Mesh } from 'three'\nexport const make = () => new Mesh()\n` }, 'utils/mesh.ts'],
    ['a util that fetches', { 'utils/get.ts': `export const get = () => fetch('/x')\n` }, 'utils/get.ts'],
    ['a util that reads the page', { 'utils/title.ts': `export const title = () => document.title\n` }, 'utils/title.ts'],
    ['a util that holds state', { 'utils/counter.ts': `let n = 0\nexport const next = () => ++n\n` }, 'utils/counter.ts'],
    [
      'a util with a cache',
      { 'utils/cache.ts': `const seen = new WeakMap<object, number>()\nexport const has = (o: object) => seen.has(o)\n` },
      'utils/cache.ts',
    ],
    ['a util that imports above utils', { 'utils/up.ts': `import { scene } from '../content/scene.ts'\nexport const up = scene\n` }, 'utils/up.ts'],
    ['an env read', { 'config/port.ts': `export const port = () => process.env.PORT\n` }, 'config/port.ts'],
    [
      'a re-export from another module',
      { 'content/again.ts': `export { at } from '../utils/grid.ts'\n` },
      `content/again.ts: export … from '../utils/grid.ts'`,
    ],
    ['a re-export of an imported name', { 'content/again.ts': `import { at } from '../utils/grid.ts'\nexport { at }\n` }, 'content/again.ts: export { at }'],
    ['an index file', { 'content/index.ts': `export const all = 1\n` }, 'content/index.ts'],
    ['a file over 400 lines', { 'content/long.ts': lines(401) }, 'content/long.ts'],
    ['a test beside no file of its name', { 'utils/lost.test.ts': `import { at } from './grid.ts'\nat({ x: 0, y: 0 })\n` }, 'utils/lost.test.ts'],
  ]
  for (const [name, extra, id] of breaks) {
    test(`fails on ${name}`, () => failsNaming({ ...CLEAN, ...extra }, id))
  }

  test('fails on a file over 800 lines, naming the cap', () => {
    failsNaming({ ...CLEAN, 'content/huge.ts': lines(801) }, 'content/huge.ts (801 lines, past the 800-line cap)')
  })

  test('reads a ReadonlySet table and an error type in utils/ as pure', () => {
    const extra = {
      'utils/kinds.ts': `export const KINDS: ReadonlySet<string> = new Set(['a'])\nexport class KindError extends Error {}\n`,
    }
    const { code, out } = runChecker({ ...CLEAN, ...extra })
    assert.equal(code, 0, out)
  })

  test('does not count a name that is only a property, a binding or a comment', () => {
    const extra = {
      'utils/named.ts':
        `// reads process.env and document in config\n` +
        `export const named = (o: { fetch: number; document: string }) => o.fetch + o.document.length\n`,
    }
    const { code, out } = runChecker({ ...CLEAN, ...extra })
    assert.equal(code, 0, out)
  })

  test('names a test for an aspect by the file beside it', () => {
    const { code, out } = runChecker({ ...CLEAN, 'utils/grid.edges.test.ts': `import { at } from './grid.ts'\nat({ x: 0, y: 0 })\n` })
    assert.equal(code, 0, out)
  })
})
