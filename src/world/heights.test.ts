import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Facing } from '../types/grid.ts'
import type { GameMap } from '../types/map/map.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import type { ClientMessage } from '../types/protocol/protocol.ts'
import { testMap } from '../testing/maps.ts'
import { floorOf, sceneKey } from '../utils/map.ts'
import type { WorldContent } from './content.ts'
import { Roles } from './roles.ts'
import { World } from './world/world.ts'
import { scriptedRng } from '../utils/dice.ts'
import { handle, ofType, testSystem, type Inbox, type TestState } from '../testing/system.ts'

const NORTH: Facing = 0
const STEP_MS = 1000
/** A hall with a wall to climb, a pool, a ladder in the open, and a level above open over its east side. */
const HALL: GameMap = {
  ...testMap({
    id: 'hall', legend: { '.': 'floor', '#': 'wall', '~': 'water', 'H': 'ladder' },
    rows: ['#########', '#..#....#', '#~~.....#', '#.....H.#', '#########'],
    levels: [{ level: 1, rows: ['#########', '#...    #', '#...    #', '#...    #', '#########'] }],
    spawn: { x: 5, y: 2 },
  }),
  creatures: [{ id: 'bat', name: 'Bat', kind: 'animal', x: 4, y: 3, facing: NORTH, speed: 5, speeds: { fly: 30 }, events: [] }],
}
const PORTRAIT = 'portraits/characterLargeMale-fantasyMaleA.png'
const LOOK = { portrait: PORTRAIT, token: PORTRAIT, figure: 'pawn' as const, body: '', skin: '' }

function makeWorld() {
  const inboxes = new Map<string, Inbox>()
  const clock = { ms: 1_000_000 }
  const system = testSystem()
  const content: WorldContent = {
    worlds: new Map([['test', { id: 'test', name: 'Test', system: 'test', provincialTiles: [{ q: 0, r: 0 }], within: null }]]),
    scenes: new Map([[sceneKey('test', 'hall'), HALL]]),
  }
  const send = (id: string, message: ServerMessage): void => void inboxes.get(id)?.push(message)
  const world = new World({ content, system, roles: new Roles(), now: () => clock.ms, rng: scriptedRng([]), send })
  const join = (key: string, change: Partial<TestState> = {}, gm = false) => {
    const state: TestState = { ...system.movement.newcomer(), ...change }
    const playing = gm ? null : { character: `${key}-character`, name: key, look: LOOK, state }
    const id = world.connect({ userId: key, admin: gm }, { mode: gm ? 'gm' : 'player', world: 'test', scene: 'hall' }, playing)!
    const inbox: Inbox = []
    inboxes.set(id, inbox)
    world.sendZone(id)
    const say = (message: ClientMessage): void => handle(world, id, message)
    /** A step, and the time for it to end. */
    const step = (x: number, y: number, elevation?: number): void => {
      say({ t: 'move', x, y, facing: NORTH, ...(elevation === undefined ? {} : { elevation }) })
      clock.ms += 3 * STEP_MS
    }
    const pace = () => ofType(inbox, 'pace').at(-1)
    const lastMove = (of: string) => ofType(inbox, 'actor.move').filter(move => move.id === of).at(-1)
    return { id, inbox, say, step, state, pace, lastMove }
  }
  return { world, join }
}

test('a character climbs on its own beside a wall, and nowhere else; climbing down is paid as a climb, and back on the floor it walks', () => {
  const { world, join } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.step(5, 2, 5)
  assert.equal(world.heightOf(ada.id), 0, 'nothing to climb in the open')
  ada.step(4, 1)
  ada.step(4, 1, 5)
  assert.deepEqual([world.heightOf(ada.id), ada.pace()?.action], [5, 'climb'], 'beside the wall she climbs')
  assert.deepEqual(bo.lastMove(ada.id), { t: 'actor.move', id: ada.id, x: 4, y: 1, facing: NORTH, ms: 2 * STEP_MS, elevation: 5, action: 'climb' })
  ada.step(5, 2, 5)
  assert.equal(world.heightOf(ada.id), 5, 'and cannot step off the wall up there')
  ada.step(4, 1, 10)
  assert.equal(world.heightOf(ada.id), 5, 'no higher than a step below the level above')
  ada.step(4, 1, 0)
  assert.deepEqual([world.heightOf(ada.id), ada.pace()?.action], [0, 'walk'])
  assert.equal(bo.lastMove(ada.id)?.ms, 2 * STEP_MS, 'climbing down is a climb')
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text.startsWith('falls')), false)
})

test('a character swims on its own in deep water, dives to its depth, and walks out of it', () => {
  const { world, join } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  for (const [x, y] of [[4, 2], [3, 2], [2, 2]] as const) ada.step(x, y)
  assert.equal(ada.pace()?.action, 'swim', 'deep water is swum')
  assert.match(ada.pace()?.lines.join(' ') ?? '', /Swimming here\./, 'and its Speed for swimming shows only now')
  assert.equal(bo.lastMove(ada.id)?.ms, 2 * STEP_MS)
  ada.step(2, 2, -5)
  ada.step(2, 2, -10)
  assert.equal(world.heightOf(ada.id), -10)
  ada.step(2, 2, -15)
  assert.equal(world.heightOf(ada.id), -10, 'the pool is 10 feet deep')
  ada.step(3, 2, -10)
  assert.equal(world.heightOf(ada.id), -10, 'and has no side but the pool\'s')
  ada.step(2, 2, -5)
  ada.step(2, 2, 0)
  ada.step(3, 2)
  assert.deepEqual([world.heightOf(ada.id), ada.pace()?.action], [0, 'walk'], 'out of the water she walks')
  assert.equal(bo.lastMove(ada.id)?.ms, 2 * STEP_MS, 'the step out is still a swim')
})

test('a flyer flies wherever it is quicker, up through open air into the level above and back; a preferred way is kept where it works', () => {
  const { world, join } = makeWorld()
  const ada = join('ada', { flies: true })
  const plain = join('bo')
  plain.say({ t: 'movement', action: 'fly' })
  assert.equal(plain.pace()?.prefer, null, 'one with no flight cannot prefer it')
  assert.deepEqual(Object.keys(ada.pace()?.ways ?? {}), ['walk', 'climb', 'swim', 'fly'])
  ada.step(4, 2)
  assert.equal(ada.pace()?.action, 'fly', 'quicker than walking, even on the floor')
  ada.say({ t: 'movement', action: 'walk' })
  assert.deepEqual([ada.pace()?.prefer, ada.pace()?.action], ['walk', 'walk'], 'she prefers to walk where she can')
  ada.step(5, 2)
  ada.step(5, 2, 5)
  assert.deepEqual([world.heightOf(ada.id), ada.pace()?.action], [5, 'fly'], 'and flies where she cannot walk')
  ada.say({ t: 'movement', action: null })
  ada.step(5, 2, 10)
  assert.equal(world.levelOf(ada.id), 1, 'up through the open air')
  assert.equal(world.heightOf(ada.id), 0)
  assert.equal(ofType(ada.inbox, 'zone').at(-1)?.level, 1)
  ada.step(5, 2, -5)
  assert.deepEqual([world.levelOf(ada.id), world.heightOf(ada.id)], [0, 5], 'and down again, under the level above')
})

test('one that can no longer fly falls through open air to the floor below; one a changed scene no longer holds up comes down', () => {
  const { world, join } = makeWorld()
  const ada = join('ada', { flies: true })
  ada.step(5, 2, 5)
  ada.step(5, 2, 10)
  ada.state.flies = false
  ada.say({ t: 'movement', action: 'walk' })
  assert.deepEqual([world.levelOf(ada.id), world.heightOf(ada.id)], [0, 0], 'she falls through the air to the floor below')
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: ada.id, text: 'falls 10 feet.' })
  ada.step(4, 1)
  ada.step(4, 1, 5)
  assert.equal(world.heightOf(ada.id), 5)
  // A Game Master makes both walls beside her ones that may not be climbed.
  const smooth = [{ tile: 'wall', climbable: false }]
  const rows = ['#xxxxxxx#', '#..x....#', '#~~.....#', '#.....H.#', '#########']
  const changed = { ...HALL, legend: { ...HALL.legend, x: smooth }, rows, levels: HALL.levels.map(each => (each.level === 0 ? { ...each, rows } : each)) }
  world.replaceMap({ ...floorOf(changed, 0)!, rev: HALL.rev + 1 })
  assert.equal(world.heightOf(ada.id), 0)
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: ada.id, text: 'falls 5 feet.' })
})

test('a Game Master drives a creature up and down the ways its Speeds give it, climbing and swimming at half its Speed without their own', () => {
  const { world, join } = makeWorld()
  const gm = join('gm', {}, true)
  gm.say({ t: 'control', id: 'test/hall/bat' })
  assert.deepEqual(gm.pace()?.ways, { walk: { walkMs: 6000, hurriedMs: null }, climb: { walkMs: 12000, hurriedMs: null },
    swim: { walkMs: 12000, hurriedMs: null }, fly: { walkMs: 1000, hurriedMs: null } })
  assert.deepEqual(gm.pace()?.lines, ['Playing Bat (Animal).', 'Walks a square in 6 s.', 'Climbing here.', 'Flying here.'], 'as its game system says')
  gm.step(4, 3, 5)
  assert.deepEqual([world.creatureHeight('test/hall/bat'), gm.pace()?.action], [5, 'fly'])
  gm.say({ t: 'movement', action: 'climb' })
  assert.equal(gm.pace()?.action, 'climb', 'beside the wall it may climb instead')
  gm.say({ t: 'movement', action: 'burrow' })
  assert.equal(gm.pace()?.prefer, 'climb', 'it has no Burrow Speed')
  gm.step(4, 3, 0)
  assert.deepEqual([world.creatureHeight('test/hall/bat'), gm.pace()?.action], [0, 'fly'], 'down to the floor, where flying is quickest')
})
