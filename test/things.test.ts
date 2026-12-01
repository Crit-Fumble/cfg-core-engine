import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GameEvent } from '../src/models/events.ts'
import type { Thing } from '../src/models/map.ts'
import { testMap } from '../src/testing/maps.ts'
import { ofType } from '../src/testing/system.ts'
import { EAST, GM, ROUND_MS, contentOf, eventOf, makeWorld } from '../src/testing/world.ts'

/**
 * A corridor with a chest beside where characters arrive, and a door across it further on. What comes of using them is
 * their events': the chest's Force a check, its Open the chest opening, the door's Open the door gone.
 */
function corridor(more: GameEvent[] = []) {
  const forced = eventOf('forced', { on: 'used', interaction: 'force' }, [{
    do: 'check', skill: 'Athletics', dc: 15, success: [{ do: 'emote', text: 'The lock gives.' }], failure: [{ do: 'emote', text: 'The lock holds.' }],
  }])
  const opened = eventOf('opened', { on: 'used', interaction: 'open' }, [{ do: 'emote', text: 'It holds a key.' }, { do: 'become', tile: 'open-chest' }])
  const things: Thing[] = [
    {
      id: 'chest', tile: 'chest', x: 2.5, y: 1.5, events: [forced, opened, ...more],
      interactions: [{ id: 'open', name: 'Open', kind: 'utilize' }, { id: 'force', name: 'Force', kind: 'utilize' }],
    },
    {
      id: 'door', tile: 'door', x: 4.5, y: 1.5, events: [eventOf('gone', { on: 'used' }, [{ do: 'remove' }])],
      interactions: [{ id: 'open', name: 'Open', kind: 'interact' }],
    },
  ]
  const map = testMap({ id: 'corridor', legend: { '.': 'floor', '#': 'wall' }, rows: ['#######', '#.....#', '#######'] })
  const shown = { ...map, things, levels: map.levels.map(level => ({ ...level, things })) }
  const made = makeWorld(contentOf(shown))
  const round = (): void => {
    made.wait(ROUND_MS)
    made.world.tick()
  }
  return { ...made, round }
}

const verbIds = (inbox: Parameters<typeof ofType>[0]) => ofType(inbox, 'verbs').at(-1)?.verbs.map(verb => verb.id) ?? []
const told = (inbox: Parameters<typeof ofType>[0]) => ofType(inbox, 'log').filter(line => line.id.startsWith('thing:')).map(line => `${line.name} ${line.text}`)

test('beside a thing, a character is offered what may be done with it; taken at the round\'s end, the log says so and its events say what comes of it', () => {
  const { join, round } = corridor()
  const ada = join('ada')
  const bo = join('bo')
  assert.deepEqual(verbIds(ada.inbox).filter(id => id.startsWith('thing:')), ['thing:chest:open', 'thing:chest:force'], 'the door is too far')
  assert.equal(ofType(ada.inbox, 'verbs').at(-1)?.verbs.find(verb => verb.id === 'thing:chest:force')?.label, 'Force (Chest)')
  ada.say({ t: 'select', cost: 'go', verb: 'thing:chest:force' })
  round()
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === ada.id && line.text === 'tries to force the chest.'))
  assert.deepEqual(told(bo.inbox), ['Chest: The lock holds.'], 'the event\'s check, failed: the test system rolls 10 against 15')
  ada.say({ t: 'select', cost: 'go', verb: 'thing:chest:open' })
  round()
  assert.deepEqual(told(bo.inbox).at(-1), 'Chest: It holds a key.', 'only the event for Open')
  assert.deepEqual(ofType(bo.inbox, 'thing').at(-1), { t: 'thing', id: 'chest', tile: 'open-chest' }, 'it becomes a tile: everyone sees it open')
  const cy = join('cy')
  assert.deepEqual(ofType(cy.inbox, 'zone').at(-1)?.things, [{ id: 'chest', tile: 'open-chest' }], 'and one who comes later')
})

test('a door blocks the way until it is opened; removed by its event, the way is open', () => {
  const { join, round, wait } = corridor()
  const ada = join('ada')
  ada.step(2, 1, EAST)
  wait(1000)
  ada.step(3, 1, EAST)
  assert.ok(verbIds(ada.inbox).includes('thing:door:open'), 'beside it now, she may open it')
  wait(1000)
  ada.step(4, 1, EAST)
  assert.deepEqual(ofType(ada.inbox, 'position').at(-1), { t: 'position', x: 3, y: 1, facing: EAST }, 'the door stops her')
  ada.say({ t: 'select', cost: 'go', verb: 'thing:door:open' })
  round()
  assert.deepEqual(ofType(ada.inbox, 'thing').at(-1), { t: 'thing', id: 'door', tile: null })
  ada.step(4, 1, EAST)
  wait(1000)
  ada.step(5, 1, EAST)
  assert.notDeepEqual(ofType(ada.inbox, 'position').at(-1), { t: 'position', x: 4, y: 1, facing: EAST }, 'she walks on')
})

test('an event for any use is set off by each, and sets flags; a use no event answers waits for a Game Master', () => {
  const creak = eventOf('creak', { on: 'used' }, [{ do: 'emote', text: 'The lid creaks.' }, { do: 'set-flag', flag: 'chest-touched', to: true }])
  const { world, join, round } = corridor([creak])
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'select', cost: 'go', verb: 'thing:chest:force' })
  round()
  assert.ok(told(ada.inbox).includes('Chest: The lid creaks.'), 'set off by Force too')
  assert.equal(world.events.flag('test', 'chest-touched'), true)
  assert.equal(ofType(gm.inbox, 'improvised').length, 0, 'answered by events, the Game Master is not asked')
})

test('a thing with nothing to say what comes of a use leaves it to the Game Master', () => {
  const lone: Thing = { id: 'lever', tile: 'chest', x: 2.5, y: 1.5, interactions: [{ id: 'pull', name: 'Pull', kind: 'utilize' }] }
  const map = testMap({ id: 'corridor', legend: { '.': 'floor', '#': 'wall' }, rows: ['#######', '#.....#', '#######'] })
  const { join, wait, world } = makeWorld(contentOf({ ...map, things: [lone], levels: map.levels.map(level => ({ ...level, things: [lone] })) }))
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'select', cost: 'go', verb: 'thing:lever:pull' })
  wait(ROUND_MS)
  world.tick()
  assert.equal(ofType(gm.inbox, 'improvised').at(-1)?.text, 'ada\'s character tries to pull the chest: what comes of it is yours to say.')
})
