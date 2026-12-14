import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SAY_MAX } from '../../config/protocol.ts'
import { ofType, testSystem } from '../../testing/system.ts'
import { ROOM, contentOf, GM, LOOK, WALK_MS, DASH_MS, ROUND_MS, NORTH, EAST, SOUTH, WEST, VERBS, makeWorld } from '../../testing/world.ts'

test('a player arrives on the start map at its spawn facing north, is told how they move, and sees who is already there', () => {
  const { world, join } = makeWorld()
  const ada = join('ada')
  assert.deepEqual(ada.inbox, [
    { t: 'zone', world: 'test', scene: 'room', level: 0, rev: 1, exits: [], actors: [{ id: ada.id, x: 1, y: 1, facing: NORTH, look: LOOK }] },
    {
      t: 'pace', walkMs: WALK_MS, hurriedMs: null, lines: ['Walks a square in 1 s.', 'Climbing here.'], action: 'walk', prefer: null,
      ways: { walk: { walkMs: WALK_MS, hurriedMs: null }, climb: { walkMs: 2 * WALK_MS, hurriedMs: null }, swim: { walkMs: 2 * WALK_MS, hurriedMs: null } },
      jump: { long: 15, high: 5 },
    },
    { t: 'verbs', verbs: VERBS, selected: {}, targets: [], effects: [], status: 'up' },
    { t: 'bars', id: ada.id, bars: [{ label: 'Hit Points', short: 'HP', kind: 'pool', value: 10, max: 10 }] },
    { t: 'gear', id: ada.id, gear: { items: [{ name: 'Stick', count: 1, about: 'A stick.', at: [], places: [{ id: 'hand', label: 'Hand' }] }], busy: null } },
    { t: 'encounter', encounter: null },
    { t: 'reactions', mode: 'ask' },
    { t: 'choices', choices: [{ id: 'lucky', label: 'Lucky: roll again', mode: 'ask' }] },
    { t: 'followers', followers: [] },
    { t: 'templates', templates: [] },
    {
      t: 'travel',
      travel: {
        group: ofType(ada.inbox, 'travel')[0]?.travel?.group ?? '', name: 'ada\'s character', paces: [...testSystem().travel!.paces], pace: 'normal',
        moving: 'normal', forcedBy: null, members: ['ada\'s character'], mounts: [], party: false, canSet: true, riding: false, road: false,
        hard: { on: false, may: false, why: 'Every member must ride a mount.' },
      },
    },
  ])

  const bo = join('bo')
  assert.deepEqual(ofType(bo.inbox, 'zone')[0]?.actors,
    [{ id: ada.id, x: 1, y: 1, facing: NORTH, look: LOOK }, { id: bo.id, x: 1, y: 1, facing: NORTH, look: LOOK }])
  assert.deepEqual(ofType(ada.inbox, 'actor.add'), [{ t: 'actor.add', actor: { id: bo.id, x: 1, y: 1, facing: NORTH, look: LOOK } }],
    'the one already there is told')
  assert.notEqual(ada.id, bo.id)
  assert.deepEqual(world.at(bo.id), { x: 1, y: 1, facing: NORTH })
})

test('a step to an open square beside the character is taken, and everyone else on the map is told', () => {
  const { world, join } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.step(2, 1, EAST)

  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: EAST })
  assert.deepEqual(ofType(bo.inbox, 'actor.move'), [{ t: 'actor.move', id: ada.id, x: 2, y: 1, facing: EAST, ms: WALK_MS }], 'with how long the step takes')
  assert.deepEqual(ofType(ada.inbox, 'position'), [], 'a step that is accepted is not answered')
  assert.deepEqual(ofType(ada.inbox, 'actor.move'), [], 'the one who stepped is not told of their own step')
})

test('a step into a wall, across a wall\'s corner or further than one square is refused, and the character stays where it was', () => {
  const { world, join, wait } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')

  ada.step(3, 1, NORTH)
  assert.deepEqual(ofType(ada.inbox, 'position'), [{ t: 'position', x: 1, y: 1, facing: NORTH }], 'two squares away')

  ada.step(1, 2, NORTH)
  assert.deepEqual(world.at(ada.id), { x: 1, y: 2, facing: NORTH }, 'the control: a step south is fine')
  wait(WALK_MS)
  ada.step(2, 2, NORTH)
  ada.step(2, 1, NORTH)
  assert.deepEqual(ofType(ada.inbox, 'position').slice(1), [
    { t: 'position', x: 1, y: 2, facing: NORTH },
    { t: 'position', x: 1, y: 2, facing: NORTH },
  ], 'into the wall, then across its corner')
  assert.deepEqual(ofType(bo.inbox, 'actor.move'), [{ t: 'actor.move', id: ada.id, x: 1, y: 2, facing: NORTH, ms: WALK_MS }], 'only the step that was taken')
})

test('a character whose step is refused still turns the way it tried to go, and everyone sees it turn', () => {
  const { world, join } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.step(1, 0, NORTH)
  assert.deepEqual(ofType(bo.inbox, 'actor.move'), [], 'the control: walking into the wall it already faces changes nothing')

  ada.step(0, 1, WEST)
  assert.deepEqual(world.at(ada.id), { x: 1, y: 1, facing: WEST }, 'it stayed, and turned west')
  assert.deepEqual(ofType(ada.inbox, 'position').at(-1), { t: 'position', x: 1, y: 1, facing: WEST })
  assert.deepEqual(ofType(bo.inbox, 'actor.move'), [{ t: 'actor.move', id: ada.id, x: 1, y: 1, facing: WEST, ms: 0 }])
})

test('a character can turn on the spot, and can step without turning', () => {
  const { world, join } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')

  ada.step(1, 1, SOUTH)
  assert.deepEqual(world.at(ada.id), { x: 1, y: 1, facing: SOUTH })
  assert.deepEqual(ofType(ada.inbox, 'position'), [], 'a turn on the spot is not a refused step')

  ada.step(2, 1, SOUTH)
  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: SOUTH }, 'a step east while still facing south')
  assert.deepEqual(ofType(bo.inbox, 'actor.move'), [
    { t: 'actor.move', id: ada.id, x: 1, y: 1, facing: SOUTH, ms: 0 },
    { t: 'actor.move', id: ada.id, x: 2, y: 1, facing: SOUTH, ms: WALK_MS },
  ])

  ada.step(2, 1, SOUTH)
  assert.equal(ofType(bo.inbox, 'actor.move').length, 2, 'turning to the way it already faces tells nobody anything')
})

test('a step takes as long as the game system says a square takes the character: the next is refused until it has ended', () => {
  const { world, join, wait } = makeWorld()
  const ada = join('ada')
  ada.step(2, 1, EAST)
  wait(WALK_MS / 2)
  ada.step(3, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: EAST }, 'half way through the first step, the second is refused')
  assert.equal(ofType(ada.inbox, 'position').length, 1)

  wait(WALK_MS / 2)
  ada.step(3, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: EAST }, 'once the first has ended, it is taken')

  ada.step(3, 1, WEST)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: WEST }, 'a turn does not wait for a step to end')
})

test('steps that each arrive a little early do not add up to a faster walk', () => {
  const { world, join, wait } = makeWorld()
  const ada = join('ada')
  const pacing = [{ x: 2, y: 1 }, { x: 1, y: 1 }]
  const EARLY_MS = 100
  let taken = 0
  for (let asked = 0; asked < 20; asked++) {
    const before = world.at(ada.id)
    ada.step(pacing[taken % 2]!.x, pacing[taken % 2]!.y, NORTH)
    if (world.at(ada.id)?.x !== before?.x) taken += 1
    wait(WALK_MS - EARLY_MS)
  }
  const elapsed = 20 * (WALK_MS - EARLY_MS)
  assert.ok(taken >= 10, `the control: ${taken} of 20 steps were taken`)
  assert.ok(taken <= elapsed / WALK_MS + 1, `${taken} steps in ${elapsed} ms is no faster than a square a second`)
})

test('a step into difficult terrain takes twice as long', () => {
  const { world, join, wait } = makeWorld()
  const ada = join('ada')
  ada.step(1, 2, SOUTH)
  wait(WALK_MS)
  ada.step(1, 3, SOUTH)
  assert.deepEqual(world.at(ada.id), { x: 1, y: 3, facing: SOUTH }, 'onto the rubble')

  wait(WALK_MS)
  ada.step(1, 2, NORTH)
  assert.deepEqual(world.at(ada.id), { x: 1, y: 3, facing: NORTH }, 'a walking step\'s time later, the step onto the rubble has not ended')
  wait(WALK_MS)
  ada.step(1, 2, NORTH)
  assert.deepEqual(world.at(ada.id), { x: 1, y: 2, facing: NORTH }, 'at twice that, it has')
})

test('with dashing on, a step takes the time the system gives a dash, for as long as it stays on', () => {
  const { world, join, wait } = makeWorld()
  const ada = join('ada')
  ada.dash(true)
  ada.step(2, 1, EAST)
  wait(DASH_MS)
  ada.step(3, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: EAST }, 'a second dashed step, a dash\'s time after the first')
  assert.deepEqual(ofType(ada.inbox, 'pace').at(-1), {
    t: 'pace', walkMs: WALK_MS, hurriedMs: DASH_MS, lines: ['Walks a square in 1 s.', 'Climbing here.'], action: 'walk', prefer: null,
    ways: {
      walk: { walkMs: WALK_MS, hurriedMs: DASH_MS }, climb: { walkMs: 2 * WALK_MS, hurriedMs: WALK_MS }, swim: { walkMs: 2 * WALK_MS, hurriedMs: WALK_MS },
    },
    jump: { long: 15, high: 5 },
  })
  // Back and forth along the room's top row for many rounds' worth of steps.
  for (let lap = 0; lap < 20; lap++) {
    for (const [x, facing] of [[2, WEST], [1, WEST], [2, EAST], [3, EAST]] as const) {
      wait(DASH_MS)
      ada.step(x, 1, facing)
    }
  }
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: EAST }, 'dashing never runs out')
  assert.deepEqual(ofType(ada.inbox, 'log'), [], 'and costs nothing')

  wait(DASH_MS)
  ada.dash(false)
  ada.step(2, 1, WEST)
  wait(DASH_MS)
  ada.step(1, 1, WEST)
  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: WEST }, 'with dashing off, a step takes a walk\'s time again')
})

test('turning dashing on part way through a step speeds up what is left of it at once, and everyone sees it', () => {
  const { world, join, wait } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.step(2, 1, EAST)
  wait(WALK_MS * 0.4)
  ada.dash(true)
  assert.deepEqual(ofType(bo.inbox, 'actor.move').at(-1), { t: 'actor.move', id: ada.id, x: 2, y: 1, facing: EAST, ms: (WALK_MS * 0.6) / 2 },
    'the 600 ms left at a walk is 300 ms at a dash')

  wait((WALK_MS * 0.6) / 2)
  ada.step(3, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: EAST }, 'the next step is taken when the quickened one ends')
})

test('turning dashing off part way through a dashed step slows what is left of it at once', () => {
  const { world, join, wait } = makeWorld()
  const ada = join('ada')
  ada.dash(true)
  ada.step(2, 1, EAST)
  wait(DASH_MS / 2)
  ada.dash(false)
  wait(DASH_MS / 2)
  ada.step(3, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: EAST }, 'when the dash would have ended, the slowed step has not')
  wait(WALK_MS / 2 - DASH_MS / 2)
  ada.step(3, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: EAST }, 'the 250 ms left at a dash took 500 ms at a walk')
})

test('turning dashing on part way through a step into a crowd changes nothing', () => {
  const { join, wait } = makeWorld()
  for (const key of ['a', 'b', 'c', 'd']) join(key).step(2, 1, EAST)
  const eve = join('eve')
  const bo = join('bo')
  eve.step(2, 1, EAST)
  wait(WALK_MS / 2)
  bo.inbox.length = 0
  eve.dash(true)
  assert.deepEqual(ofType(bo.inbox, 'actor.move'), [], 'the step keeps its walking time')
})

test('a square four characters stand in is crowded: one more enters it as difficult terrain, and not at a dash', () => {
  const { world, join, wait } = makeWorld()
  const crowd = ['a', 'b', 'c', 'd'].map(key => join(key))
  for (const member of crowd) member.step(2, 1, EAST)
  const eve = join('eve')
  assert.deepEqual(world.at(eve.id), { x: 1, y: 1, facing: NORTH }, 'the spawn has room again')

  eve.dash(true)
  eve.step(2, 1, EAST)
  assert.deepEqual(world.at(eve.id), { x: 2, y: 1, facing: EAST }, 'the crowded square can still be entered')
  wait(WALK_MS + DASH_MS)
  eve.step(3, 1, EAST)
  assert.deepEqual(world.at(eve.id), { x: 2, y: 1, facing: EAST }, 'it takes longer than a walked step')
  wait(DASH_MS)
  eve.step(3, 1, EAST)
  assert.deepEqual(world.at(eve.id), { x: 3, y: 1, facing: EAST }, 'twice a walked step, as difficult terrain does')
})

test('how many share a square is the world\'s setting: two to a square, a third enters as difficult terrain; a big one has a square to itself', () => {
  const { world, join, wait } = makeWorld(contentOf(ROOM), { 'test.share': '2' })
  const pair = ['a', 'b'].map(key => join(key))
  assert.deepEqual(world.at(pair[1]!.id), world.at(pair[0]!.id), 'two share the spawn')
  for (const member of pair) {
    member.step(2, 1, EAST)
    wait(WALK_MS)
  }
  const eve = join('eve')
  eve.step(2, 1, EAST)
  wait(WALK_MS)
  eve.step(3, 1, EAST)
  assert.deepEqual(world.at(eve.id), { x: 2, y: 1, facing: EAST }, 'the full square is difficult terrain for a third')
  wait(WALK_MS)
  eve.step(3, 1, EAST)
  assert.deepEqual(world.at(eve.id), { x: 3, y: 1, facing: EAST })

  const big = makeWorld(contentOf(ROOM)).join('ogre', { state: { big: true } })
  assert.equal(ofType(big.inbox, 'zone').at(-1)?.actors.find(actor => actor.id === big.id)?.places, 4, 'the browser is told how many places it takes')
})

test('a character arriving at a crowded spawn is put on the nearest square with room', () => {
  const { world, join } = makeWorld()
  for (const key of ['a', 'b', 'c', 'd']) join(key)
  const fifth = join('e')
  const at = world.at(fifth.id)
  assert.ok(at, 'the fifth arrival is on the map')
  assert.notDeepEqual({ x: at.x, y: at.y }, ROOM.spawn, 'not on the crowded spawn')
  assert.ok(Math.max(Math.abs(at.x - ROOM.spawn.x), Math.abs(at.y - ROOM.spawn.y)) === 1, 'on a square beside it')
})

test('the world ends each round on its clock, for everyone, and puts what the system says of it in the game log', () => {
  const { world, clock, join, wait } = makeWorld()
  const ada = join('ada', { state: { counts: true } })
  const bo = join('bo')
  const ended = (inbox: typeof ada.inbox) => ofType(inbox, 'log').filter(line => line.text === 'starts a turn.')
  assert.equal(world.round(), 0)

  wait(ROUND_MS - 1)
  world.tick()
  assert.deepEqual(ended(ada.inbox), [], 'the round has not ended yet')

  wait(1)
  world.tick()
  assert.equal(world.round(), 1)
  assert.deepEqual(ended(ada.inbox), [{ t: 'log', id: ada.id, text: 'starts a turn.' }])
  assert.deepEqual(ended(bo.inbox), [{ t: 'log', id: ada.id, text: 'starts a turn.' }], 'everyone on the map reads it in the game log')

  clock.ms += 3 * ROUND_MS
  world.tick()
  world.tick()
  assert.equal(world.round(), 4)
  assert.equal(ended(ada.inbox).length, 4, 'each round the clock passed ends once')
})

test('what a character says reaches everyone on its map, itself included, tidied and no longer than the limit', () => {
  const { join } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.say({ t: 'say', text: '  Hello\tthere,\u202e  Bo!  ' })
  const heard = { t: 'said', id: ada.id, text: 'Hello there, Bo!' }
  assert.deepEqual(ofType(bo.inbox, 'said'), [heard])
  assert.deepEqual(ofType(ada.inbox, 'said'), [heard], 'the speaker hears it too, in the order everyone does')

  ada.say({ t: 'say', text: ' \n\t ' })
  assert.equal(ofType(bo.inbox, 'said').length, 1, 'nothing but spaces is not said')
  ada.say({ t: 'say', text: 'x'.repeat(SAY_MAX + 50) })
  assert.equal(ofType(bo.inbox, 'said').at(-1)?.text.length, SAY_MAX)
})

test('what is said may be HTML, sent on as written for each view to draw safely; a message that shows nothing is not said', () => {
  const { join } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.say({ t: 'say', text: '<strong>Hail</strong>, friends' })
  assert.equal(ofType(bo.inbox, 'said').at(-1)?.text, '<strong>Hail</strong>, friends')
  ada.say({ t: 'say', text: '<b></b><script>alert(1)</script><i> </i>' })
  assert.equal(ofType(bo.inbox, 'said').length, 1, 'tags with nothing to show are not said')
})

test('a player who talks too fast is told to wait, and is heard again once the moment has passed', () => {
  const { join, wait } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  let said = 0
  while (ofType(ada.inbox, 'notice').length === 0 && said < 50) {
    ada.say({ t: 'say', text: `line ${said}` })
    said += 1
  }
  const heardBeforeLimit = ofType(bo.inbox, 'said').length
  assert.ok(heardBeforeLimit >= 2 && heardBeforeLimit === said - 1, `${heardBeforeLimit} lines were heard, and the next was refused`)
  assert.deepEqual(ofType(ada.inbox, 'notice'), [{ t: 'notice', text: 'You are talking too fast. Wait a moment.' }])

  wait(10_000)
  ada.say({ t: 'say', text: 'after a pause' })
  assert.equal(ofType(bo.inbox, 'said').at(-1)?.text, 'after a pause')
})

test('so many improvised actions wait at most for each player; past that, a player is told to wait for one to be resolved', () => {
  const { join, wait } = makeWorld()
  const ada = join('ada')
  for (let n = 1; n <= 6; n++) {
    ada.say({ t: 'act', text: `I try trick ${n}.` })
    wait(3000)
  }
  assert.equal(ofType(ada.inbox, 'improvised').length, 5)
  assert.match(ofType(ada.inbox, 'notice').at(-1)?.text ?? '', /5 of your actions wait/)
})

test('an improvised action waits, seen by everyone on the map and every Game Master, until one resolves it', () => {
  const { join } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.say({ t: 'act', text: '  I try to pry\tthe barrel open.  ' })
  const [tried] = ofType(ada.inbox, 'improvised')
  assert.ok(tried, 'the player sees what they tried')
  assert.deepEqual(tried, { t: 'improvised', id: tried.id, by: ada.id, text: 'I try to pry the barrel open.' })
  assert.deepEqual(ofType(bo.inbox, 'improvised'), [tried], 'so does everyone else on the map')
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'No Game Master or Assistant GM is here to resolve it yet. It waits for one.' })

  const gm = join('gm', GM)
  assert.deepEqual(ofType(gm.inbox, 'improvised'), [tried], 'a Game Master arriving is shown what waits')
  bo.say({ t: 'resolve', id: tried.id, text: 'It opens.' })
  assert.deepEqual(ofType(bo.inbox, 'notice').at(-1), { t: 'notice', text: 'Only a Game Master or an Assistant GM resolves an improvised action.' })
  gm.say({ t: 'resolve', id: tried.id, text: 'The lid comes off with a crack.' })
  const resolved = { t: 'resolved', id: tried.id, by: gm.id, text: 'The lid comes off with a crack.' }
  for (const each of [ada, bo, gm]) assert.deepEqual(ofType(each.inbox, 'resolved'), [resolved])
  gm.say({ t: 'resolve', id: tried.id, text: 'Again.' })
  assert.deepEqual(ofType(gm.inbox, 'notice').at(-1), { t: 'notice', text: 'That action has been resolved already.' })
})

test('a Game Master calls for a check on an improvised action: the character rolls it, the Game Master sees it first, ' +
  'and everyone with how it turns out', () => {
  const { join } = makeWorld()
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'act', text: 'I listen at the door.' })
  const [tried] = ofType(ada.inbox, 'improvised')
  assert.ok(tried)
  ada.say({ t: 'improvised.check', id: tried.id, check: 'Wits', dc: 12 })
  assert.equal(ofType(gm.inbox, 'improvised').some(each => each.rolls), false, 'a player calls for none')
  gm.say({ t: 'improvised.check', id: tried.id, check: 'Wits', dc: 12 })
  const roll = { label: 'Wits', formula: '1d20', faces: [10], total: 10, dc: 12, success: false }
  assert.deepEqual(ofType(gm.inbox, 'improvised').at(-1), { ...tried, rolls: [roll] }, 'the Game Master sees the roll')
  assert.equal(ofType(ada.inbox, 'improvised').length, 1, 'her player does not, yet')
  gm.say({ t: 'resolve', id: tried.id, text: 'Silence; then a cough.' })
  assert.deepEqual(ofType(ada.inbox, 'resolved').at(-1), { t: 'resolved', id: tried.id, by: gm.id, text: 'Silence; then a cough.', rolls: [roll] })
})

test('a Game Master has no character to act with, and an improvised action waits though its player leaves, until its character is gone', () => {
  const { world, join } = makeWorld()
  const gm = join('gm', GM)
  gm.say({ t: 'act', text: 'I wave.' })
  assert.equal(ofType(gm.inbox, 'improvised').length, 0)

  const ada = join('ada')
  const bo = join('bo')
  ada.say({ t: 'act', text: 'I climb the wall.' })
  const [tried] = ofType(bo.inbox, 'improvised')
  assert.ok(tried)
  world.disconnect(ada.id)
  assert.deepEqual(ofType(bo.inbox, 'resolved'), [], 'it waits with its player away')
  gm.say({ t: 'resolve', id: tried.id, text: 'Halfway up, they hang on.' })
  assert.deepEqual(ofType(bo.inbox, 'resolved'), [{ t: 'resolved', id: tried.id, by: gm.id, text: 'Halfway up, they hang on.' }])

  bo.say({ t: 'act', text: 'I sing.' })
  const sung = ofType(gm.inbox, 'improvised').at(-1)!
  world.remove(bo.id)
  assert.deepEqual(ofType(gm.inbox, 'resolved').at(-1), { t: 'resolved', id: sung.id, by: null, text: null }, 'a character deleted takes what it tried with it')
})

test('a player who leaves leaves their character on the map, away, as a Foundry token, and takes it up again where it stands', () => {
  const { world, join } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  ada.step(2, 1, EAST)
  world.disconnect(ada.id)

  assert.deepEqual(ofType(bo.inbox, 'actor.remove'), [], 'nobody sees it go')
  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: EAST })
  assert.deepEqual(ofType(bo.inbox, 'people').at(-1)?.people.find(person => person.id === ada.id), {
    id: ada.id, userId: 'ada', role: 'player', admin: false, name: 'ada\'s character', away: true,
  })
  assert.equal(world.empty(), false, 'bo is still here')
  world.disconnect(bo.id)
  assert.equal(world.empty(), true, 'with everyone away, nobody is at the table')

  const back = join('ada')
  assert.equal(back.id, ada.id, 'the same character, the same id')
  assert.deepEqual(world.at(back.id), { x: 2, y: 1, facing: EAST })
  assert.equal(ofType(back.inbox, 'zone').at(-1)?.actors.filter(actor => actor.id === bo.id).length, 1, 'and bo\'s character is there, its player away')
})

test('connecting again while still here is the same player in the same place, announced once', () => {
  const { world, join } = makeWorld()
  const bo = join('bo')
  const ada = join('ada')
  ada.step(2, 1, EAST)

  const again = join('ada')
  assert.equal(again.id, ada.id)
  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: EAST })
  assert.equal(ofType(bo.inbox, 'actor.add').length, 1)
  assert.deepEqual(ofType(again.inbox, 'zone').at(-1)?.actors.find(actor => actor.id === ada.id), { id: ada.id, x: 2, y: 1, facing: EAST, look: LOOK })
})

test('a member comes in only a way open to them: on a scene there is, as a Player only on a Starting Scene, as a Game Master only as an admin', () => {
  const cellar = { ...ROOM, id: 'cellar', name: 'Cellar', start: null }
  const { world } = makeWorld(contentOf(ROOM, cellar))
  const ada = { userId: 'ada', admin: false }
  assert.equal(world.connect(ada, { mode: 'player', world: 'test', scene: 'nowhere' }), null)
  assert.equal(world.connect(ada, { mode: 'player', world: 'elsewhere', scene: 'room' }), null)
  assert.equal(world.connect(ada, { mode: 'player', world: 'test', scene: 'cellar' }), null, 'a scene reached only by moving into it')
  assert.equal(world.connect(ada, { mode: 'gm', world: 'test', scene: 'room' }), null, 'a member who is not an admin')
  assert.equal(world.connect(ada, { mode: 'player', world: 'test', scene: 'room' }), null, 'a Player with no character')
  assert.ok(world.connect({ userId: 'gm', admin: true }, { mode: 'gm', world: 'test', scene: 'cellar' }), 'a Game Master may start on any scene')
})

test('a platform admin who comes in as a Player plays as a Player, with a character and no Game Master\'s powers', () => {
  const { world, join } = makeWorld()
  const ada = join('ada')
  const boss = join('boss', { admin: true })
  assert.equal(world.seats.roleOf(boss.id), 'player')
  assert.equal(world.seats.modeOf(boss.id), 'player')
  assert.deepEqual(world.at(boss.id), { x: 1, y: 1, facing: NORTH })
  boss.say({ t: 'role.give', id: ada.id, role: 'trusted' })
  assert.deepEqual(ofType(boss.inbox, 'notice').at(-1), { t: 'notice', text: 'Only a Game Master or an Assistant GM changes roles.' })
})

test('one who comes in another way is someone else at the table: a Game Master the same one on the same scene, a character by its own id', () => {
  const { world, join } = makeWorld()
  const bo = join('bo')
  const gm = join('gm', GM)
  assert.equal(join('gm', GM).id, gm.id, 'the same Game Master on the same scene')
  const played = join('gm', { admin: true })
  assert.equal(played.id, 'gm-character')
  assert.equal(world.seats.roleOf(played.id), 'player', 'an admin who comes in as a Player is one')
  assert.deepEqual(world.at(played.id), { x: 1, y: 1, facing: NORTH })
  assert.deepEqual(ofType(bo.inbox, 'actor.add').at(-1), { t: 'actor.add', actor: { id: played.id, x: 1, y: 1, facing: NORTH, look: LOOK } })
  // Their sessions leave as they come in another way (sessions.ts); their character stays, away.
  world.disconnect(gm.id)
  world.disconnect(played.id)
  assert.equal(world.seats.roleOf(gm.id), null)
  assert.deepEqual(world.at(played.id), { x: 1, y: 1, facing: NORTH })
})

test('a platform admin who comes in as a Game Master is one: on the map with no character, seeing everyone, and seen by nobody', () => {
  const { world, join } = makeWorld()
  const ada = join('ada')
  const gm = join('gm', GM)
  assert.equal(world.seats.roleOf(gm.id), 'gamemaster')
  assert.equal(world.seats.roleOf(ada.id), 'player', 'every other member is a Player until given another role')
  assert.deepEqual(ofType(gm.inbox, 'zone'),
    [{ t: 'zone', world: 'test', scene: 'room', level: 0, rev: 1, exits: [], actors: [{ id: ada.id, x: 1, y: 1, facing: NORTH, look: LOOK }] }])
  assert.deepEqual(ofType(gm.inbox, 'pace'), [], 'no character, so no pace')
  assert.deepEqual(ofType(ada.inbox, 'actor.add'), [], 'the players are not shown one')
  assert.deepEqual(ofType(ada.inbox, 'people').at(-1)?.people, [
    { id: ada.id, userId: 'ada', role: 'player', admin: false, name: 'ada\'s character' },
    { id: gm.id, userId: 'gm', role: 'gamemaster', admin: true },
  ], 'but are told who is here, in what role, and the name of the character each plays')

  gm.step(1, 2, SOUTH)
  assert.equal(world.at(gm.id), null, 'a step from no character goes nowhere')
  ada.step(2, 1, EAST)
  assert.deepEqual(ofType(gm.inbox, 'actor.move'), [{ t: 'actor.move', id: ada.id, x: 2, y: 1, facing: EAST, ms: WALK_MS }], 'and the Game Master sees it all')
  gm.say({ t: 'say', text: 'Welcome.' })
  assert.deepEqual(ofType(ada.inbox, 'said'), [{ t: 'said', id: gm.id, text: 'Welcome.' }], 'a Game Master speaks on the map')
})

test('a role given by Foundry\'s rules takes effect at once, and changes what a player may do, never whether they have a character', () => {
  const { world, join } = makeWorld()
  const gm = join('gm', GM)
  const ada = join('ada')
  const bo = join('bo')

  gm.say({ t: 'role.give', id: ada.id, role: 'trusted' })
  assert.deepEqual(ofType(ada.inbox, 'role'), [{ t: 'role', role: 'trusted' }])
  assert.deepEqual(world.at(ada.id), { x: 1, y: 1, facing: NORTH }, 'a Trusted Player keeps their character')
  assert.deepEqual(ofType(bo.inbox, 'log').at(-1), { t: 'log', id: ada.id, text: 'is now a Trusted Player.' }, 'everyone on the map reads it')

  gm.say({ t: 'role.give', id: ada.id, role: 'assistant' })
  assert.deepEqual(world.at(ada.id), { x: 1, y: 1, facing: NORTH }, 'an Assistant GM who came in as a Player keeps their character')
  assert.deepEqual(ofType(bo.inbox, 'actor.remove'), [])

  ada.say({ t: 'role.give', id: bo.id, role: 'assistant' })
  assert.equal(world.seats.roleOf(bo.id), 'assistant', 'an Assistant GM may make another')
  ada.say({ t: 'role.give', id: bo.id, role: 'gamemaster' })
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'Only a Game Master can make someone a Game Master.' })
  ada.say({ t: 'role.give', id: gm.id, role: 'player' })
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'A platform admin plays as a Player, and comes in as a Game Master to be one.' })

  gm.say({ t: 'role.give', id: ada.id, role: 'player' })
  ada.say({ t: 'role.give', id: bo.id, role: 'player' })
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'Only a Game Master or an Assistant GM changes roles.' })
  assert.equal(world.seats.roleOf(bo.id), 'assistant')
})

test('an Assistant GM playing a character still resolves an improvised action', () => {
  const { join } = makeWorld()
  const gm = join('gm', GM)
  const ada = join('ada')
  const bo = join('bo')
  gm.say({ t: 'role.give', id: bo.id, role: 'assistant' })
  ada.say({ t: 'act', text: 'I knock on the wall.' })
  const [tried] = ofType(bo.inbox, 'improvised')
  assert.ok(tried, 'the Assistant GM is shown it')
  bo.say({ t: 'resolve', id: tried.id, text: 'It sounds hollow.' })
  assert.deepEqual(ofType(ada.inbox, 'resolved'), [{ t: 'resolved', id: tried.id, by: bo.id, text: 'It sounds hollow.' }])
  bo.say({ t: 'act', text: 'I listen too.' })
  assert.equal(ofType(ada.inbox, 'improvised').length, 2, 'and acts with their own character')
})

test('the game log tells everyone in the game who joins and leaves it, a Game Master too, though nobody sees one on the map', () => {
  const { join, world } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: bo.id, text: 'joins the game.' })
  const gm = join('gm', GM)
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: gm.id, text: 'joins the game.' })
  assert.equal(ofType(ada.inbox, 'actor.add').some(add => add.actor.id === gm.id), false, 'but no character of theirs appears')
  world.disconnect(bo.id)
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: bo.id, text: 'leaves the game.' })
  world.disconnect(gm.id)
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: gm.id, text: 'leaves the game.' })
})

test('a map saved from the builder replaces the old one for everyone on it, and a character walled in moves to the nearest open square', () => {
  const { world, join } = makeWorld()
  const ada = join('ada')
  const gm = join('gm', GM)
  const walled = { ...ROOM, rev: 2, rows: ['#####', '##..#', '#.#.#', '#:::#', '#####'] }
  world.replaceMap(walled)
  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: NORTH }, 'the square beside is the nearest open one')
  assert.deepEqual(ofType(ada.inbox, 'zone').at(-1),
    { t: 'zone', world: 'test', scene: 'room', level: 0, rev: 2, exits: [], actors: [{ id: ada.id, x: 2, y: 1, facing: NORTH, look: LOOK }] })
  assert.equal(ofType(gm.inbox, 'zone').at(-1)?.rev, 2, 'the Game Master is sent it again too')
})

test('a Game Master goes to any scene, to look on or build; a player with a character cannot', () => {
  const cellar = { ...ROOM, id: 'cellar', name: 'Cellar', start: null }
  const { join } = makeWorld(contentOf(ROOM, cellar))
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'go', world: 'test', scene: 'cellar' })
  assert.deepEqual(ofType(gm.inbox, 'zone').at(-1), { t: 'zone', world: 'test', scene: 'cellar', level: 0, rev: 1, exits: [], actors: [] })
  ada.step(2, 1, EAST)
  assert.equal(ofType(gm.inbox, 'actor.move').length, 0, 'what happens on the scene left behind is no longer seen')
  ada.say({ t: 'go', world: 'test', scene: 'cellar' })
  assert.equal(ofType(ada.inbox, 'zone').length, 1, 'a player stays where their character is')
  gm.say({ t: 'go', world: 'test', scene: 'nowhere' })
  assert.equal(ofType(gm.inbox, 'zone').at(-1)?.scene, 'cellar')
})

/** An open hall with a wolf that growls at and walks up to anyone who comes within 2 squares, and an innkeeper who answers a greeting. */

test('a world\'s clock runs 6 seconds a round while anyone plays there, and skips ahead once every connected character there rests', () => {
  const { world, join, wait } = makeWorld()
  const ada = join('ada', { state: { waiting: 3600 } })
  const gm = join('gm', GM)
  wait(2 * ROUND_MS)
  world.tick()
  assert.equal(world.time('test'), 12)
  gm.say({ t: 'rest', id: ada.id, kind: 'long' })
  assert.equal(world.time('test'), 12, 'a rest lasts by the clock: nothing passes yet')
  wait(ROUND_MS)
  world.tick()
  assert.equal(world.time('test'), 12 + 8 * 3600, 'Ada, the one character here, rests: the clock skips to the end of her rest')
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'is done waiting.'), 'what lasted an hour is over')
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'rests.'), 'and her rest is done')
  assert.deepEqual(world.keep().times, { test: world.time('test') }, 'kept with play')
  const again = makeWorld(undefined, {}, world.keep())
  assert.equal(again.world.time('test'), world.time('test'))
})

test('a rest waits on the clock while anyone connected in its world does not rest; one away rests with them when the clock skips', () => {
  const { world, join, wait } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  const cy = join('cy')
  world.disconnect(cy.id)
  const gm = join('gm', GM)
  gm.say({ t: 'rest', id: ada.id, kind: 'long' })
  wait(ROUND_MS)
  world.tick()
  assert.equal(world.time('test'), 6, 'Bo is up: the clock runs as play does')
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text === 'rests.'), false)
  gm.say({ t: 'rest', id: bo.id, kind: 'long' })
  wait(ROUND_MS)
  world.tick()
  assert.equal(world.time('test'), 6 + 8 * 3600, 'both rest: it skips to the end of Bo\'s, the last to finish, and both wake together')
  assert.equal(ofType(bo.inbox, 'log').filter(line => line.text === 'rests.').length, 3, 'Ada, Bo, and Cy away, all rested')
  assert.equal(world.seats.player(cy.id)?.state && (world.seats.player(cy.id)!.state as { rests: number }).rests, 1, 'Cy, away, rested too')
})

test('a choice the player is to be asked about stops the verb\'s run and asks them; answered, it runs again with the same dice', () => {
  const { world, join, wait } = makeWorld(undefined, {}, undefined, undefined, [2, 5])
  const ada = join('ada')
  ada.say({ t: 'select', cost: 'go', verb: 'gamble' })
  wait(ROUND_MS)
  world.tick()
  const asked = ofType(ada.inbox, 'reaction.ask').at(-1)
  const expected = {
    t: 'reaction.ask', id: '', actor: ada.id, label: 'Lucky: roll again', by: ada.id, byName: 'ada\'s character', msLeft: 6000, choice: 'lucky',
  }
  assert.deepEqual(asked && { ...asked, id: '' }, expected)
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text.startsWith('gambles')), false, 'nothing comes of it yet')
  ada.say({ t: 'reaction.answer', id: asked!.id, take: true })
  assert.equal(ofType(ada.inbox, 'log').at(-1)?.text, 'gambles: 5.', 'its 2 rolled again')
  ada.say({ t: 'choice.mode', choice: 'lucky', mode: 'always' })
  assert.deepEqual(ofType(ada.inbox, 'choices').at(-1)?.choices, [{ id: 'lucky', label: 'Lucky: roll again', mode: 'always' }])
  assert.deepEqual(world.keep().characters[ada.id]?.choices, { lucky: 'always' }, 'kept with the table')
})

test('a choice nobody answers in time is not made', () => {
  const { world, join, wait } = makeWorld(undefined, {}, undefined, undefined, [2])
  const ada = join('ada')
  ada.say({ t: 'select', cost: 'go', verb: 'gamble' })
  wait(ROUND_MS)
  world.tick()
  wait(6000)
  world.tick()
  assert.equal(ofType(ada.inbox, 'log').at(-1)?.text, 'gambles: 2.')
  assert.equal(ofType(ada.inbox, 'reaction.gone').length, 1)
})
