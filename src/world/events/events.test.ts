import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { EventCommand, GameEvent } from '../../types/events.ts'
import type { GameMap } from '../../types/map/map.ts'
import { testMap } from '../../testing/maps.ts'
import { Events, MOST_STEPS, type EventsHost } from './events.ts'
import { ofType, type Inbox } from '../../testing/system.ts'
import { GM, contentOf, eventOf, makeWorld, ROUND_MS, SOUTH } from '../../testing/world.ts'

const SENTRY = 'test/post/sentry'
const RAT = 'test/yard/rat'

/** A post with a sentry three squares east of where characters arrive, holding the events given. */
function post(events: GameEvent[], faces: number[] = []) {
  const map = {
    ...testMap({ id: 'post', legend: { '.': 'floor', '#': 'wall' }, rows: ['#########', '#.......#', '#.......#', '#########'] }),
    creatures: [{ id: 'sentry', name: 'Sentry', kind: 'npc' as const, x: 4, y: 1, facing: SOUTH, speed: 30, events }],
  }
  return makeWorld(contentOf(map), {}, undefined, undefined, faces)
}
const said = (inbox: Inbox): string[] => ofType(inbox, 'log').filter(line => line.id === SENTRY).map(line => line.text)

test('the highest page whose conditions hold is in force: a sentry halts a stranger, and greets one it has met', () => {
  const challenge: GameEvent = {
    id: 'challenge', name: 'Challenge',
    pages: [
      { conditions: [], trigger: { on: 'near', within: 3 }, commands: [{ do: 'say', text: 'Halt!' }, { do: 'set-flag', flag: 'met-sentry', to: true }] },
      { conditions: [{ if: 'flag', flag: 'met-sentry', is: true }], trigger: { on: 'near', within: 3 }, commands: [{ do: 'say', text: 'Welcome back.' }] },
    ],
  }
  const { world, join } = post([challenge])
  const ada = join('ada')
  world.tick()
  assert.deepEqual(said(ada.inbox), ['says, "Halt!"'])
  assert.equal(world.events.flags.flag('test', 'met-sentry'), true)
  world.tick()
  assert.equal(said(ada.inbox).length, 1, 'one still near is not greeted again')
  const bo = join('bo')
  world.tick()
  assert.deepEqual(said(bo.inbox), ['says, "Welcome back."'], 'the flag is the table\'s, so the newcomer is welcomed too')
})

test('words heard set a page off; a variable counts, and a branch takes its first list or its second', () => {
  const counting: EventCommand[] = [
    { do: 'set-variable', variable: 'asked', how: 'add', value: 1 },
    {
      do: 'if', conditions: [{ if: 'variable', variable: 'asked', compare: '>=', value: 2 }],
      then: [{ do: 'say', text: 'Again? The password is Swordfish.' }], else: [{ do: 'say', text: 'What password?' }],
    },
  ]
  const { world, join } = post([eventOf('password', { on: 'hears', words: 'password' }, counting)])
  const ada = join('ada')
  ada.say({ t: 'say', text: 'The PASSWORD, please.' })
  ada.say({ t: 'say', text: 'nothing to see' })
  ada.say({ t: 'say', text: 'password?' })
  assert.deepEqual(said(ada.inbox), ['says, "What password?"', 'says, "Again? The password is Swordfish."'])
  assert.equal(world.events.flags.variable('test', 'asked'), 2)
})

test('a check the one who set it off makes, by the game system\'s rules, in the game log, picks the branch', () => {
  const persuade = (dc: number): EventCommand =>
    ({ do: 'check', skill: 'Persuasion', dc, success: [{ do: 'say', text: 'Very well.' }], failure: [{ do: 'say', text: 'No.' }] })
  const { join } = post([eventOf('easy', { on: 'hears', words: 'please' }, [persuade(10)]), eventOf('hard', { on: 'hears', words: 'now' }, [persuade(20)])])
  const ada = join('ada')
  ada.say({ t: 'say', text: 'please' })
  ada.say({ t: 'say', text: 'now' })
  assert.deepEqual(said(ada.inbox), ['says, "Very well."', 'says, "No."'])
  assert.deepEqual(ofType(ada.inbox, 'log').filter(line => line.id === ada.id).map(line => [line.text, line.rolls?.[0]?.dc]), [
    ['makes a Persuasion check.', 10], ['makes a Persuasion check.', 20],
  ])
})

test('a wait holds a run for rounds of the world\'s clock; a self flag and a page that comes into force run once', () => {
  const sentry: GameEvent = {
    id: 'watch', name: 'Watch',
    pages: [
      {
        conditions: [], trigger: { on: 'autorun' },
        commands: [{ do: 'say', text: 'On watch.' }, { do: 'wait', rounds: 2 }, { do: 'set-self', flag: 'tired', to: true }],
      },
      { conditions: [{ if: 'self', flag: 'tired', is: true }], trigger: { on: 'autorun' }, commands: [{ do: 'emote', text: 'yawns.' }] },
    ],
  }
  const { world, join, wait } = post([sentry])
  const ada = join('ada')
  world.tick()
  world.tick()
  assert.deepEqual(said(ada.inbox), ['says, "On watch."'], 'once as its page comes into force')
  wait(ROUND_MS)
  world.tick()
  assert.equal(said(ada.inbox).length, 1, 'one round is not two')
  wait(ROUND_MS)
  world.tick()
  world.tick()
  assert.deepEqual(said(ada.inbox), ['says, "On watch."', 'yawns.'], 'tired, its second page comes into force')
  assert.deepEqual(world.keep().events?.self, { [SENTRY]: ['tired'] })
})

test('a run does so many commands at once, and goes on as the next round ends', () => {
  const many: EventCommand[] = Array.from({ length: MOST_STEPS + 10 }, () => ({ do: 'set-variable', variable: 'n', how: 'add', value: 1 }))
  const { world, join, wait } = post([eventOf('count', { on: 'hears', words: 'count' }, many)])
  const ada = join('ada')
  ada.say({ t: 'say', text: 'count' })
  assert.equal(world.events.flags.variable('test', 'n'), MOST_STEPS)
  wait(ROUND_MS)
  world.tick()
  assert.equal(world.events.flags.variable('test', 'n'), MOST_STEPS + 10)
})

test('a creature\'s event starts a fight with the one who set it off, turning it hostile; one when it dies gives its last words', () => {
  const ambush = eventOf('ambush', { on: 'hears', words: 'boo' }, [{ do: 'say', text: 'You will pay!' }, { do: 'fight' }])
  const { world, join } = post([ambush, eventOf('last', { on: 'dies' }, [{ do: 'say', text: 'Avenge me…' }])])
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'say', text: 'boo' })
  const encounter = ofType(ada.inbox, 'encounter').at(-1)?.encounter
  assert.deepEqual(new Set(encounter?.order.map(one => [one.id, one.side].join(' '))), new Set([`${ada.id} party`, `${SENTRY} hostile`]))
  gm.say({ t: 'bar', id: SENTRY, bar: 'HP', value: 0 })
  assert.deepEqual(said(ada.inbox).slice(-1), ['says, "Avenge me…"'])
  assert.equal(world.creatureAt(SENTRY), null)
})

test('a table keeps its flags, variables and self flags, and a world made from it takes them up', () => {
  const mark: EventCommand[] = [
    { do: 'set-flag', flag: 'alarm', to: true }, { do: 'set-variable', variable: 'visits', how: 'set', value: 3 },
    { do: 'set-self', flag: 'spoke', to: true },
  ]
  const { world, join } = post([eventOf('mark', { on: 'hears', words: 'hi' }, mark)])
  join('ada').say({ t: 'say', text: 'hi' })
  const kept = world.keep()
  assert.deepEqual(kept.events, { flags: { test: { alarm: true } }, variables: { test: { visits: 3 } }, self: { [SENTRY]: ['spoke'] } }, 'each world\'s own')
  const map = {
    ...testMap({ id: 'post', legend: { '.': 'floor', '#': 'wall' }, rows: ['#########', '#.......#', '#.......#', '#########'] }),
    creatures: [],
  }
  const again = makeWorld(contentOf(map), {}, kept)
  assert.deepEqual([again.world.events.flags.flag('test', 'alarm'), again.world.events.flags.variable('test', 'visits')], [true, 3])
  assert.deepEqual(again.world.keep().events, kept.events)
})

test('a region\'s events are set off as a character enters it and leaves it, a scene\'s as one comes onto it; each tells what it says', () => {
  const map = {
    ...testMap({ id: 'yard', name: 'Yard', legend: { '.': 'floor', '#': 'wall' }, rows: ['#########', '#.......#', '#.......#', '#########'] }),
    creatures: [],
    regions: [{
      id: 'cold', name: 'Cold spot', level: 0, area: { x: 3, y: 1, width: 2, height: 2 },
      events: [
        eventOf('chill', { on: 'enters' }, [{ do: 'emote', text: 'A chill runs through you.' }]),
        eventOf('warm', { on: 'leaves' }, [{ do: 'say', text: 'Warmer.' }]),
      ],
    }],
    events: [eventOf('welcome', { on: 'enters' }, [{ do: 'emote', text: 'Wind rattles the gate.' }])],
  }
  const { world, join, wait } = makeWorld(contentOf(map))
  const ada = join('ada')
  world.tick()
  const told = () => ofType(ada.inbox, 'log').filter(line => /^(region|scene):/.test(line.id)).map(line => `${line.name} ${line.text}`)
  assert.deepEqual(told(), ['Yard: Wind rattles the gate.'])
  for (const x of [2, 3]) {
    ada.step(x, 1, 2)
    wait(1000)
  }
  world.tick()
  assert.deepEqual(told().slice(1), ['Cold spot: A chill runs through you.'])
  for (const x of [4, 5]) {
    ada.step(x, 1, 2)
    wait(1000)
  }
  world.tick()
  assert.deepEqual(told().slice(2), ['Cold spot: "Warmer."'])
})

test('a region\'s each round is set off once for each character in it, by that one, as Foundry\'s token round events are', () => {
  const map = {
    ...testMap({ id: 'yard', name: 'Yard', legend: { '.': 'floor', '#': 'wall' }, rows: ['#########', '#.......#', '#.......#', '#########'] }),
    creatures: [],
    regions: [{
      id: 'embers', name: 'Embers', level: 0, area: { x: 1, y: 1, width: 3, height: 2 },
      events: [eventOf('burn', { on: 'round' }, [
        { do: 'set-variable', variable: 'burned', how: 'add', value: 1 }, { do: 'damage', formula: '1', type: 'Fire' },
      ])],
    }],
    events: [eventOf('wind', { on: 'round' }, [{ do: 'set-variable', variable: 'gusts', how: 'add', value: 1 }])],
  }
  const { world, join, wait } = makeWorld(contentOf(map))
  const ada = join('ada')
  const bea = join('bea')
  world.tick()
  wait(ROUND_MS)
  world.tick()
  const variables = ['burned', 'gusts'].map(name => world.events.flags.variable('test', name))
  assert.deepEqual(variables, [2, 1], 'the region\'s twice, the scene\'s once')
  const burned = (inbox: Inbox, id: string) => ofType(inbox, 'log').filter(line => line.id === id && line.text === 'takes 1 Fire damage.').length
  assert.deepEqual([burned(ada.inbox, ada.id), burned(bea.inbox, bea.id)], [1, 1], 'each set it off for themselves')
})

test('one who directs the scene sets the table\'s flags and variables by hand, and is told them as they change; a player is not', () => {
  const { world, join } = post([eventOf('mark', { on: 'hears', words: 'hi' }, [{ do: 'set-flag', flag: 'greeted', to: true }])])
  const ada = join('ada')
  const gm = join('gm', GM)
  assert.deepEqual(ofType(gm.inbox, 'flags').at(-1), { t: 'flags', flags: {}, variables: {} })
  ada.say({ t: 'say', text: 'hi' })
  assert.deepEqual(ofType(gm.inbox, 'flags').at(-1)?.flags, { greeted: true }, 'told as an event sets one')
  gm.say({ t: 'variable', name: 'gold', value: 12 })
  gm.say({ t: 'flag', name: 'greeted', on: null })
  assert.deepEqual([world.events.flags.flag('test', 'greeted'), world.events.flags.variable('test', 'gold')], [false, 12])
  ada.say({ t: 'flag', name: 'greeted', on: true })
  assert.equal(world.events.flags.flag('test', 'greeted'), false, 'a player sets none')
  assert.equal(ofType(ada.inbox, 'flags').length, 0)
})

test('asking the Game Master waits as their call: a choice\'s steps are done, what they write is told; with none here it does what it does alone', () => {
  const ask = (alone: EventCommand[] | null): EventCommand => ({
    do: 'ask-gm', text: 'Does the sentry let them pass?', alone,
    choices: [{ label: 'Let them pass', then: [{ do: 'say', text: 'Pass.' }] }, { label: 'Turn them away', then: [{ do: 'say', text: 'Begone.' }] }],
  })
  const { world, join } = post([
    eventOf('gate', { on: 'hears', words: 'pass' }, [ask(null), { do: 'emote', text: 'steps aside.' }]),
    eventOf('door', { on: 'hears', words: 'door' }, [ask([{ do: 'say', text: 'Ask the captain.' }])]),
  ])
  const ada = join('ada')
  ada.say({ t: 'say', text: 'door' })
  assert.deepEqual(said(ada.inbox), ['says, "Ask the captain."'], 'with nobody to ask, it does what it does alone')
  ada.say({ t: 'say', text: 'pass' })
  assert.equal(world.events.calls('test').length, 1, 'with nothing to do alone, it waits for one')
  const gm = join('gm', GM)
  const [call] = ofType(gm.inbox, 'calls').at(-1)!.calls
  assert.deepEqual(
    call && [call.holder, call.text, call.choices, call.by],
    ['Sentry', 'Does the sentry let them pass?', ['Let them pass', 'Turn them away'], 'ada\'s character'],
  )
  ada.say({ t: 'call.answer', id: call!.id, answer: 0 })
  assert.equal(world.events.calls('test').length, 1, 'a player answers none')
  gm.say({ t: 'call.answer', id: call!.id, answer: 1, text: 'The sentry lowers his spear.' })
  assert.deepEqual(said(ada.inbox).slice(1), ['The sentry lowers his spear.', 'says, "Begone."', 'steps aside.'])
  assert.ok(ofType(ada.inbox, 'log').some(line => line.name === 'Game Master:' && line.text === 'The sentry lowers his spear.'))
  world.tick()
  assert.deepEqual(ofType(gm.inbox, 'calls').at(-1)?.calls, [], 'the call is gone')
})

test('an event that is the Game Master\'s call waits for their go while one is here, and runs by itself once none is', () => {
  const { world, join } = post([{ ...eventOf('hail', { on: 'hears', words: 'hail' }, [{ do: 'say', text: 'Hail.' }]), call: true }])
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'say', text: 'hail' })
  assert.deepEqual(said(ada.inbox), [])
  const [call] = world.events.calls('test')
  assert.equal(call?.text, 'hail waits for your go.')
  gm.say({ t: 'call.answer', id: call!.id, answer: 'stop' })
  ada.say({ t: 'say', text: 'hail' })
  world.disconnect(gm.id)
  world.tick()
  assert.deepEqual(said(ada.inbox), ['says, "Hail."'], 'stopped once; the next goes on as the Game Master leaves')
  ada.say({ t: 'say', text: 'hail' })
  assert.equal(said(ada.inbox).length, 2, 'with none here it runs by itself')
})

test('one who directs a scene watches the events on their level, runs one now, holds one and resets a holder\'s', () => {
  const sentry = [
    eventOf('greet', { on: 'hears', words: 'hi' }, [{ do: 'say', text: 'Hello.' }, { do: 'set-self', flag: 'greeted', to: true }]),
    eventOf('after', { on: 'hears', words: 'bye' }, [{ do: 'say', text: 'Farewell, friend.' }], [{ if: 'self', flag: 'greeted', is: true }]),
  ]
  const { world, join } = post(sentry)
  const ada = join('ada')
  const gm = join('gm', GM)
  const watched = () => ofType(gm.inbox, 'events').at(-1)!.holders.find(holder => holder.id === SENTRY)!
  assert.deepEqual(watched().events.map(event => [event.id, event.page, event.held]), [['greet', 1, false], ['after', null, false]])
  gm.say({ t: 'event.control', holder: SENTRY, event: 'greet', do: 'run' })
  world.tick()
  assert.deepEqual(said(ada.inbox), ['says, "Hello."'])
  assert.equal(watched().events[1]?.page, 1, 'its self flag set, the second is in force')
  gm.say({ t: 'event.control', holder: SENTRY, event: 'after', do: 'hold' })
  ada.say({ t: 'say', text: 'bye' })
  assert.equal(said(ada.inbox).length, 1, 'a held event is not set off')
  world.tick()
  assert.equal(watched().events[1]?.held, true)
  // Kept with the table, as Foundry keeps a behavior disabled: a world made from it holds the event still.
  const kept = world.keep()
  assert.deepEqual(kept.events?.held, [`${SENTRY} after`])
  assert.deepEqual(new Events({} as EventsHost, kept.events).keep().held, [`${SENTRY} after`])
  gm.say({ t: 'event.control', holder: SENTRY, do: 'reset' })
  world.tick()
  assert.deepEqual(watched().events.map(event => [event.page, event.held]), [[1, false], [null, false]], 'reset: its self flags gone, nothing held')
  assert.equal(world.keep().events?.held, undefined, 'nor kept')
  ada.say({ t: 'event.control', holder: SENTRY, event: 'greet', do: 'run' })
  assert.equal(said(ada.inbox).length, 1, 'a player runs none')
})

test('a step has the one who set it off make a saving throw, take damage of a type, or have a condition given; with nobody, nothing', () => {
  const trap: EventCommand[] = [
    { do: 'save', ability: 'Nerve', dc: 15, success: [{ do: 'say', text: 'Lucky.' }], failure: [{ do: 'damage', formula: '3', type: 'Fire' }] },
    { do: 'condition', status: 'dazed', on: true },
  ]
  const { world, join } = post([eventOf('trap', { on: 'hears', words: 'open' }, trap)])
  const ada = join('ada')
  ada.say({ t: 'say', text: 'open' })
  const told = ofType(ada.inbox, 'log').filter(line => line.id === ada.id).map(line => line.text)
  assert.deepEqual(told, ['makes a Nerve save, and fails.', 'takes 3 Fire damage.', 'is dazed.'])
  assert.equal(world.seats.player(ada.id)?.state && (world.seats.player(ada.id)!.state as { dazed?: boolean }).dazed, true)
})

/** A yard with a frozen pond in its west corner, and a rat on it. */
const yard = (): GameMap => ({
  ...testMap({ id: 'yard', name: 'Yard', legend: { '.': 'floor', '#': 'wall' }, rows: ['#########', '#.......#', '#.......#', '#########'] }),
  creatures: [{ id: 'rat', name: 'Rat', kind: 'animal' as const, x: 2, y: 2, facing: SOUTH, speed: 30, events: [] }],
  regions: [{ id: 'pond', name: 'Frozen pond', level: 0, area: { x: 1, y: 1, width: 2, height: 2 }, events: [], hazard: 'ice' }],
})

test('a region with a hazard has the game system judge everyone in it as it comes in and as each turn starts there, creatures too', () => {
  const { world, join, wait } = makeWorld(contentOf(yard()))
  const ada = join('ada')
  world.tick()
  const told = (id: string) => ofType(ada.inbox, 'log').filter(line => line.id === id).map(line => line.text)
  assert.deepEqual(told(ada.id), ['steps onto the ice.'], 'arriving on the pond, she steps onto the ice')
  assert.deepEqual(told(RAT), ['steps onto the ice.'], 'and so does the rat, already on it')
  wait(ROUND_MS)
  world.tick()
  assert.deepEqual(told(ada.id), ['steps onto the ice.', 'slips on the ice (1).'], 'a round there, the ice is judged again')
  assert.deepEqual(told(RAT), ['steps onto the ice.', 'slips on the ice (1).'])
})

test('a Large creature with any square of its space in a hazard\'s region is in it (owner, 2026-11-28)', () => {
  // An ogre whose space, 2 by 2 from 2, 1, has only its west squares on the pond, its middle off it; a rat beside the pond, off it.
  const map = yard()
  map.creatures = [
    { id: 'ogre', name: 'Ogre', kind: 'monster' as const, x: 2, y: 1, facing: SOUTH, speed: 40, events: [], statBlock: 'large' },
    { id: 'rat', name: 'Rat', kind: 'animal' as const, x: 4, y: 2, facing: SOUTH, speed: 30, events: [] },
  ]
  const { world, join } = makeWorld(contentOf(map))
  const gm = join('gm', GM)
  world.tick()
  const told = (id: string) => ofType(gm.inbox, 'log').filter(line => line.id === id).map(line => line.text)
  assert.deepEqual(told('test/yard/ogre'), ['steps onto the ice.'])
  assert.deepEqual(told(RAT), [], 'the control: off the pond')
})

test('the rounds spent on a hazard go on counting though one steps off it and back, and are kept with the table', () => {
  const { world, join, wait } = makeWorld(contentOf(yard()))
  const ada = join('ada')
  const gm = join('gm', GM)
  const told = () => ofType(ada.inbox, 'log').filter(line => line.id === ada.id).map(line => line.text)
  const place = (x: number): void => {
    gm.say({ t: 'place', id: ada.id, x, y: 1 })
    world.tick()
  }
  world.tick()
  wait(ROUND_MS)
  world.tick()
  place(4)
  place(2)
  assert.deepEqual(told(), ['steps onto the ice.', 'slips on the ice (1).', 'steps onto the ice.'], 'off it and back on a new turn, she moves onto it again')
  place(4)
  place(2)
  assert.equal(told().length, 3, 'but not twice in a turn')
  wait(ROUND_MS)
  world.tick()
  assert.equal(told().at(-1), 'slips on the ice (2).', 'her second round there, not her first again')
  const kept = world.keep()
  assert.deepEqual([kept.exposed?.[ada.id]?.['region:test/yard/pond'], kept.exposed?.[RAT]?.['region:test/yard/pond']], [2, 2])
  const again = makeWorld(contentOf(yard()), {}, kept)
  const bo = again.join('bo')
  again.world.tick()
  assert.equal(ofType(bo.inbox, 'log').some(line => line.id === RAT), false, 'the table open again, the rat already on the ice is not judged coming onto it')
  assert.deepEqual(again.world.keep().exposed?.[RAT], { 'region:test/yard/pond': 2 })
})

test('an effect is played for a moment on the holder or on the one who set it off, for those who see it there', () => {
  const sparks: EventCommand[] = [{ do: 'effect', effect: 'sparks', on: 'it' }, { do: 'effect', effect: 'frost', on: 'them' }]
  const { join } = post([eventOf('spark', { on: 'hears', words: 'spark' }, sparks)])
  const ada = join('ada')
  ada.say({ t: 'say', text: 'spark' })
  assert.deepEqual(ofType(ada.inbox, 'effect'), [{ t: 'effect', effect: 'sparks', x: 4.5, y: 1.5 }, { t: 'effect', effect: 'frost', x: 1.5, y: 1.5 }])
})

test('a sound is played from the holder for everyone on its map to hear', () => {
  const { join } = post([eventOf('creak', { on: 'hears', words: 'knock' }, [{ do: 'sound', sound: 'door-open' }])])
  const ada = join('ada')
  ada.say({ t: 'say', text: 'knock knock' })
  assert.deepEqual(ofType(ada.inbox, 'sound'), [{ t: 'sound', sound: 'door-open', x: 4.5, y: 1.5 }])
})
