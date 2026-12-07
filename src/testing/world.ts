/**
 * A world to test with: the test system (system.ts), the world `test` holding the scenes given, and
 * members who come in as Players or Game Masters, each with an inbox of what they are sent.
 * world.test.ts plays in a small room, creatures.test.ts in a hall with creatures in it.
 */
import assert from 'node:assert/strict'
import type { Facing } from '../types/grid.ts'
import type { EventCommand, EventCondition, EventTrigger, GameEvent } from '../types/events.ts'
import type { GameMap } from '../types/map/map.ts'
import type { PartyRole, Role } from '../types/role.ts'
import type { ClientMessage } from '../types/protocol/protocol.ts'
import { testMap } from './maps.ts'
import { sceneKey } from '../utils/map.ts'
import type { WorldContent } from '../world/content.ts'
import { Roles } from '../world/roles.ts'
import type { TableKept } from '../types/kept.ts'
import type { AtTable } from '../world/seats.ts'
import { World, type WorldOptions } from '../world/world/world.ts'
import { scriptedRng } from '../utils/dice.ts'
import { TEST_ROUND_SECONDS, handle, ofType, testSystem, type Inbox, type TestState } from './system.ts'

/**
 * A room three squares across with a wall in its middle and rubble along its south side;
 * characters arrive in its north-west corner, facing north.
 */
export const ROOM = testMap({
  id: 'room', name: 'Room', legend: { '.': 'floor', '#': 'wall', ':': 'rubble' },
  rows: [
    '#####',
    '#...#',
    '#.#.#',
    '#:::#',
    '#####',
  ],
})
/** Content holding the world `test`, and any other world the scenes given are in, with these scenes in it. */
export function contentOf(...maps: GameMap[]): WorldContent {
  return {
    worlds: new Map(['test', ...maps.map(map => map.world)].map(id => [
      id, { id, name: id === 'test' ? 'Test' : id, system: 'test', provincialTiles: [{ q: 0, r: 0 }], within: null },
    ])),
    scenes: new Map(maps.map(map => [sceneKey(map.world, map.id), map])),
  }
}
const roomContent = contentOf(ROOM)
/**
 * How a test member comes in: as a Game Master, a platform admin, in another world, on a scene other than the first, with a party,
 * and with their role in each world (`reach`) where not the same in every one.
 */
type Coming = {
  gm?: boolean; admin?: boolean; world?: string; scene?: string; state?: Partial<TestState>; copy?: { key: string; name: string }
  party?: { id: string; name: string; role: PartyRole }; reach?: Readonly<Record<string, Role>>
}
export const GM: Coming = { gm: true }
/** Every test character looks the same. */
const PORTRAIT = 'portraits/characterLargeMale-fantasyMaleA.png'
export const LOOK = { portrait: PORTRAIT, token: PORTRAIT, figure: 'pawn' as const, body: '', skin: '' }
/** In the test system a square takes a second at a walk and half that at a dash. */
export const WALK_MS = 1000
export const DASH_MS = 500
export const ROUND_MS = TEST_ROUND_SECONDS * 1000
export const NORTH: Facing = 0
export const EAST: Facing = 2
export const SOUTH: Facing = 4
export const WEST: Facing = 6

/** What every character may do in the test system. */
export const VERBS = testSystem().actions.verbs(testSystem().movement.newcomer())

type Joined = {
  id: string
  inbox: Inbox
  say(message: ClientMessage): void
  step(x: number, y: number, facing: Facing): void
  dash(on: boolean): void
}

/** A game's own world on the engine's, and how it handles what a player asks (world/handle.ts), as PlayTable's tests make theirs. */
type Game<W extends World> = { world?(options: WorldOptions): W; handle?(world: W, playerId: string, message: ClientMessage): void }

/**
 * A world on the test system, its clock held still until a test moves it, with the world's settings given (config/settings.ts).
 * `kept` is what its table kept to start from; `known`, the characters there are, by id, as the table
 * brings them back on its maps with their players away (WorldOptions.character), each member who
 * comes in as a Player adding theirs. Without it, a character comes back as its player comes in. `faces` are
 * the dice its rolls show, in order. `game` makes a game's own world instead, played as it handles what is asked.
 */

export function makeWorld<W extends World = World>(
  content: WorldContent = roomContent, settings: Readonly<Record<string, string>> = {}, kept?: TableKept, known?: Map<string, AtTable>, faces: number[] = [],
  game: Game<W> = {},
) {
  const inboxes = new Map<string, Inbox>()
  const clock = { ms: 1_000_000 }
  const system = testSystem()
  const options: WorldOptions = {
    content, system, roles: new Roles(), now: () => clock.ms, rng: scriptedRng(faces), settings: () => settings,
    send: (playerId, message) => inboxes.get(playerId)?.push(message), ...(kept ? { kept } : {}),
    ...(known ? { character: (id: string) => known.get(id) ?? null } : {}),
  }
  const world = game.world?.(options) ?? (new World(options) as W)
  const first = [...content.scenes.values()][0]?.id ?? ''
  /** Connects a member, as a Player on the first scene unless they come another way. A Game Master is a platform admin. */
  const join = (key: string, { gm = false, admin = gm, world: at = 'test', scene = first, state = {}, copy, party, reach }: Coming = {}): Joined => {
    const name = `${key}'s character`
    const view = { title: name, subtitle: 'A test character', sections: [] }
    const playing = gm ? null : { character: `${key}-character`, name, look: LOOK, state: { ...system.movement.newcomer(), ...state }, view }
    if (playing) known?.set(playing.character, { ...playing, userId: key, world: at, scene })
    const roles = reach ? new Map(Object.entries(reach)) : undefined
    const id = world.connect({ userId: key, admin }, { mode: gm ? 'gm' : 'player', world: at, scene }, playing, roles, copy ?? null, party ?? null)
    assert.ok(id, `${key} comes in`)
    const inbox = inboxes.get(id) ?? []
    inboxes.set(id, inbox)
    world.sendZone(id)
    const say = (message: ClientMessage): void => (game.handle ?? handle)(world, id, message)
    return { id, inbox, say, step: (x, y, facing) => say({ t: 'move', x, y, facing }), dash: on => say({ t: 'select', cost: 'go', verb: on ? 'dash' : null }) }
  }
  /** Lets a walked step end before the next. */
  const wait = (ms: number): void => void (clock.ms += ms)
  /** Lets the clock run on a second at a time, ending rounds as it passes them and playing turns. */
  const run = (seconds: number): void => {
    for (let second = 0; second < seconds; second++) {
      wait(1000)
      world.tick()
    }
  }
  return { world, clock, join, wait, run }
}

/** An event of one page, in force always, set off as `trigger` says and doing `commands`. */
export const eventOf = (id: string, trigger: EventTrigger, commands: EventCommand[], conditions: EventCondition[] = []): GameEvent =>
  ({ id, name: id, pages: [{ conditions, trigger, commands }] })

export function hallWithCreatures() {
  const hall = {
    ...testMap({ id: 'hall', legend: { '.': 'floor', '#': 'wall' }, rows: ['##########', ...Array<string>(4).fill('#........#'), '##########'] }),
    creatures: [
      {
        id: 'wolf', name: 'Gray wolf', kind: 'animal' as const, x: 7, y: 1, facing: SOUTH, speed: 40,
        events: [eventOf('growl', { on: 'near', within: 3 }, [{ do: 'emote', text: 'growls.' }, { do: 'approach' }])],
      },
      {
        id: 'keeper', name: 'Innkeeper', kind: 'npc' as const, x: 1, y: 4, facing: NORTH, speed: 30,
        events: [eventOf('welcome', { on: 'hears', words: 'hello' }, [{ do: 'say', text: 'Welcome, traveler.' }])],
      },
    ],
  }
  return { ...makeWorld(contentOf(hall)), hall }
}

export const GOBLIN = 'test/arena/goblin'
export const KEEPER = 'test/arena/keeper'

/** A room with a wall jutting into it, a goblin at its east end and an innkeeper at its west; characters arrive at its north-west corner. */
export function arena(settings: Readonly<Record<string, string>> = {}) {
  return makeWorld(contentOf(arenaMap()), settings)
}

/** The arena's map, for a test to change before it makes a world of it. */
export function arenaMap(): GameMap {
  const map = {
    ...testMap({
      id: 'arena', legend: { '.': 'floor', '#': 'wall' },
      rows: [
        '############',
        '#..........#',
        '#..........#',
        '#....#.....#',
        '#....#.....#',
        '############',
      ],
    }),
    creatures: [
      { id: 'goblin', name: 'Goblin', kind: 'monster' as const, x: 9, y: 1, facing: WEST, speed: 30, events: [] },
      { id: 'keeper', name: 'Innkeeper', kind: 'npc' as const, x: 1, y: 4, facing: SOUTH, speed: 30, events: [] },
    ],
  }
  return map
}

/** Ends each turn as its driver until it is the turn of the one named: each in `drivers` ends the turn of the actor of its id. */
export function turnsUntil(watcher: Inbox, id: string, drivers: Record<string, { say(message: ClientMessage): void }>): void {
  for (let tries = 0; tries < 10; tries++) {
    const turn = ofType(watcher, 'encounter').at(-1)?.encounter?.turn
    if (turn === id) return
    const driver = turn ? drivers[turn] : undefined
    assert.ok(driver, `nobody here ends ${turn}'s turn`)
    driver.say({ t: 'turn.end' })
  }
  assert.fail(`it never came to ${id}'s turn`)
}
