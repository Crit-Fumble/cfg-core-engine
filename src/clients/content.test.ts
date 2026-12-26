import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { sceneKey, floorOf, isOpen, terrainOf } from '../utils/map.ts'
import { TEST_GRID } from '../testing/rules.ts'
import { ContentError } from '../content/schemas/schemas.ts'
import {
  deleteScene, loadContent, readActorsAgain, reloadScene, saveScene, saveWorld, sceneFileOf, type ContentRules,
} from './content.ts'
import { BASE_GRID } from '../utils/scale.ts'

const RULES: ContentRules = {
  system: 'test',
  startFields: [{ id: 'pace', label: 'Pace', kind: 'one', default: 'slow', choices: [{ id: 'slow', label: 'Slow' }, { id: 'quick', label: 'Quick' }] }],
}
const made: string[] = []
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

const TILES = {
  'flagstones': { name: 'Flagstones' },
  'stone-wall': { name: 'Stone wall', blocks: true, art: { pack: 'some-kit', model: 'wall', feetPerUnit: 2.5, joins: true } },
  'barrel': { name: 'Barrel', blocks: true, art: { pack: 'some-kit', model: 'barrel', feet: 2, varies: true } },
  'chair': { name: 'Chair', terrain: 'low-furniture' },
  'crate': { name: 'Crate', places: 2 },
}
const WORLD = { name: 'Yardworld', system: 'test', provincialTiles: [{ q: 0, r: 0 }, { q: 1, r: 0 }] }
/** One Super Tile walled round, with a chair beside the spawn. */
const ROWS = ['##########', '#.h......#', ...Array(7).fill('#........#'), '##########']
const GOOD_SCENE = {
  id: 'yard', name: 'Yard', grid: { ...BASE_GRID }, at: { provincial: { q: 0, r: 0 }, mega: { x: 4, y: 4 }, super: { x: 2, y: 3 } },
  ground: 'flagstones', legend: { '.': [], '#': 'stone-wall', 'h': [{ tile: 'chair', turn: 180 }] }, spawn: { x: 1, y: 1 }, rows: ROWS,
}
/** The same Super Tile with a second beside it to the east that the scene does not hold. */
const SPARSE_ROWS = ROWS.map(row => row + ' '.repeat(10))

/** A content folder holding the given files, each written as JSON, with a catalog of tiles unless one is given. */
function folder(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'crpg-content-'))
  made.push(dir)
  for (const [name, body] of Object.entries({ 'tiles.json': TILES, ...files })) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), typeof body === 'string' ? body : JSON.stringify(body))
  }
  return dir
}
const yardFolder = (scene: unknown = GOOD_SCENE, world: unknown = WORLD) => folder({ 'worlds/yards/world.json': world, 'worlds/yards/scenes/yard.json': scene })

test('a world folder with a scene loads: the scene carries its world, where it lies and the tiles it uses, and its walls stop a step', () => {
  const content = loadContent(yardFolder(), RULES)
  assert.deepEqual(content.worlds.get('yards'), { id: 'yards', ...WORLD, within: null })
  const yard = content.scenes.get(sceneKey('yards', 'yard'))
  assert.ok(yard, 'the scene is filed under its world and its id')
  assert.equal(yard.world, 'yards')
  assert.deepEqual(yard.at, GOOD_SCENE.at)
  assert.equal(yard.start, null, 'a scene that does not say it is a Starting Scene is reached only by moving into it')
  assert.deepEqual(Object.keys(yard.tiles).sort(), ['chair', 'flagstones', 'stone-wall'], 'the tiles it uses, and not the barrel')
  assert.deepEqual(yard.legend, { '.': [], '#': [{ tile: 'stone-wall' }], 'h': [{ tile: 'chair', turn: 180 }] }, 'each legend entry as a list')
  assert.equal(terrainOf(yard, TEST_GRID).canStep({ x: 1, y: 1 }, { x: 1, y: 0 }), false)
  assert.deepEqual(content.tiles, TILES, 'the whole catalog, for GET /api/v1/tiles')
  const things = [{ tile: 'crate', x: 2.5, y: 1.5 }, { id: 'box', tile: 'crate', x: 3.5, y: 1.5 }]
  const crated = loadContent(folder({ 'worlds/yards/world.json': WORLD, 'worlds/yards/scenes/yard.json': { ...GOOD_SCENE, things } }), RULES)
  assert.deepEqual(crated.scenes.get(sceneKey('yards', 'yard'))?.things.map(thing => thing.id), ['t0-0', 'box'], 'a thing with no id is given one by its place')
})

test('a Starting Scene\'s options are checked by the system\'s fields, a field left out taking its default; and a Super Tile not held is no floor', () => {
  const content = loadContent(yardFolder({ ...GOOD_SCENE, start: { creation: {} }, rows: SPARSE_ROWS }), RULES)
  const yard = content.scenes.get(sceneKey('yards', 'yard'))
  assert.deepEqual(yard?.start, { creation: { pace: 'slow' } })
  assert.equal(yard && isOpen(yard, { x: 12, y: 1 }), false, 'nothing stands in a Super Tile the scene does not hold')
})

test('an empty folder is content with no world', () => {
  const empty = mkdtempSync(join(tmpdir(), 'crpg-content-'))
  made.push(empty)
  const content = loadContent(empty, RULES)
  assert.equal(content.worlds.size, 0)
  assert.equal(content.scenes.size, 0)
})

test('content that cannot be played is refused at boot, each with its reason', () => {
  const refused = (scene: unknown, reason: RegExp, world: unknown = WORLD): void => {
    assert.throws(() => loadContent(yardFolder(scene, world), RULES), error => error instanceof ContentError && reason.test(error.message), String(reason))
  }
  const at = GOOD_SCENE.at
  refused({ ...GOOD_SCENE, rows: ROWS.map((row, y) => (y === 1 ? '#.' : row)) }, /row 1 is 2 cells wide/)
  refused({ ...GOOD_SCENE, rows: ROWS.slice(0, 9) }, /whole Super Tiles of 10 Base Tiles each way, and this one is 10 by 9/)
  refused({ ...GOOD_SCENE, rows: ROWS.map((row, y) => (y === 1 ? '#?h......#' : row)) }, /the legend does not name/)
  refused({ ...GOOD_SCENE, rows: ROWS.map((row, y) => (y === 5 ? '#.. .....#' : row)) }, /Super Tile 0, 0 is only partly in the scene/)
  refused({ ...GOOD_SCENE, rows: SPARSE_ROWS.map(row => ' '.repeat(10) + row.slice(10)), spawn: { x: 15, y: 5 } }, /holds no Super Tile/)
  refused({ ...GOOD_SCENE, legend: { ...GOOD_SCENE.legend, ' ': 'flagstones' } }, /is the mark of a Super Tile the scene does not hold/)
  refused({ ...GOOD_SCENE, at: { ...at, provincial: { q: 5, r: 5 } } }, /the Provincial Tile at 5, 5, which is not one of its world's/)
  refused({ ...GOOD_SCENE, at: { ...at, mega: { x: 0, y: 0 } } }, /Mega Tile 0, 0 lies outside its Provincial Tile/)
  refused({ ...GOOD_SCENE, at: { ...at, super: { x: 9, y: 3 } }, rows: SPARSE_ROWS }, /runs past the edge of its Mega Tile/)
  refused({ ...GOOD_SCENE, at: { ...at, super: { x: 10, y: 3 } } }, /is not a scene/)
  refused({ ...GOOD_SCENE, grid: { type: 'triangle', distance: 5, units: 'ft' } }, /grid/)
  refused({ ...GOOD_SCENE, start: { creation: { pace: 'warp' } } }, /as a Starting Scene, Pace must be one of: Slow, Quick/)
  refused({ ...GOOD_SCENE, spawn: { x: 0, y: 0 } }, /spawn is not on open floor/)
  refused({ ...GOOD_SCENE, legend: { ...GOOD_SCENE.legend, '.': 'lava' } }, /"\." in the legend is "lava", which tiles.json does not name/)
  refused({ ...GOOD_SCENE, legend: { ...GOOD_SCENE.legend, 'h': [{ tile: 'chair', turn: 45 }] } }, /is not a scene/)
  refused({ ...GOOD_SCENE, ground: 'constructor' }, /the ground is "constructor", which tiles.json does not name/)
  refused({ ...GOOD_SCENE, ground: 'stone-wall' }, /the ground "stone-wall" blocks/)
  refused({ ...GOOD_SCENE, legend: { ...GOOD_SCENE.legend, '.': 'crate' } }, /a thing, which is placed freely rather than in a cell/)
  refused({ ...GOOD_SCENE, things: [{ tile: 'chair', x: 1.5, y: 1.5 }] }, /thing 0 is "chair", which is not a thing/)
  refused({ ...GOOD_SCENE, things: [{ tile: 'crate', x: 10.5, y: 1.5 }] }, /thing 0 stands off the scene/)
  refused({ ...GOOD_SCENE, things: [{ tile: 'crate', x: 1.2, y: 1.2 }, { tile: 'crate', x: 1.8, y: 1.8 }] }, /spawn is not on open floor/)
  const becomesChair = { id: 'open', name: 'Open', pages: [{ conditions: [], trigger: { on: 'used' }, commands: [{ do: 'become', tile: 'chair' }] }] }
  refused({ ...GOOD_SCENE, things: [{ tile: 'crate', x: 2.5, y: 1.5, events: [becomesChair] }] }, /thing 0 becomes "chair", which is no thing/)
  const boxes = [{ id: 'box', tile: 'crate', x: 2.5, y: 1.5 }, { id: 'box', tile: 'crate', x: 3.5, y: 1.5 }]
  refused({ ...GOOD_SCENE, things: boxes }, /two things are called "box"/)
  const rat = { id: 'rat', name: 'Rat', kind: 'animal', x: 1, y: 1, facing: 0, speed: 20, events: [] }
  refused({ ...GOOD_SCENE, creatures: [rat, rat] }, /two creatures are called "rat"/)
  refused({ ...GOOD_SCENE, creatures: [{ ...rat, x: 0 }] }, /"rat" does not start on open floor/)
  refused({ ...GOOD_SCENE, creatures: [{ ...rat, speed: 22 }] }, /is not a scene/)
  refused({ ...GOOD_SCENE, creatures: [{ ...rat, behaviours: [{ when: { on: 'round' }, do: [{ act: 'cast-fireball' }] }] }] }, /is not a scene/)
  const deep = { do: 'if', conditions: [{ if: 'fighting', is: true }], then: [{ do: 'end' }], else: [] }
  const tooDeep = [{ ...deep, then: [{ ...deep, then: [{ ...deep, then: [deep] }] }] }]
  const page = { conditions: [], trigger: { on: 'round' }, commands: tooDeep }
  refused({ ...GOOD_SCENE, creatures: [{ ...rat, events: [{ id: 'deep', name: 'Deep', pages: [page] }] }] }, /is not a scene/)
  const sameId = { id: 'twice', name: 'Twice', pages: [{ ...page, commands: [] }] }
  refused({ ...GOOD_SCENE, creatures: [{ ...rat, events: [sameId, sameId] }] }, /is not a scene/)
  refused({ ...GOOD_SCENE, id: 'garden' }, /named for its id/)
  refused(GOOD_SCENE, /played in "elsewhere", and this server plays "test"/, { ...WORLD, system: 'elsewhere' })
  refused(GOOD_SCENE, /a Provincial Tile is named twice/, { ...WORLD, provincialTiles: [{ q: 0, r: 0 }, { q: 0, r: 0 }] })
  refused(GOOD_SCENE, /is not a world/, { ...WORLD, provincialTiles: [] })
  assert.throws(() => loadContent(folder({ 'worlds/yards/scenes/yard.json': GOOD_SCENE }), RULES), /has no world.json/)
  assert.throws(() => loadContent(folder({ 'worlds/Yards/world.json': WORLD }), RULES), /named for its id/)
  const twice = folder({
    'worlds/yards/world.json': WORLD, 'worlds/yards/scenes/yard.json': GOOD_SCENE, 'worlds/yards/scenes/barn.json': { ...GOOD_SCENE, id: 'barn' },
  })
  assert.throws(() => loadContent(twice, RULES), /holds a Super Tile that the scene "barn" holds/)
})

test('a scene has a grid of its own, any shape and size; one off 5-foot squares stands off the layout, holding none of its Super Tiles', () => {
  const dir = yardFolder()
  const content = loadContent(dir, RULES)
  assert.deepEqual(content.scenes.get(sceneKey('yards', 'yard'))?.grid, { type: 'square', distance: 5, units: 'ft' })
  const moor = saveScene(content, 'yards', { ...GOOD_SCENE, id: 'moor', name: 'Moor', grid: { type: 'hex', distance: 1, units: 'mi' } })
  assert.deepEqual(moor.grid, { type: 'hex', distance: 1, units: 'mi' }, 'where the yard lies too: it is on no layout')
  assert.match(readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'moor.json'), 'utf8'), /\n {2}"grid": \{ "type": "hex", "distance": 1, "units": "mi" \},\n/)
  const old = { ...GOOD_SCENE, id: 'old', name: 'Old', at: { ...GOOD_SCENE.at, super: { x: 6, y: 6 } }, grid: undefined, scale: 'super' }
  assert.deepEqual(saveScene(content, 'yards', old).grid, { type: 'square', distance: 50, units: 'ft' }, 'a file with a scale reads as its grid')
})

test('a scene saved from the builder is checked as at boot, written to its file, read back the same, and replaces the old one', () => {
  const dir = yardFolder()
  const content = loadContent(dir, RULES)
  const wider = {
    ...GOOD_SCENE, name: 'Wider yard', start: { creation: { pace: 'quick' } },
    rows: SPARSE_ROWS.map((row, y) => (y === 1 ? '#.hh.....#' + row.slice(10) : row)),
  }
  const saved = saveScene(content, 'yards', wider)
  assert.equal(saved.rev, 2, 'the second version of the scene since the server started')
  assert.equal(content.scenes.get(sceneKey('yards', 'yard')), saved)
  const again = loadContent(dir, RULES).scenes.get(sceneKey('yards', 'yard'))
  assert.deepEqual({ ...again, rev: 2 }, saved, 'the file holds what was saved')
  const text = readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8')
  assert.match(text, /\n {4}"#\.hh\.\.\.\.\.# {10}",\n/, 'a row to a line')
  assert.match(text, /\n {2}"start": \{ "creation": \{ "pace": "quick" \} \},\n/, 'the options on a line of their own')

  const barn = saveScene(content, 'yards', { ...GOOD_SCENE, id: 'barn', name: 'Barn', at: { ...GOOD_SCENE.at, super: { x: 3, y: 3 } } })
  assert.equal(barn.rev, 1)
  assert.ok(existsSync(join(dir, 'worlds', 'yards', 'scenes', 'barn.json')), 'a new scene gets a file of its own')

  assert.throws(() => saveScene(content, 'yards', { ...GOOD_SCENE, spawn: { x: 0, y: 0 } }), /spawn is not on open floor/)
  assert.throws(() => saveScene(content, 'yards', { ...GOOD_SCENE, id: '../world' }), /is not a scene/)
  assert.throws(() => saveScene(content, 'yards', { ...GOOD_SCENE, id: 'shed', at: { ...GOOD_SCENE.at, super: { x: 3, y: 3 } } }),
    /that the scene "barn" holds/)
  assert.throws(() => saveScene(content, 'nowhere', GOOD_SCENE), /no world called "nowhere"/)
  assert.equal(content.scenes.get(sceneKey('yards', 'yard')), saved, 'a scene refused changes nothing')
})

test('PlayTable\'s own extras are written under Foundry\'s flags.playtable, read back where the engine keeps them; the old layout reads too', () => {
  const page = { conditions: [], trigger: { on: 'round' }, commands: [{ do: 'say', text: 'Hello.' }] }
  const said = [{ id: 'hello', name: 'Hello', pages: [page] }]
  const rat = { id: 'rat', name: 'Rat', kind: 'animal', x: 2, y: 2, facing: 4, speed: 30, events: said, hireable: true }
  const region = { id: 'gate', name: 'Gate', level: 0, area: { x: 1, y: 1, width: 2, height: 1 }, events: said }
  const scene = { ...GOOD_SCENE, creatures: [rat], regions: [region], events: said }
  const dir = yardFolder(scene)
  const content = loadContent(dir, RULES)
  const read = content.scenes.get(sceneKey('yards', 'yard'))!
  const creature = read.levels[0]!.creatures[0]!
  assert.deepEqual([creature.events, creature.hireable, read.regions[0]!.events, read.events], [said, true, said, said], 'the old layout reads')
  saveScene(content, 'yards', scene)
  const file = JSON.parse(readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8'))
  assert.deepEqual(file.tokens[0].flags, { playtable: { events: said, hireable: true, kind: 'animal' } }, 'a token with no Actor keeps its kind')
  assert.deepEqual([file.regions[0].flags, file.flags], [{ playtable: { level: 0, events: said } }, { playtable: { events: said } }])
  assert.equal(file.tokens[0].events, undefined, 'nowhere else')
  const again = loadContent(dir, RULES).scenes.get(sceneKey('yards', 'yard'))!
  assert.deepEqual([again.levels[0]!.creatures[0]!.events, again.regions[0]!.events, again.events], [said, said, said], 'and the new one reads back')
  // A creature and a region with no events, as the builder makes them, are written with none and read back with none.
  saveScene(content, 'yards', { ...scene, creatures: [{ ...rat, events: [], hireable: false }], regions: [{ ...region, events: [] }], events: [] })
  const bare = loadContent(dir, RULES).scenes.get(sceneKey('yards', 'yard'))!
  assert.deepEqual([bare.levels[0]!.creatures[0]!.events, bare.regions[0]!.events, bare.events], [[], [], []])
})

test('a scene\'s tables for encounters on the way, its own and each country\'s, are kept under flags.playtable; none set, none written', () => {
  const encounters = { tables: ['wildsTable00001'], countries: { swamp: ['bogTable0000001'] } }
  const dir = yardFolder({ ...GOOD_SCENE, flags: { playtable: { encounters } } })
  const content = loadContent(dir, RULES)
  assert.deepEqual(content.scenes.get(sceneKey('yards', 'yard'))!.encounters, encounters)
  const fileOf = () => JSON.parse(readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8'))
  saveScene(content, 'yards', { ...GOOD_SCENE, encounters })
  assert.deepEqual(fileOf().flags.playtable.encounters, encounters)
  saveScene(content, 'yards', { ...GOOD_SCENE, encounters: { tables: [], countries: {} } })
  assert.equal(fileOf().flags?.playtable?.encounters, undefined)
  assert.equal(loadContent(dir, RULES).scenes.get(sceneKey('yards', 'yard'))!.encounters, undefined)
  assert.throws(() => saveScene(content, 'yards', { ...GOOD_SCENE, encounters: { tables: Array(11).fill('t') } }), ContentError, 'at most ten tables')
})

/** Ada's world Actors: a goblin brought in from the pack, and an innkeeper of the world's own. */
const GOBLIN_UUID = 'Compendium.srd52.monsters.Actor.GoblinGoblinGobli'
const GOBLIN = {
  _id: 'worldGoblin00001', name: 'Goblin Warrior', type: 'npc', _stats: { compendiumSource: GOBLIN_UUID },
  system: { attributes: { movement: { walk: 30, climb: 0 } }, details: { type: { value: 'fey' } } }, flags: { playtable: { statBlock: 'goblin-warrior' } },
}
const INNKEEPER = { _id: 'innkeeper0000001', name: 'Innkeeper', type: 'npc', system: { attributes: { movement: { walk: 25 } } } }
const lookup = (world: Record<string, object>, pack: Record<string, object> = {}) => ({
  get: (_world: string, id: string) => world[id] as never, source: (uuid: string) => pack[uuid] as never,
})

test('a scene file keeps its creatures as Foundry\'s Token documents, each read through its Actor, and writes back only what differs', () => {
  const actors = { [GOBLIN._id]: GOBLIN, [INNKEEPER._id]: INNKEEPER }
  const rules = { ...RULES, actors: lookup(actors, { [GOBLIN_UUID]: GOBLIN }) }
  const placed = [
    { id: 'goblin', name: 'Goblin Warrior', kind: 'monster', x: 2, y: 2, facing: 2, speed: 30, events: [], actorId: GOBLIN._id, statBlock: 'goblin-warrior' },
    { id: 'inn', name: 'Ada', kind: 'npc', x: 3, y: 3, facing: 4, speed: 30, events: [], actorId: INNKEEPER._id, disposition: 'friendly' },
  ]
  const dir = yardFolder(GOOD_SCENE)
  const content = loadContent(dir, rules)
  saveScene(content, 'yards', { ...GOOD_SCENE, creatures: placed })
  const file = JSON.parse(readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8'))
  assert.equal(file.creatures, undefined)
  assert.deepEqual(file.tokens, [
    { _id: 'goblin', name: 'Goblin Warrior', actorId: GOBLIN._id, actorLink: false, x: 2, y: 2, rotation: 270, flags: { playtable: { source: GOBLIN_UUID } } },
    {
      _id: 'inn', name: 'Ada', actorId: INNKEEPER._id, actorLink: false, x: 3, y: 3, rotation: 0, disposition: 1,
      delta: { system: { attributes: { movement: { walk: 30 } } } },
    },
  ], 'the goblin holds nothing apart from its Actor; Ada walks faster than her Actor, and stands friendly; each turned as Foundry turns a token, 0 south')
  const read = loadContent(dir, rules).scenes.get(sceneKey('yards', 'yard'))!.creatures
  assert.deepEqual(read.map(each => [each.name, each.kind, each.speed, each.statBlock, each.facing, each.disposition]), [
    ['Goblin Warrior', 'monster', 30, 'goblin-warrior', 2, undefined], ['Ada', 'npc', 30, undefined, 4, 'friendly'],
  ], 'read through their Actors: its kind and stat block the goblin\'s Actor\'s')

  // Where the world's copy is not kept, the goblin reads the pack Actor it came from; the innkeeper, with none, its own Speed.
  const elsewhere = loadContent(dir, { ...RULES, actors: lookup({}, { [GOBLIN_UUID]: GOBLIN }) }).scenes.get(sceneKey('yards', 'yard'))!.creatures
  assert.deepEqual(elsewhere.map(each => [each.kind, each.statBlock, each.speed]), [['monster', 'goblin-warrior', 30], ['npc', undefined, 30]])

  // An Actor changed: the scene's creatures read it again, and only the scenes they are in come back changed.
  const reading = loadContent(dir, rules)
  ;(GOBLIN.system.attributes.movement as Record<string, number>).climb = 20
  try {
    const changed = readActorsAgain(reading, 'yards')
    assert.deepEqual(changed.map(map => [map.id, map.creatures[0]?.speeds]), [['yard', { climb: 20 }]])
    assert.deepEqual(readActorsAgain(reading, 'yards'), [], 'nothing more to read')
  } finally {
    GOBLIN.system.attributes.movement.climb = 0
  }
  assert.throws(() => loadContent(yardFolder({ ...GOOD_SCENE, creatures: placed, tokens: [] }), rules), /holds both creatures and tokens/)
})

test('a token is written as wide and deep as its size makes it, as Foundry keeps it, and a width read from a file does not decide its space', () => {
  // The rules' sizes: an ogre's token 2 squares, a rat's half a square, anyone else's 1.
  const tokenSize = (statBlock: string | null): number => (statBlock === 'ogre' ? 2 : statBlock === 'rat' ? 0.5 : 1)
  const placed = [
    { id: 'ogre', name: 'Ogre', kind: 'monster', x: 2, y: 2, facing: 2, speed: 40, events: [], statBlock: 'ogre' },
    { id: 'rat', name: 'Rat', kind: 'animal', x: 5, y: 2, facing: 2, speed: 20, events: [], statBlock: 'rat' },
    { id: 'ada', name: 'Ada', kind: 'npc', x: 6, y: 2, facing: 2, speed: 30, events: [] },
  ]
  const dir = yardFolder(GOOD_SCENE)
  saveScene(loadContent(dir, { ...RULES, tokenSize }), 'yards', { ...GOOD_SCENE, creatures: placed })
  const path = join(dir, 'worlds', 'yards', 'scenes', 'yard.json')
  const file = JSON.parse(readFileSync(path, 'utf8'))
  assert.deepEqual(file.tokens.map((each: { width?: number; height?: number }) => [each.width, each.height]), [[2, 2], [0.5, 0.5], [undefined, undefined]])
  // A file whose token says 3 squares across is read all the same; the creature it makes holds no size of its own.
  writeFileSync(path, JSON.stringify({ ...file, tokens: [{ ...file.tokens[2], width: 3, height: 3 }] }))
  const read = loadContent(dir, RULES).scenes.get(sceneKey('yards', 'yard'))!.creatures
  assert.deepEqual(read.map(each => [each.id, 'size' in each]), [['ada', false]])
})

test('a world is made and changed from the builder; a Provincial Tile that holds a scene stays', () => {
  const dir = yardFolder()
  const content = loadContent(dir, RULES)
  const made = saveWorld(content, 'moors', { name: 'The Moors', provincialTiles: [{ q: 0, r: 0 }] })
  assert.deepEqual(made, { id: 'moors', name: 'The Moors', system: 'test', provincialTiles: [{ q: 0, r: 0 }], within: null })
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'worlds', 'moors', 'world.json'), 'utf8')),
    { name: 'The Moors', system: 'test', provincialTiles: [{ q: 0, r: 0 }] })
  assert.ok(existsSync(join(dir, 'worlds', 'moors', 'scenes')))
  assert.throws(() => saveWorld(content, 'yards', { name: 'Yardworld', provincialTiles: [{ q: 1, r: 0 }] }),
    /The scene "Yard" is in the Provincial Tile at 0, 0, so that one stays/)
  assert.equal(saveWorld(content, 'yards', { name: 'Yards', provincialTiles: [{ q: 0, r: 0 }] }).name, 'Yards')
  assert.throws(() => saveWorld(content, 'Moors', { name: 'x', provincialTiles: [{ q: 0, r: 0 }] }), /lower-case letters/)
  assert.throws(() => saveWorld(content, 'fens', { name: '', provincialTiles: [{ q: 0, r: 0 }] }), /is not a world/)
})

test('a scene file changed on disk is read in again, once, and one that is not a scene is refused with the old one kept', () => {
  const dir = yardFolder()
  const content = loadContent(dir, RULES)
  const path = join(dir, 'worlds', 'yards', 'scenes', 'yard.json')
  assert.equal(reloadScene(content, 'yards', 'yard'), null, 'the file has not changed')
  writeFileSync(path, JSON.stringify({ ...GOOD_SCENE, name: 'Back yard' }))
  assert.equal(reloadScene(content, 'yards', 'yard')?.name, 'Back yard')
  assert.equal(content.scenes.get(sceneKey('yards', 'yard'))?.rev, 2)
  assert.equal(reloadScene(content, 'yards', 'yard'), null, 'read in once')
  writeFileSync(path, '{')
  assert.throws(() => reloadScene(content, 'yards', 'yard'), /not readable JSON/)
  assert.equal(content.scenes.get(sceneKey('yards', 'yard'))?.name, 'Back yard')
  assert.equal(reloadScene(content, 'yards', 'gone'), null)
  assert.equal(reloadScene(content, 'nowhere', 'yard'), null)
})

/** The yard with a cellar under it, 20 feet down, with stairs between them and an elevator; and a gate to the barn. */
const CELLAR_ROWS = ['##########', ...Array(8).fill('#........#'), '##########']
const TWO_LEVELS = {
  ...GOOD_SCENE,
  levels: [{ level: -1, height: 20, rows: CELLAR_ROWS }],
  ways: [
    { id: 'down', kind: 'stairs', at: { x: 8, y: 8 }, to: { way: 'up' } },
    { id: 'up', kind: 'stairs', at: { x: 8, y: 8, level: -1 }, to: { way: 'down' } },
    { id: 'lift', kind: 'elevator', name: 'Goods lift', at: { x: 1, y: 8 }, levels: [0, -1] },
    { id: 'gate', kind: 'teleporter', at: { x: 5, y: 5, level: -1 }, to: { scene: 'barn', level: 0, x: 1, y: 1 } },
  ],
}
const BARN = { ...GOOD_SCENE, id: 'barn', name: 'Barn', at: { ...GOOD_SCENE.at, super: { x: 4, y: 3 } } }

test('a scene is deleted as Foundry deletes one, its file and all, but not while a way of another leads to it', () => {
  const dir = folder({ 'worlds/yards/world.json': WORLD, 'worlds/yards/scenes/yard.json': TWO_LEVELS, 'worlds/yards/scenes/barn.json': BARN })
  const content = loadContent(dir, RULES)
  assert.throws(() => deleteScene(content, 'yards', 'barn'), /A way of Yard leads to it/)
  assert.equal(sceneFileOf(content, 'yards', 'yard')?.id, 'yard', 'its file as kept')
  deleteScene(content, 'yards', 'yard')
  assert.deepEqual([content.scenes.has(sceneKey('yards', 'yard')), existsSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'))], [false, false])
  deleteScene(content, 'yards', 'barn')
  assert.throws(() => deleteScene(content, 'yards', 'barn'), /no such scene/)
})

test('a scene\'s levels lie each on the one below, as far down as the level is tall, and its ways are read with them', () => {
  const dir = folder({ 'worlds/yards/world.json': WORLD, 'worlds/yards/scenes/yard.json': TWO_LEVELS, 'worlds/yards/scenes/barn.json': BARN })
  const yard = loadContent(dir, RULES).scenes.get(sceneKey('yards', 'yard'))!
  assert.deepEqual(yard.levels.map(level => [level.level, level.elevation, level.height]), [[0, 0, 10], [-1, -20, 20]], 'from the highest down')
  assert.deepEqual(yard.arrival, { x: 1, y: 1, level: 0 })
  assert.deepEqual(yard.levels[1]?.spawn, { x: 1, y: 1 }, 'a level\'s spawn is the open square nearest the scene\'s')
  assert.deepEqual(yard.ways[0], { id: 'down', kind: 'stairs', at: { x: 8, y: 8, level: 0 }, to: { way: 'up' } }, 'a way on the ground says so once read')
  const cellar = floorOf(yard, -1)!
  assert.equal(isOpen(cellar, { x: 2, y: 1 }), true, 'the cellar has no chair')
})

test('a scene with levels and ways is written and read back the same', () => {
  const dir = folder({ 'worlds/yards/world.json': WORLD, 'worlds/yards/scenes/yard.json': GOOD_SCENE, 'worlds/yards/scenes/barn.json': BARN })
  const content = loadContent(dir, RULES)
  const saved = saveScene(content, 'yards', TWO_LEVELS)
  const again = loadContent(dir, RULES).scenes.get(sceneKey('yards', 'yard'))
  assert.deepEqual({ ...again, rev: saved.rev }, saved)
  const text = readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8')
  assert.match(text, /\n {6}"level": -1, "height": 20,\n/, 'a level says its number and height on a line')
  assert.match(text, /\n {4}\{ "id": "lift", "kind": "elevator", "name": "Goods lift", "at": \{ "x": 1, "y": 8 \}, "levels": \[0, -1\] \}/, 'a way to a line')
})

test('levels and ways that cannot be played are refused, each with its reason', () => {
  const refused = (scene: unknown, reason: RegExp, files: Record<string, unknown> = {}): void => {
    const dir = folder({ 'worlds/yards/world.json': WORLD, 'worlds/yards/scenes/yard.json': scene, 'worlds/yards/scenes/barn.json': BARN, ...files })
    assert.throws(() => loadContent(dir, RULES), error => error instanceof ContentError && reason.test(error.message), String(reason))
  }
  const level = TWO_LEVELS.levels[0]!
  const ways = TWO_LEVELS.ways
  refused({ ...TWO_LEVELS, levels: [{ ...level, level: -2 }] }, /levels run from -2 to 0 with a gap/)
  refused({ ...TWO_LEVELS, levels: [level, level] }, /two levels have the same number/)
  refused({ ...TWO_LEVELS, levels: [{ ...level, height: 15.5 }] }, /expected int/)
  refused({ ...TWO_LEVELS, levels: [{ ...level, level: 0 }] }, /another level than the ground/)
  refused({ ...TWO_LEVELS, levels: [{ ...level, rows: CELLAR_ROWS.slice(1) }] }, /level -1 is 9 rows long and the ground level 10/)
  refused({ ...TWO_LEVELS, levels: [{ ...level, rows: CELLAR_ROWS.map((row, y) => (y === 3 ? '#... ....#' : row)) }] },
    /Super Tile 0, 0 of level -1 is only partly in the scene/)
  refused({ ...TWO_LEVELS, spawn: { x: 1, y: 1, level: -3 } }, /the spawn is on level -3, which the scene has not/)
  refused({ ...TWO_LEVELS, ways: [...ways, ways[0]] }, /two ways are called "down"/)
  refused({ ...TWO_LEVELS, ways: [{ ...ways[0], at: { x: 0, y: 0 } }, ...ways.slice(1)] }, /is walked onto, so it stands on open floor/)
  refused({ ...TWO_LEVELS, ways: [{ ...ways[0], to: { way: 'nowhere' } }, ...ways.slice(1)] },
    /the way "down" leads to the way "nowhere" of Yard, which there is not/)
  refused({ ...TWO_LEVELS, ways: [{ ...ways[0], to: { way: 'lift' } }, ...ways.slice(1)] }, /stands on no one square of one level/)
  refused({ ...TWO_LEVELS, ways: [...ways.slice(0, 2), { ...ways[2], levels: [0, -2] }, ways[3]] }, /the way "lift" is on level -2, which the scene has not/)
  refused({ ...TWO_LEVELS, ways: [...ways.slice(0, 3), { ...ways[3], to: { scene: 'loft' } }] }, /the way "gate" leads to the scene "loft", which there is not/)
  refused({ ...TWO_LEVELS, ways: [...ways.slice(0, 3), { ...ways[3], to: { scene: 'barn', level: 0, x: 0, y: 0 } }] },
    /leads to a square that is not open floor/)
  refused({ ...TWO_LEVELS, ways: [...ways.slice(0, 3), { ...ways[3], to: { x: 1, y: 1, way: 'up' } }] }, /is not a scene/)
  const edge = { id: 'east', kind: 'edge', side: 'east', to: { scene: 'barn', side: 'west' } }
  refused({ ...TWO_LEVELS, ways: [...ways, edge, { ...edge, id: 'east-again' }] }, /two ways lead off the east side of level 0/)
})

test('a world lies within a scene of another, and never within itself', () => {
  const pocket = { name: 'Pocket', system: 'test', provincialTiles: [{ q: 0, r: 0 }] }
  const files = (within: object, back?: object) => folder({
    'worlds/yards/world.json': back ? { ...WORLD, within: back } : WORLD,
    'worlds/yards/scenes/yard.json': GOOD_SCENE,
    'worlds/pocket/world.json': { ...pocket, within },
    'worlds/pocket/scenes/yard.json': GOOD_SCENE,
  })
  const content = loadContent(files({ world: 'yards', scene: 'yard', x: 2, y: 2 }), RULES)
  assert.deepEqual(content.worlds.get('pocket')?.within, { world: 'yards', scene: 'yard', x: 2, y: 2 })
  assert.throws(() => loadContent(files({ world: 'yards', scene: 'barn' }), RULES),
    /where the world lies leads to the scene "barn" of the world "yards", which there is not/)
  assert.throws(() => loadContent(files({ world: 'pocket', scene: 'yard' }), RULES), /a world does not lie within itself/)
  assert.throws(() => loadContent(files({ world: 'yards', scene: 'yard' }, { world: 'pocket', scene: 'yard' }), RULES), /lies within itself, by way of/)
  assert.throws(() => saveWorld(content, 'yards', { ...WORLD, within: { world: 'pocket', scene: 'yard' } }), /lies within itself, by way of "yards"/)
})

test('a creature written before events has its rules read as events of one page each, doing the same', () => {
  const rat = {
    id: 'rat', name: 'Rat', kind: 'animal', x: 1, y: 1, facing: 0, speed: 20,
    behaviours: [{ when: { on: 'near', within: 2 }, do: [{ act: 'emote', text: 'squeaks.' }, { act: 'flee' }] }],
  }
  const content = loadContent(yardFolder({ ...GOOD_SCENE, creatures: [rat] }), RULES)
  const read = [...content.scenes.values()][0]?.levels[0]?.creatures[0]
  assert.deepEqual(read?.events, [{
    id: 'rule-1', name: 'Rule 1',
    pages: [{ conditions: [], trigger: { on: 'near', within: 2 }, commands: [{ do: 'emote', text: 'squeaks.' }, { do: 'flee' }] }],
  }])
  assert.equal('behaviours' in (read ?? {}), false)
})

test('a scene holds regions, each a box of squares on a level with its own events, and events of its own', () => {
  const page = { conditions: [], trigger: { on: 'enters' }, commands: [{ do: 'emote', text: 'The gate creaks.' }] }
  const region = { id: 'gate', name: 'Gate', level: 0, area: { x: 1, y: 1, width: 2, height: 1 }, events: [{ id: 'creak', name: 'Creak', pages: [page] }] }
  const content = loadContent(yardFolder({ ...GOOD_SCENE, regions: [region], events: [{ id: 'arrive', name: 'Arrive', pages: [page] }] }), RULES)
  const yard = [...content.scenes.values()][0]!
  assert.deepEqual(yard.regions, [region])
  assert.equal(yard.events[0]?.id, 'arrive')
  assert.throws(() => loadContent(yardFolder({ ...GOOD_SCENE, regions: [region, region] }), RULES), /is not a scene/)
})

test('a region is kept as Foundry\'s RegionDocument, in squares: one rectangle among its shapes, PlayTable\'s own under its flags', () => {
  const region = { id: 'ice', name: 'Ice', level: 0, area: { x: 1, y: 1, width: 2, height: 1 }, events: [], hazard: 'ice' }
  const dir = yardFolder({ ...GOOD_SCENE, regions: [region] })
  const content = loadContent(dir, RULES)
  saveScene(content, 'yards', { ...GOOD_SCENE, regions: [region] })
  const written = JSON.parse(readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8')) as { regions: unknown[] }
  const kept = { _id: 'ice', name: 'Ice', shapes: [{ type: 'rectangle', x: 1, y: 1, width: 2, height: 1 }], flags: { playtable: { level: 0, hazard: 'ice' } } }
  assert.deepEqual(written.regions, [kept])
  assert.deepEqual(loadContent(dir, RULES).scenes.get(sceneKey('yards', 'yard'))!.regions, [region], 'and read back as the engine keeps it')
  const turned = { ...kept, shapes: [{ ...kept.shapes[0], rotation: 45 }] }
  assert.throws(() => loadContent(yardFolder({ ...GOOD_SCENE, regions: [turned] }), RULES), /is not a scene/, 'a turned rectangle is not a box of squares')
})

test('an event may be the Game Master\'s call, and a step may ask them, with up to four choices and what it does alone', () => {
  const choice = (label: string) => ({ label, then: [{ do: 'say', text: label }] })
  const ask = (choices: unknown[]) => ({ do: 'ask-gm', text: 'Open the gate?', choices, alone: [{ do: 'end' }] })
  const event = (choices: unknown[]) => ({
    id: 'gate', name: 'Gate', call: true, pages: [{ conditions: [], trigger: { on: 'enters' }, commands: [ask(choices)] }],
  })
  const content = loadContent(yardFolder({ ...GOOD_SCENE, events: [event([choice('Yes'), choice('No')])] }), RULES)
  assert.deepEqual([...content.scenes.values()][0]!.events, [event([choice('Yes'), choice('No')])])
  const five = ['A', 'B', 'C', 'D', 'E'].map(choice)
  assert.throws(() => loadContent(yardFolder({ ...GOOD_SCENE, events: [event(five)] }), RULES), /is not a scene/)
})

test('a thing may be sized against its kind, within reason, and hold events set off as it is used', () => {
  const used = { id: 'ring', name: 'Ring', pages: [{ conditions: [], trigger: { on: 'used' }, commands: [{ do: 'emote', text: 'It rings.' }] }] }
  const bell = (scale: number) => ({ id: 'bell', tile: 'crate', x: 1.5, y: 1.5, scale, events: [used] })
  const content = loadContent(yardFolder({ ...GOOD_SCENE, things: [bell(1.2)] }), RULES)
  assert.deepEqual([...content.scenes.values()][0]!.things, [bell(1.2)])
  assert.throws(() => loadContent(yardFolder({ ...GOOD_SCENE, things: [bell(3)] }), RULES), /is not a scene/)
})

test('a level has a light where none shines, Bright Light unless it says otherwise, and lights kept as Foundry\'s AmbientLight', () => {
  const torch = { id: 'torch', x: 2, y: 2, bright: 20, dim: 40 }
  const lantern = { _id: 'lantern', x: 4.5, y: 1.5, rotation: 90, walls: true, hidden: false, config: { bright: 30, dim: 60, angle: 90 } }
  const dir = yardFolder({ ...GOOD_SCENE, light: 'dark', lights: [torch, lantern] })
  const content = loadContent(dir, RULES)
  const yard = [...content.scenes.values()][0]!
  const aimed = { id: 'lantern', x: 4, y: 1, bright: 30, dim: 60, angle: 90, rotation: 90 }
  assert.deepEqual([yard.light, yard.lights], ['dark', [torch, aimed]], 'as the builder sends one, or as a file keeps one, read alike')
  saveScene(content, 'yards', { ...GOOD_SCENE, light: 'dark', lights: yard.lights })
  const written = JSON.parse(readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8')) as { lights: unknown[] }
  assert.deepEqual(written.lights, [
    { _id: 'torch', x: 2.5, y: 2.5, config: { bright: 20, dim: 40 } },
    { _id: 'lantern', x: 4.5, y: 1.5, rotation: 90, config: { bright: 30, dim: 60, angle: 90 } },
  ], 'written as Foundry keeps them, in squares: its middle, its reach under config, what is at its default left out')
  const plain = loadContent(yardFolder(GOOD_SCENE), RULES)
  assert.deepEqual([[...plain.scenes.values()][0]!.light, [...plain.scenes.values()][0]!.lights], ['bright', []])
  for (const wrong of [{ ...torch, bright: 22 }, { ...torch, dim: 125 }]) {
    assert.throws(() => loadContent(yardFolder({ ...GOOD_SCENE, lights: [wrong] }), RULES), /is not a scene/)
  }
})

test('a level may have a background picture, one of a member\'s files by its link, written and read back with its level', () => {
  const picture = { src: `files/YWRh/maps/Yard%20by%20day.webp?s=${'a'.repeat(64)}` }
  const dir = folder({ 'worlds/yards/world.json': WORLD, 'worlds/yards/scenes/yard.json': GOOD_SCENE, 'worlds/yards/scenes/barn.json': BARN })
  const content = loadContent(dir, RULES)
  const below = { ...TWO_LEVELS.levels[0]!, background: { src: picture.src.replace('day', 'night') } }
  const saved = saveScene(content, 'yards', { ...TWO_LEVELS, background: picture, levels: [below] })
  assert.deepEqual(saved.background, picture, 'the ground level\'s')
  assert.deepEqual(saved.levels.map(level => level.background?.src.includes('night') ?? null), [false, true])
  const again = loadContent(dir, RULES).scenes.get(sceneKey('yards', 'yard'))
  assert.deepEqual({ ...again, rev: saved.rev }, saved)
  const text = readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8')
  assert.match(text, /\n {2}"background": \{ "src": "files\/YWRh\/maps\/Yard%20by%20day\.webp\?s=a+" \},\n/, 'on a line of its own')
  const elsewhere = ['https://tracker.example/map.png', 'files/YWRh/maps/day.webp', picture.src.replace('.webp', '.mp3'), `javascript:alert(1)//${picture.src}`]
  for (const src of elsewhere) {
    assert.throws(() => saveScene(content, 'yards', { ...GOOD_SCENE, background: { src } }), /is no picture among a member's files/, src)
  }
  assert.throws(() => saveScene(content, 'yards', { ...GOOD_SCENE, background: { ...picture, tint: '#ff0000' } }), /is not a scene/)
})

test('a level has ambient sounds kept as Foundry\'s AmbientSound, and a scene its music; what is no loop nor a member\'s sound is refused', () => {
  const night = 'kenney/music-loops/loops/Night at the Beach.ogg'
  const brook = { id: 'brook', x: 2, y: 2, path: night, radius: 30, volume: 0.5 }
  const rain = { _id: 'rain', x: 4.5, y: 1.5, path: `files/gm/rain.ogg?s=${'a'.repeat(64)}`, radius: 60, volume: 1, walls: false, easing: true, repeat: true }
  const dir = yardFolder({ ...GOOD_SCENE, sounds: [brook, rain], flags: { playtable: { music: night } } })
  const content = loadContent(dir, RULES)
  const yard = [...content.scenes.values()][0]!
  const heard = { id: 'rain', x: 4, y: 1, path: rain.path, radius: 60, volume: 1, walls: false }
  assert.deepEqual([yard.sounds, yard.music], [[brook, heard], night], 'as the builder sends one, or as a file keeps one, read alike')
  saveScene(content, 'yards', { ...GOOD_SCENE, sounds: yard.sounds, music: night })
  const written = JSON.parse(readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8')) as { sounds: unknown[]; flags: unknown }
  assert.deepEqual(written.sounds, [
    { _id: 'brook', x: 2.5, y: 2.5, path: night, radius: 30, volume: 0.5, repeat: true },
    { _id: 'rain', x: 4.5, y: 1.5, path: rain.path, radius: 60, volume: 1, walls: false, repeat: true },
  ], 'written as Foundry keeps them, in squares, looping')
  assert.deepEqual(written.flags, { playtable: { music: night } }, 'the music under PlayTable\'s flags')
  saveScene(content, 'yards', { ...GOOD_SCENE, sounds: yard.sounds, music: night, instance: true })
  const instanced = JSON.parse(readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8')) as { flags: unknown }
  assert.deepEqual(instanced.flags, { playtable: { music: night, instance: true } }, 'an instance under them too (owner, 2026-11-29)')
  assert.equal(loadContent(dir, RULES).scenes.get('yards/yard')?.instance, true)
  const creak = 'kenney/rpg-audio/sounds/creak1.ogg'
  for (const wrong of [{ ...brook, path: 'https://elsewhere.example/a.ogg' }, { ...brook, path: creak }, { ...brook, radius: 0 }, { ...brook, volume: 2 }]) {
    assert.throws(() => loadContent(yardFolder({ ...GOOD_SCENE, sounds: [wrong] }), RULES), /is not a scene/)
  }
})

test('props are Actors: the engine\'s pack holds one for each catalog thing, and a placed prop reads its Actor\'s uses but for its own', async () => {
  const { propsPack, propUuid, propSheet } = await import('../content/props.ts')
  const { PROP_TYPE } = await import('../utils/props.ts')
  const catalog = loadContent(yardFolder(), RULES).tiles
  const pack = propsPack(catalog)
  const things = Object.entries(catalog).filter(([, tile]) => tile.places !== undefined)
  assert.equal(pack.documents.length, things.length)
  assert.ok(pack.documents.every(doc => doc.type === PROP_TYPE))
  assert.equal(propUuid('crate'), propUuid('crate'), 'the same UUID every time')
  // A world's Crate Actor with an Open and an event; one crate uses them, another has its own Search; a third Actor's flags hold junk.
  const open = { id: 'i0', name: 'Open', kind: 'utilize' }
  const clang = { id: 'e1', name: 'Clang', pages: [{ conditions: [], trigger: { on: 'used' }, commands: [{ do: 'say', text: 'Clang.' }] }] }
  const crate = { _id: 'worldCrate000001', name: 'Old Crate', type: PROP_TYPE, flags: { playtable: { tile: 'crate', interactions: [open], events: [clang] } } }
  const junk = { _id: 'worldJunk0000001', name: 'Junk', type: PROP_TYPE, flags: { playtable: { tile: 'crate', interactions: [{ id: 'x', kind: 'hack' }] } } }
  const rules = { ...RULES, actors: lookup({ [crate._id]: crate, [junk._id]: junk }) }
  const placed = [
    { id: 't0-0', tile: 'crate', x: 2.5, y: 2.5, actorId: crate._id },
    { id: 't0-1', tile: 'crate', x: 3.5, y: 2.5, actorId: crate._id, interactions: [{ id: 'i1', name: 'Search', kind: 'search' }] },
    { id: 't0-2', tile: 'crate', x: 4.5, y: 2.5, actorId: junk._id },
  ]
  const dir = yardFolder(GOOD_SCENE)
  saveScene(loadContent(dir, rules), 'yards', { ...GOOD_SCENE, things: placed })
  const read = loadContent(dir, rules).scenes.get(sceneKey('yards', 'yard'))!.levels[0]!.things
  assert.deepEqual(read.map(each => [each.name, each.interactions?.map(use => use.name), each.events?.map(event => event.name)]), [
    ['Old Crate', ['Open'], ['Clang']], ['Old Crate', ['Search'], ['Clang']], ['Junk', undefined, undefined],
  ], 'named by their Actors, with its uses where they have none of their own; what does not fit a file is never brought in')
  const path = join(dir, 'worlds', 'yards', 'scenes', 'yard.json')
  type Token = { _id: string; name: string; x: number; y: number; flags: { playtable: { tile?: string; interactions?: unknown } } }
  const file = JSON.parse(readFileSync(path, 'utf8')) as { things?: unknown; tokens: Token[] }
  assert.equal(file.things, undefined, 'props are kept as tokens (owner, 2026-11-28)')
  assert.deepEqual(file.tokens.map(each => [each._id, each.name, each.x, each.y, each.flags.playtable.tile, each.flags.playtable.interactions === undefined]), [
    ['t0-0', 'Old Crate', 2, 2, 'crate', true], ['t0-1', 'Old Crate', 3, 2, 'crate', false], ['t0-2', 'Junk', 4, 2, 'crate', true],
  ], 'each a token of its Actor, its top-left corner half a square from its middle, holding only what it has apart from its Actor')
  assert.deepEqual(propSheet(crate, catalog).sections.map(section => section.rows?.[0]?.value ?? section.items), ['Crate', ['Open'], ['Clang']])
  // A file that keeps its props as things, as files did before, is read as well, turned and sized as it says.
  writeFileSync(path, JSON.stringify({ ...GOOD_SCENE, things: [{ id: 't0-0', tile: 'crate', x: 2.5, y: 2.5, turn: 30, scale: 1.1, actorId: crate._id }] }))
  const old = loadContent(dir, rules).scenes.get(sceneKey('yards', 'yard'))!.levels[0]!.things
  assert.deepEqual(old.map(each => [each.name, each.x, each.turn, each.scale]), [['Old Crate', 2.5, 30, 1.1]])
  saveScene(loadContent(dir, rules), 'yards', { ...GOOD_SCENE, things: old })
  const again = JSON.parse(readFileSync(path, 'utf8')) as { tokens: (Token & { rotation: number; texture?: { scaleX: number } })[] }
  assert.deepEqual(again.tokens.map(each => [each.x, each.rotation, each.texture?.scaleX]), [[2, 30, 1.1]], 'and written as a token, turned and sized')
})

test('a prop is drawn as its Actor\'s picture or model, as Foundry\'s prototype token texture, unless a placed one has its own', async () => {
  const { PROP_TYPE } = await import('../utils/props.ts')
  const banner = `files/gm/banner.png?s=${'a'.repeat(64)}`
  const chest = 'kenney/mini-dungeon/models/chest.glb'
  const look = { texture: { src: banner }, flags: { playtable: { standing: true } } }
  const flag = { _id: 'worldFlag0000001', name: 'Flag', type: PROP_TYPE, flags: { playtable: { tile: 'crate' } }, prototypeToken: look }
  const odd = { _id: 'worldOdd00000001', name: 'Odd', type: PROP_TYPE, flags: { playtable: { tile: 'crate' } },
    prototypeToken: { texture: { src: 'https://elsewhere.example/x.png' } } }
  const rules = { ...RULES, actors: lookup({ [flag._id]: flag, [odd._id]: odd }) }
  const placed = [
    { id: 't0-0', tile: 'crate', x: 2.5, y: 2.5, actorId: flag._id, src: banner, standing: true },
    { id: 't0-1', tile: 'crate', x: 3.5, y: 2.5, actorId: flag._id, src: banner },
    { id: 't0-2', tile: 'crate', x: 4.5, y: 2.5, actorId: flag._id, src: chest },
    { id: 't0-3', tile: 'crate', x: 5.5, y: 2.5, actorId: odd._id },
  ]
  const dir = yardFolder(GOOD_SCENE)
  saveScene(loadContent(dir, rules), 'yards', { ...GOOD_SCENE, things: placed })
  type Token = { _id: string; texture?: { src?: string }; flags: { playtable: { standing?: boolean } } }
  const file = JSON.parse(readFileSync(join(dir, 'worlds', 'yards', 'scenes', 'yard.json'), 'utf8')) as { tokens: Token[] }
  assert.deepEqual(file.tokens.map(each => [each.texture?.src, each.flags.playtable.standing]), [
    [undefined, undefined], [banner, undefined], [chest, undefined], [undefined, undefined],
  ], 'a token keeps only a look apart from its Actor\'s: the same picture lying flat, or a model in its place')
  const read = loadContent(dir, rules).scenes.get(sceneKey('yards', 'yard'))!.levels[0]!.things
  assert.deepEqual(read.map(each => [each.src, each.standing]), [[banner, true], [banner, undefined], [chest, undefined], [undefined, undefined]],
    'read back through the Actor; an Actor\'s source that is no member\'s file nor the catalog\'s is never drawn')
  const wrong = { ...GOOD_SCENE, things: [{ ...placed[0]!, src: 'https://elsewhere.example/x.png' }] }
  assert.throws(() => saveScene(loadContent(dir, rules), 'yards', wrong), /picture or 3D model/)
})

test('a catalog\'s open door is the door it opens from but for what it says itself, and a scene with one carries both', () => {
  const uses = {
    interactions: [{ id: 'open', name: 'Open', kind: 'interact', when: 'closed' }],
    events: [{
      id: 'open', name: 'Open', pages: [{ conditions: [], trigger: { on: 'used', interaction: 'open' }, commands: [{ do: 'become', tile: 'door-open' }] }],
    }],
  }
  const door = { name: 'Wooden door', places: 4, art: { pack: 'some-kit', model: 'gate', feet: 5 }, ...uses }
  const open = { openOf: 'door', places: 0, art: { moved: { part: 'door', turn: -90 } } }
  const files = (tiles: object) => folder({
    'tiles.json': { ...TILES, ...tiles }, 'worlds/yards/world.json': WORLD,
    'worlds/yards/scenes/yard.json': { ...GOOD_SCENE, things: [{ id: 'way-in', tile: 'door', x: 5.5, y: 5.5 }] },
  })
  const content = loadContent(files({ 'door-open': open, door }), RULES)
  assert.deepEqual(content.tiles['door-open'], { ...door, openOf: 'door', places: 0, art: { ...door.art, ...open.art } })
  const yard = content.scenes.get(sceneKey('yards', 'yard'))!
  assert.ok(yard.tiles.door && yard.tiles['door-open'], 'the scene is drawn with the door either way')
  assert.equal(yard.tiles.crate, undefined, 'and with no thing it does not use')
  const refused = (tiles: object, why: RegExp): void => assert.throws(() => loadContent(files(tiles), RULES), why)
  refused({ door, 'door-open': { openOf: 'dor', name: 'Door', places: 0 } }, /door-open.*"dor" open, which is no closed thing/)
  refused({ door, 'door-open': open, ajar: { ...door, openOf: 'door-open' } }, /ajar.*which is no closed thing/)
  refused({ door }, /door.*becomes "door-open", which is no thing/)
  refused({ door: { ...door, places: undefined }, 'door-open': open }, /door.*is no thing/)
})
