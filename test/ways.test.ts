import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Facing } from '../src/models/grid.ts'
import type { GameMap, Within, WorldInfo } from '../src/models/map.ts'
import type { ClientMessage } from '../src/models/protocol.ts'
import type { Role } from '../src/models/role.ts'
import { testMap } from '../src/testing/maps.ts'
import { sceneKey } from '../src/utils/map.ts'
import type { WorldContent } from '../src/world/content.ts'
import { Roles } from '../src/world/roles.ts'
import { World } from '../src/world/world.ts'
import { scriptedRng } from '../src/utils/dice.ts'
import { handle, ofType, testSystem, type Inbox } from '../src/testing/system.ts'

const NORTH: Facing = 0
const EAST: Facing = 2
const SOUTH: Facing = 4
const WEST: Facing = 6
const WALK_MS = 1000
const LOOK = {
  portrait: 'portraits/characterLargeMale-fantasyMaleA.png', token: 'portraits/characterLargeMale-fantasyMaleA.png',
  figure: 'pawn' as const, body: '', skin: '',
}
const ROOM_ROWS = ['#####', '#...#', '#...#', '#...#', '#####']

/** A keep of two levels: stairs between them in the south-east corner, an elevator in the south-west, and a teleporter below to the room. */
const KEEP = testMap({
  id: 'keep', legend: { '.': 'floor', '#': 'wall' }, rows: ROOM_ROWS,
  levels: [{ level: -1, rows: ROOM_ROWS, height: 20 }],
  ways: [
    { id: 'down', kind: 'stairs', at: { x: 3, y: 3, level: 0 }, to: { way: 'up' } },
    { id: 'up', kind: 'stairs', at: { x: 3, y: 3, level: -1 }, to: { way: 'down' } },
    { id: 'lift', kind: 'elevator', at: { x: 1, y: 3 }, levels: [0, -1] },
    { id: 'gate', kind: 'teleporter', name: 'Blue gate', at: { x: 3, y: 1, level: -1 }, to: { scene: 'room' } },
  ],
})
const ROOM = testMap({ id: 'room', legend: { '.': 'floor', '#': 'wall' }, rows: ROOM_ROWS })

const OPEN = Array<string>(10).fill('..........')
/** Two fields side by side, one Super Tile each, with nothing between them. */
const WEST_FIELD = testMap({ id: 'west-field', legend: { '.': 'floor' }, rows: OPEN, spawn: { x: 9, y: 5 } })
const EAST_FIELD = testMap({
  id: 'east-field', legend: { '.': 'floor', '#': 'wall' }, rows: ['#.........', ...OPEN.slice(1)],
  at: { provincial: { q: 0, r: 0 }, mega: { x: 4, y: 4 }, super: { x: 1, y: 0 } },
})

/** Content holding these worlds, each with no Provincial Tile but the first, and these scenes. */
function contentOf(maps: GameMap[], within: Record<string, Within> = {}): WorldContent {
  const worlds = new Map<string, WorldInfo>()
  for (const map of maps) {
    worlds.set(map.world, { id: map.world, name: map.world, system: 'test', provincialTiles: [{ q: 0, r: 0 }], within: within[map.world] ?? null })
  }
  return {
    worlds,
    scenes: new Map(maps.map(map => [sceneKey(map.world, map.id), map])),
  }
}

function makeWorld(content: WorldContent) {
  const inboxes = new Map<string, Inbox>()
  const clock = { ms: 1_000_000 }
  const system = testSystem()
  /** The characters carried into another world, by id, and the world. */
  const carried: [string, string][] = []
  const world = new World({
    content, system, roles: new Roles(), now: () => clock.ms, rng: scriptedRng([]),
    send: (playerId, message) => inboxes.get(playerId)?.push(message), carried: (id, into) => void carried.push([id, into]),
  })
  /** Connects a member as a Player on a scene, or as a Game Master. */
  const join = (
    key: string, scene: string, { gm = false, world: worldId = 'test', reach }: { gm?: boolean; world?: string; reach?: Map<string, Role> } = {},
  ) => {
    const playing = gm ? null : { character: `${key}-character`, name: key, look: LOOK, state: system.movement.newcomer() }
    const id = world.connect({ userId: key, admin: gm }, { mode: gm ? 'gm' : 'player', world: worldId, scene }, playing, reach)
    assert.ok(id, `${key} comes in`)
    const inbox = inboxes.get(id) ?? []
    inboxes.set(id, inbox)
    world.sendZone(id)
    const say = (message: ClientMessage): void => handle(world, id, message)
    /** Steps, and lets the step end before the next. */
    const step = (x: number, y: number, facing: Facing): void => {
      say({ t: 'move', x, y, facing })
      clock.ms += WALK_MS * 2
    }
    return { id, inbox, say, step }
  }
  return { world, join, carried }
}

test('stairs take a character who walks onto them to where they lead, and both levels see it go and come', () => {
  const { world, join } = makeWorld(contentOf([KEEP, ROOM]))
  const ada = join('ada', 'keep')
  const bo = join('bo', 'keep')
  ada.step(2, 2, SOUTH)
  ada.step(3, 3, SOUTH)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 3, facing: SOUTH }, 'on the stairs up, below')
  const zone = ofType(ada.inbox, 'zone').at(-1)
  assert.equal(zone?.level, -1)
  assert.deepEqual(zone?.actors, [{ id: ada.id, x: 3, y: 3, facing: SOUTH, look: LOOK }], 'bo is on the level above, and not seen')
  assert.deepEqual(ofType(bo.inbox, 'actor.remove'), [{ t: 'actor.remove', id: ada.id }])
  assert.deepEqual(ofType(bo.inbox, 'log').at(-1), { t: 'log', id: ada.id, text: 'takes the stairs.' })

  ada.step(3, 2, NORTH)
  assert.equal(ofType(ada.inbox, 'zone').at(-1)?.level, -1, 'stepping off the stairs is a step like any other')
  ada.step(3, 3, SOUTH)
  assert.equal(ofType(ada.inbox, 'zone').at(-1)?.level, 0, 'and back onto them goes up again')
  assert.deepEqual(ofType(bo.inbox, 'log').at(-1), { t: 'log', id: ada.id, text: 'arrives.' })
})

test('an elevator takes one who uses it beside it to the level they choose, and refuses one too far away or a level it does not go to', () => {
  const { world, join } = makeWorld(contentOf([KEEP, ROOM]))
  const ada = join('ada', 'keep')
  ada.say({ t: 'use', way: 'lift', level: -1 })
  assert.equal(ofType(ada.inbox, 'notice').at(-1)?.text, 'Stand beside the elevator to use it.', 'from two squares away')
  ada.step(1, 2, SOUTH)
  ada.say({ t: 'use', way: 'lift', level: 0 })
  assert.equal(ofType(ada.inbox, 'notice').at(-1)?.text, 'The elevator does not go there.', 'it is on this level already')
  ada.say({ t: 'use', way: 'lift', level: -1 })
  assert.deepEqual(world.at(ada.id), { x: 1, y: 3, facing: SOUTH }, 'standing in the elevator, below')
  assert.equal(ofType(ada.inbox, 'zone').at(-1)?.level, -1)
  ada.say({ t: 'use', way: 'down' })
  assert.equal(ofType(ada.inbox, 'notice').at(-1)?.text, 'There is nothing like that here to use.',
    'the stairs down are on the level above, and are walked onto besides')
})

test('a teleporter takes one who uses it to another scene, at its spawn when the way names nothing more', () => {
  const { world, join } = makeWorld(contentOf([KEEP, ROOM]))
  const ada = join('ada', 'keep')
  const here = join('cy', 'room')
  ada.step(2, 2, SOUTH)
  ada.step(3, 3, SOUTH)
  ada.step(3, 2, NORTH)
  ada.say({ t: 'use', way: 'gate' })
  const zone = ofType(ada.inbox, 'zone').at(-1)
  assert.deepEqual([zone?.scene, zone?.level], ['room', 0])
  assert.deepEqual(world.at(ada.id), { x: 1, y: 1, facing: NORTH }, 'at the room\'s spawn')
  assert.deepEqual(ofType(here.inbox, 'actor.add').at(-1)?.actor.id, ada.id, 'the room sees them arrive')
})

test('a level walks on into the scene beside it, and the exits it is sent are the cells there that are open', () => {
  const { world, join } = makeWorld(contentOf([WEST_FIELD, EAST_FIELD]))
  const ada = join('ada', 'west-field')
  const exits = ofType(ada.inbox, 'zone').at(-1)?.exits ?? []
  assert.deepEqual(exits.map(({ x, y }) => `${x},${y}`).sort(), ['10,1', '10,2', '10,3', '10,4', '10,5', '10,6', '10,7', '10,8', '10,9'],
    'the field beside has a wall in its north-west corner')
  ada.step(10, 5, EAST)
  const zone = ofType(ada.inbox, 'zone').at(-1)
  assert.equal(zone?.scene, 'east-field')
  assert.deepEqual(world.at(ada.id), { x: 0, y: 5, facing: EAST })
  ada.step(-1, 4, WEST)
  assert.equal(ofType(ada.inbox, 'zone').at(-1)?.scene, 'west-field', 'and back, diagonally')
  assert.deepEqual(world.at(ada.id), { x: 9, y: 4, facing: WEST })
  ada.step(10, 0, NORTH)
  assert.deepEqual(world.at(ada.id), { x: 9, y: 4, facing: NORTH }, 'not into the wall, nor two squares at once')
})

test('a level does not walk on into the scene beside it where the floors are not as high', () => {
  const sunken = { ...EAST_FIELD, levels: EAST_FIELD.levels.map(level => ({ ...level, elevation: -10 })), elevation: -10 }
  const { join } = makeWorld(contentOf([WEST_FIELD, sunken]))
  const ada = join('ada', 'west-field')
  assert.deepEqual(ofType(ada.inbox, 'zone').at(-1)?.exits, [])
})

test('an edge leads one who walks off its side to the side it names, as far along it as they left', () => {
  const road = testMap({
    id: 'road', legend: { '.': 'floor', '#': 'wall' }, rows: ['#####', '#....', '#....', '#....', '#####'],
    ways: [{ id: 'on', kind: 'edge', level: 0, side: 'east', to: { scene: 'yard', side: 'west' } }],
  })
  const yard = testMap({ id: 'yard', legend: { '.': 'floor' }, rows: OPEN, at: { provincial: { q: 0, r: 0 }, mega: { x: 5, y: 5 }, super: { x: 5, y: 5 } } })
  const { world, join } = makeWorld(contentOf([road, yard]))
  const ada = join('ada', 'road')
  ada.step(2, 2, EAST)
  ada.step(3, 3, EAST)
  ada.step(4, 3, EAST)
  ada.step(5, 3, EAST)
  assert.equal(ofType(ada.inbox, 'zone').at(-1)?.scene, 'yard')
  assert.deepEqual(world.at(ada.id), { x: 0, y: 3, facing: EAST })
})

test('one who walks off the edge of a world that lies within a scene comes out where it lies', () => {
  const board = { ...testMap({ id: 'board', legend: { '.': 'floor' }, rows: ['....', '....', '....', '....'] }), world: 'chess' }
  const { world, join } = makeWorld(contentOf([ROOM, board], { chess: { world: 'test', scene: 'room', x: 3, y: 1 } }))
  const ada = join('ada', 'board', { world: 'chess' })
  ada.step(0, 1, WEST)
  ada.step(-1, 1, WEST)
  const zone = ofType(ada.inbox, 'zone').at(-1)
  assert.deepEqual([zone?.world, zone?.scene], ['test', 'room'])
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: WEST })
})

test('a Game Master goes to a level of a scene; a level there is not goes nowhere', () => {
  const { join } = makeWorld(contentOf([KEEP, ROOM]))
  const gm = join('gm', 'keep', { gm: true })
  gm.say({ t: 'go', world: 'test', scene: 'keep', level: -1 })
  assert.equal(ofType(gm.inbox, 'zone').at(-1)?.level, -1)
  gm.say({ t: 'go', world: 'test', scene: 'keep', level: -5 })
  assert.equal(ofType(gm.inbox, 'zone').length, 2)
})

test('a Game Master goes to the scenes of the worlds they direct, and never to another\'s, though someone in play is there', () => {
  const board = { ...testMap({ id: 'board', legend: { '.': 'floor' }, rows: ['....', '....', '....', '....'] }), world: 'chess' }
  const { world, join } = makeWorld(contentOf([ROOM, board], { chess: { world: 'test', scene: 'room', x: 3, y: 1 } }))
  const gmId = world.connect({ userId: 'gm', admin: false }, { mode: 'gm', world: 'test', scene: 'room' }, null, new Map([['test', 'gamemaster']]))
  assert.ok(gmId)
  join('ada', 'board', { world: 'chess' })
  handle(world, gmId, { t: 'go', world: 'chess', scene: 'board' })
  assert.equal(world.directsIn('gm', 'chess'), false)
  assert.equal(world.directsIn('gm', 'test'), true)
  assert.equal(world.onScene('chess', 'board'), true)
  assert.notEqual(world.seats.player(gmId)?.place.map.world, 'chess', 'still where they were')
})

test('a way into another world takes a character only where its player may be, and their role there is that world\'s', () => {
  const board = { ...testMap({ id: 'board', legend: { '.': 'floor' }, rows: ['....', '....', '....', '....'] }), world: 'chess' }
  const { world, join, carried } = makeWorld(contentOf([ROOM, board], { chess: { world: 'test', scene: 'room', x: 3, y: 1 } }))
  const ada = join('ada', 'board', { world: 'chess', reach: new Map([['chess', 'player']]) })
  const bo = join('bo', 'board', { world: 'chess', reach: new Map<string, Role>([['chess', 'player'], ['test', 'assistant']]) })
  for (const each of [ada, bo]) {
    each.step(0, 1, WEST)
    each.step(-1, 1, WEST)
  }
  assert.equal(world.seats.player(ada.id)?.place.map.world, 'chess', 'Ada\'s grants reach no further')
  assert.equal(ofType(ada.inbox, 'notice').at(-1)?.text, 'That way leads into a world you may not enter.')
  const there = world.seats.player(bo.id)!
  assert.deepEqual([there.place.map.world, there.role], ['test', 'assistant'], 'Bo is an Assistant GM where he arrives')
  assert.deepEqual(ofType(bo.inbox, 'role').at(-1), { t: 'role', role: 'assistant' })
  assert.deepEqual(carried, [['bo-character', 'test']], 'Bo\'s Actor is carried into the world he comes to, as a copy (owner, 2026-11-29)')
})

test('an improvised action goes to those who direct its world, and no other Game Master in play', () => {
  const board = { ...testMap({ id: 'board', legend: { '.': 'floor' }, rows: ['....', '....', '....', '....'] }), world: 'chess' }
  const { join } = makeWorld(contentOf([ROOM, board]))
  const theirs = join('gm-test', 'room', { gm: true, reach: new Map([['test', 'gamemaster']]) })
  const chess = join('gm-chess', 'room', { gm: true, reach: new Map<string, Role>([['test', 'assistant'], ['chess', 'gamemaster']]) })
  const ada = join('ada', 'board', { world: 'chess' })
  ada.say({ t: 'act', text: 'I set up the pieces.' })
  assert.equal(ofType(theirs.inbox, 'improvised').length, 0, 'a Game Master of another world')
  assert.equal(ofType(chess.inbox, 'improvised').length, 1, 'one who directs the board\'s world, wherever they stand')
  theirs.say({ t: 'resolve', id: ofType(chess.inbox, 'improvised')[0]!.id, text: 'Done.' })
  assert.equal(ofType(ada.inbox, 'resolved').length, 0, 'nor may another world\'s resolve it')
})

test('chat in the shared play is its world\'s: out of character, a member in another world hears none of it', () => {
  const board = { ...testMap({ id: 'board', legend: { '.': 'floor' }, rows: ['....', '....', '....', '....'] }), world: 'chess' }
  const { join } = makeWorld(contentOf([ROOM, board]))
  const ada = join('ada', 'room')
  const bo = join('bo', 'board', { world: 'chess' })
  const cy = join('cy', 'room')
  ada.say({ t: 'chat', text: '/ooc anyone for chess?', rollMode: 'publicroll' })
  assert.equal(ofType(cy.inbox, 'chat').length, 1, 'Cy, in the same world')
  assert.equal(ofType(bo.inbox, 'chat').length, 0, 'Bo, in another')
})

test('a level the scene no longer has, once it is saved, sends whoever stood on it to the scene\'s spawn', () => {
  const { world, join } = makeWorld(contentOf([KEEP, ROOM]))
  const ada = join('ada', 'keep')
  ada.step(2, 2, SOUTH)
  ada.step(3, 3, SOUTH)
  const flat = testMap({ id: 'keep', legend: { '.': 'floor', '#': 'wall' }, rows: ROOM_ROWS })
  world.replaceMap({ ...flat, rev: 2 })
  const zone = ofType(ada.inbox, 'zone').at(-1)
  assert.deepEqual([zone?.level, zone?.rev], [0, 2])
  assert.deepEqual(world.at(ada.id), { x: 1, y: 1, facing: SOUTH })
})

test('a follower takes the way its leader takes, and comes out beside them', () => {
  const keep = { ...KEEP, creatures: [{ id: 'hound', name: 'Hound', kind: 'animal' as const, x: 1, y: 1, facing: SOUTH, speed: 40, events: [] }] }
  const { world, join } = makeWorld(contentOf([keep, ROOM]))
  const ada = join('ada', 'keep')
  const gm = join('gm', 'keep', { gm: true })
  const here = join('cy', 'room')
  gm.say({ t: 'follow', id: 'test/keep/hound', leader: ada.id })
  ada.step(2, 2, SOUTH)
  ada.step(3, 3, SOUTH)
  ada.step(3, 2, NORTH)
  ada.say({ t: 'use', way: 'gate' })
  assert.deepEqual(world.creatureAt('test/keep/hound'), { x: 1, y: 1, facing: SOUTH }, 'on the room\'s spawn, where she came out')
  assert.ok(ofType(ada.inbox, 'zone').at(-1)?.actors.some(actor => actor.id === 'test/keep/hound'), 'her zone holds it')
  assert.deepEqual(ofType(here.inbox, 'actor.add').map(add => add.actor.id), [ada.id, 'test/keep/hound'], 'the room sees her arrive, then her follower')
  assert.ok(ofType(gm.inbox, 'actor.remove').some(gone => gone.id === 'test/keep/hound'), 'the level she left sees it go')
})
