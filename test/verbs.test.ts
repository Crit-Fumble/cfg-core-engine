import assert from 'node:assert/strict'
import { SETTING } from '../src/constants/settings.ts'
import { test } from 'node:test'
import type { ClientMessage } from '../src/models/protocol.ts'
import { sceneKey } from '../src/utils/map.ts'
import { testMap } from '../src/testing/maps.ts'
import type { WorldContent } from '../src/world/content.ts'
import { Roles } from '../src/world/roles.ts'
import { World } from '../src/world/world.ts'
import { scriptedRng } from '../src/utils/dice.ts'
import { TEST_ROUND_SECONDS, handle, ofType, testSystem, type Inbox, type TestState } from '../src/testing/system.ts'

/** A room five squares across with nothing in it; characters arrive in its north-west corner. */
const HALL = testMap({ id: 'hall', legend: { '.': 'floor', '#': 'wall' }, rows: ['#######', '#.....#', '#.....#', '#######'] })
const CONTENT: WorldContent = {
  worlds: new Map([['test', { id: 'test', name: 'Test', system: 'test', provincialTiles: [{ q: 0, r: 0 }], within: null }]]),
  scenes: new Map([[sceneKey(HALL.world, HALL.id), HALL]]),
}
const ROUND_MS = TEST_ROUND_SECONDS * 1000
const PORTRAIT = 'portraits/characterLargeMale-fantasyMaleA.png'
const LOOK = { portrait: PORTRAIT, token: PORTRAIT, figure: 'pawn' as const, body: '', skin: '' }

function makeWorld(settings: Readonly<Record<string, string>> = {}) {
  const inboxes = new Map<string, Inbox>()
  const clock = { ms: 1_000_000 }
  const system = testSystem()
  const world = new World({
    content: CONTENT, system, roles: new Roles(), now: () => clock.ms, rng: scriptedRng([]), settings: () => settings,
    send: (playerId, message) => inboxes.get(playerId)?.push(message),
  })
  const states = new Map<string, TestState>()
  const join = (key: string, gm = false) => {
    const state = system.movement.newcomer()
    if (!gm) states.set(key, state)
    const playing = gm ? null : { character: `${key}-character`, name: key, look: LOOK, state }
    const id = world.connect({ userId: key, admin: gm }, { mode: gm ? 'gm' : 'player', world: 'test', scene: 'hall' }, playing)!
    const inbox = inboxes.get(id) ?? []
    inboxes.set(id, inbox)
    world.sendZone(id)
    const say = (message: ClientMessage): void => handle(world, id, message)
    return { id, inbox, say }
  }
  /** Ends the round the clock is in. */
  const endRound = (): void => {
    clock.ms += ROUND_MS
    world.tick()
  }
  return { world, join, endRound, states, clock }
}

test('a selected verb taken once waits a round for a target in reach, is taken at the round\'s end, and is then let go', () => {
  const { join, endRound, states } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.say({ t: 'select', cost: 'go', verb: 'wave' })
  assert.deepEqual(ofType(ada.inbox, 'verbs').at(-1)?.selected, { go: 'wave' })
  endRound()
  assert.deepEqual(states.get('ada')?.waved, [], 'with no target, a verb that needs one is skipped and stays selected')
  ada.say({ t: 'target', id: bo.id })
  endRound()
  assert.deepEqual(states.get('ada')?.waved, ['bo'])
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === ada.id && line.text === 'waves at bo.'), 'everyone on the map reads it')
  assert.deepEqual(ofType(ada.inbox, 'verbs').at(-1)?.selected, {}, 'a verb taken once is let go once taken')
  endRound()
  assert.deepEqual(states.get('ada')?.waved, ['bo'])
})

test('at a round\'s end each one\'s turn starts as its place in the order comes, what it selected is taken, and its turn ends', () => {
  const { join, endRound, states } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  states.get('ada')!.counts = true
  ada.say({ t: 'target', id: bo.id })
  ada.say({ t: 'select', cost: 'go', verb: 'wave' })
  endRound()
  const told = ofType(bo.inbox, 'log').filter(line => line.id === ada.id).map(line => line.text)
  assert.deepEqual(told, ['starts a turn.', 'waves at bo.', 'ends a turn.'], 'her turn starts, she waves, and her turn ends')
})

test('a verb the character may not take, or a cost the system has not, selects nothing', () => {
  const { join } = makeWorld()
  const ada = join('ada')
  ada.say({ t: 'select', cost: 'go', verb: 'fly' })
  ada.say({ t: 'select', cost: 'swim', verb: 'dash' })
  assert.deepEqual(ofType(ada.inbox, 'verbs').at(-1)?.selected, {})
  assert.ok(ofType(ada.inbox, 'notice').some(notice => /nothing your character can do/.test(notice.text)))
})

test('a verb taken every round stays selected round after round, and its hurry sets the pace', () => {
  const { join, endRound } = makeWorld()
  const ada = join('ada')
  ada.say({ t: 'select', cost: 'go', verb: 'dash' })
  assert.equal(ofType(ada.inbox, 'pace').at(-1)?.hurriedMs, 500)
  endRound()
  endRound()
  assert.deepEqual(ofType(ada.inbox, 'verbs').at(-1)?.selected, { go: 'dash' })
  ada.say({ t: 'select', cost: 'go', verb: null })
  assert.equal(ofType(ada.inbox, 'pace').at(-1)?.hurriedMs, null)
})

test('a character\'s state in play is kept while the server runs: a player who comes back finds it as they left it', () => {
  const { world, join, endRound } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.say({ t: 'select', cost: 'go', verb: 'wave' })
  ada.say({ t: 'target', id: bo.id })
  endRound()
  world.disconnect(ada.id)
  const fresh = testSystem().movement.newcomer()
  const playing = { character: 'ada-character', name: 'ada', look: LOOK, state: fresh }
  const back = world.connect({ userId: 'ada', admin: false }, { mode: 'player', world: 'test', scene: 'hall' }, playing)
  assert.ok(back)
  assert.deepEqual(fresh.waved, [], 'the rested state the character came back with is not the one it plays as')
})

test('a player starts their own character\'s rest, and never another\'s; in a world that says so only a Game Master grants one', () => {
  const { join, states } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.say({ t: 'rest', id: ada.id, kind: 'long' })
  assert.notEqual(states.get('ada')?.resting, undefined, 'players start their own, by default')
  assert.ok(ofType(ada.inbox, 'log').some(line => line.text === 'lies down to rest.'))
  bo.say({ t: 'rest', id: ada.id, kind: 'long' })
  assert.equal(states.get('bo')?.resting, undefined, 'but not another\'s')
  assert.equal(ofType(ada.inbox, 'log').filter(line => line.text === 'lies down to rest.').length, 1)

  const strict = makeWorld({ [SETTING.rests]: 'gm' })
  const cy = strict.join('cy')
  const boss = strict.join('boss', true)
  cy.say({ t: 'rest', id: cy.id, kind: 'long' })
  assert.equal(strict.states.get('cy')?.resting, undefined)
  assert.equal(ofType(cy.inbox, 'notice').at(-1)?.text, 'In this world, a Game Master grants rests.')
  boss.say({ t: 'rest', id: cy.id, kind: 'long' })
  assert.notEqual(strict.states.get('cy')?.resting, undefined, 'a Game Master always may')
})
