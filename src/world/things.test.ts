import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GameEvent } from '../types/events.ts'
import type { Thing } from '../types/map/map.ts'
import { testMap } from '../testing/maps.ts'
import { ofType } from '../testing/system.ts'
import { EAST, GM, ROUND_MS, contentOf, eventOf, makeWorld } from '../testing/world.ts'
import { freeOrUtilized } from './things.ts'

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
  assert.equal(world.events.flags.flag('test', 'chest-touched'), true)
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

/** A corridor one square wide with a gate across it beside where characters arrive, as its tile comes unless told otherwise. */
function gateway(own: Partial<Thing> = {}, kept?: Parameters<typeof makeWorld>[2]) {
  const things: Thing[] = [{ id: 'gate', tile: 'gate', x: 2.5, y: 1.5, ...own }]
  const map = testMap({ id: 'corridor', legend: { '.': 'floor', '#': 'wall' }, rows: ['#######', '#.....#', '#######'] })
  const made = makeWorld(contentOf({ ...map, things, levels: map.levels.map(level => ({ ...level, things })) }), {}, kept)
  const round = (): void => {
    made.wait(ROUND_MS)
    made.world.tick()
  }
  return { ...made, round }
}
const gateVerbs = (inbox: Parameters<typeof ofType>[0]) => verbIds(inbox).filter(id => id.startsWith('thing:'))

test('a gate comes ready: closed it offers Open alone, opened it lets one through and offers Close alone, and its table keeps it open', () => {
  const { world, join, round, wait } = gateway()
  const ada = join('ada')
  const gm = join('gm', GM)
  assert.deepEqual(gateVerbs(ada.inbox), ['thing:gate:open'])
  ada.step(2, 1, EAST)
  assert.deepEqual(ofType(ada.inbox, 'position').at(-1), { t: 'position', x: 1, y: 1, facing: EAST }, 'closed, it stops her')
  ada.say({ t: 'select', cost: 'go', verb: 'thing:gate:open' })
  round()
  assert.deepEqual(ofType(ada.inbox, 'thing').at(-1), { t: 'thing', id: 'gate', tile: 'gate-open' })
  assert.deepEqual(gateVerbs(ada.inbox), ['thing:gate:close'])
  assert.equal(ofType(gm.inbox, 'improvised').length, 0, 'the Game Master is not asked')
  assert.deepEqual(ofType(gm.inbox, 'events').at(-1)?.holders, [], 'nor shown the events every gate comes with')
  const set = gateway({ events: [eventOf('groan', { on: 'used' }, [])] }).join('gm', GM)
  assert.deepEqual(ofType(set.inbox, 'events').at(-1)?.holders.map(each => each.name), ['Gate'], 'only those set on one')
  ada.step(2, 1, EAST)
  wait(1000)
  ada.step(3, 1, EAST)
  wait(1000)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: EAST }, 'she walks through')
  const kept = world.keep()
  const bo = gateway({}, kept).join('bo')
  assert.deepEqual(gateVerbs(bo.inbox), ['thing:gate:close'], 'as it was left')
  ada.say({ t: 'select', cost: 'go', verb: 'thing:gate:close' })
  round()
  assert.deepEqual(ofType(ada.inbox, 'thing').at(-1), { t: 'thing', id: 'gate', tile: 'gate' })
})

test('a gate is not closed on one standing in it, and is once they are clear', () => {
  const { world, join, round, wait } = gateway({ tile: 'gate-open' })
  const ada = join('ada')
  const bo = join('bo')
  bo.step(2, 1, EAST)
  wait(1000)
  ada.say({ t: 'select', cost: 'go', verb: 'thing:gate:close' })
  round()
  assert.deepEqual(told(ada.inbox), ['Gate: Something is in the way.'])
  assert.equal(ofType(ada.inbox, 'thing').length, 0, 'it stays open')
  bo.step(3, 1, EAST)
  wait(1000)
  assert.deepEqual(world.at(bo.id), { x: 3, y: 1, facing: EAST })
  ada.say({ t: 'select', cost: 'go', verb: 'thing:gate:close' })
  round()
  assert.deepEqual(ofType(ada.inbox, 'thing').at(-1), { t: 'thing', id: 'gate', tile: 'gate' })
})

test('of two who open a gate at once, the second finds it open and does nothing', () => {
  const { join, round } = gateway()
  const [ada, bo] = [join('ada'), join('bo')]
  for (const each of [ada, bo]) each.say({ t: 'select', cost: 'go', verb: 'thing:gate:open' })
  round()
  assert.equal(ofType(ada.inbox, 'log').filter(line => line.text === 'tries to open the gate.').length, 1)
  assert.equal(ofType(ada.inbox, 'thing').length, 1)
})

test('a gate its events have locked offers no Open until they unlock it, and a Game Master\'s own actions replace the ones it comes with', () => {
  const pick = eventOf('picked', { on: 'used', interaction: 'pick' }, [{ do: 'set-self', flag: 'locked', to: false }])
  const interactions: Thing['interactions'] = [
    { id: 'open', name: 'Open', kind: 'interact', when: 'closed' }, { id: 'pick', name: 'Pick', kind: 'utilize' },
    { id: 'lock', name: 'Lock', kind: 'utilize' },
  ]
  const lock = eventOf('lock', { on: 'used', interaction: 'lock' }, [{ do: 'set-self', flag: 'locked', to: true }])
  const { join, round } = gateway({ interactions, events: [pick, lock] })
  const ada = join('ada')
  assert.deepEqual(gateVerbs(ada.inbox), ['thing:gate:open', 'thing:gate:pick', 'thing:gate:lock'])
  ada.say({ t: 'select', cost: 'go', verb: 'thing:gate:lock' })
  round()
  assert.deepEqual(gateVerbs(ada.inbox), ['thing:gate:pick', 'thing:gate:lock'], 'locked')
  ada.say({ t: 'select', cost: 'go', verb: 'thing:gate:pick' })
  round()
  assert.ok(gateVerbs(ada.inbox).includes('thing:gate:open'), 'picked, it opens again')
  assert.deepEqual(gateVerbs(gateway({ interactions: [] }).join('bo').inbox), [], 'with every action taken away, none')
})

test('what is done with the free object interaction is offered with the Utilize action too, where a system tells them apart', () => {
  const apart = freeOrUtilized({ interactionCost: kind => kind }, 'thing:gate:open', 'thing-utilize:gate:open', 'Open', 'Gate')
  assert.deepEqual(apart.map(({ id, label, short, cost }) => [id, label, short, cost]), [
    ['thing:gate:open', 'Open (Gate)', 'Open', 'interact'],
    ['thing-utilize:gate:open', 'Open with the Utilize action (Gate)', 'Open (Utilize)', 'utilize'],
  ])
  assert.equal(freeOrUtilized({ interactionCost: () => 'go' }, 'a', 'b', 'Open', 'Gate').length, 1, 'once where they cost the same')
})
