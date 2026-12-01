import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ofType } from '../src/testing/system.ts'
import { testMap } from '../src/testing/maps.ts'
import { GM, GOBLIN, KEEPER, ROUND_MS, SOUTH, WEST, arena, contentOf, hallWithCreatures, makeWorld } from '../src/testing/world.ts'
import { TURN_STEP_MS } from '../src/world/turns.ts'

const hits = (inbox: Parameters<typeof ofType>[0]) => ofType(inbox, 'log').filter(line => line.text === 'hits ada\'s character.').length

test('a hostile creature that sees a character starts a fight at once: those of a side in sight roll Initiative and take turns in that order', () => {
  const { join, run, world } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  world.tick()
  const encounter = ofType(ada.inbox, 'encounter').at(-1)?.encounter
  assert.ok(encounter, 'it starts as the goblin sees her, not at a round\'s end')
  assert.deepEqual(new Set(encounter.order.map(one => [one.id, one.side, one.initiative].join(' '))), new Set([`${ada.id} party 10`, `${GOBLIN} hostile 10`]))
  assert.equal(encounter.order.some(one => one.id === KEEPER), false, 'a neutral innkeeper keeps out of it')
  assert.deepEqual([encounter.round, encounter.turn], [1, ada.id], 'tied at 10, the lower id goes first')
  assert.deepEqual(ofType(gm.inbox, 'encounter').at(-1)?.encounter?.order.length, 2, 'the Game Master sees it too')
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === GOBLIN && line.text === 'rolls Initiative: 10.'))
  assert.deepEqual(ofType(ada.inbox, 'turn').at(-1)?.turn?.ways.walk, { left: 6, square: 1 }, 'her driver is told the movement her turn gives her')

  // On its turn the goblin walks up to her a beat at a time, Dashes for the squares its movement does not reach, and has nothing left to hit with.
  ada.say({ t: 'turn.end' })
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter?.turn, GOBLIN)
  run(6)
  assert.deepEqual(world.creatureAt(GOBLIN), { x: 3, y: 1, facing: WEST }, 'six squares, all its turn gives it')
  run(3)
  assert.deepEqual(world.creatureAt(GOBLIN), { x: 2, y: 1, facing: WEST }, 'it Dashed for the rest')
  assert.equal(hits(ada.inbox), 0, 'Dashing spent what it would have hit with')
  assert.deepEqual([ofType(ada.inbox, 'encounter').at(-1)?.encounter?.round, ofType(ada.inbox, 'encounter').at(-1)?.encounter?.turn], [2, ada.id])

  // Beside her, on its next turn it hits her at once.
  ada.say({ t: 'turn.end' })
  run(1)
  assert.equal(hits(ada.inbox), 1)
  const told = ada.inbox.length
  ada.say({ t: 'encounter.end' })
  assert.equal(ofType(ada.inbox.slice(told), 'encounter').length, 0, 'a player cannot end one')
  // The Game Master ends the fight: the goblin stands down, and starts no other by itself.
  gm.say({ t: 'encounter.end' })
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter, null)
  run(2 * ROUND_MS / 1000)
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter, null)
  assert.equal(hits(ada.inbox), 1)
})

test('a wall between them hides a character from a hostile creature, and nothing starts', () => {
  const { join, run } = arena()
  const ada = join('ada')
  ada.say({ t: 'move', x: 1, y: 2, facing: SOUTH })
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 4, y: 4 })
  gm.say({ t: 'place', id: GOBLIN, x: 6, y: 4 })
  run(ROUND_MS / 1000)
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter ?? null, null)
})

test('leaving a foe\'s reach draws its Opportunity Attack, once until its turn gives its Reaction back', () => {
  const { join, run, wait, world } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 7, y: 1 })
  gm.say({ t: 'place', id: GOBLIN, x: 8, y: 1 })
  world.tick()
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter?.turn, ada.id)
  const attacks = () => ofType(ada.inbox, 'log').filter(line => line.text === 'makes an Opportunity Attack on ada\'s character.').length
  ada.step(6, 1, WEST)
  assert.equal(attacks(), 1, 'a step out of its reach')
  wait(TURN_STEP_MS)
  ada.step(5, 1, WEST)
  assert.equal(attacks(), 1, 'already out of it')
  gm.say({ t: 'place', id: GOBLIN, x: 4, y: 1 })
  wait(TURN_STEP_MS)
  ada.step(6, 1, WEST)
  assert.equal(attacks(), 1, 'its Reaction is spent')
  // Its turn starts with its Reaction back: it closes in and hits, and her next step away draws another.
  ada.say({ t: 'turn.end' })
  run(3)
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter?.turn, ada.id)
  ada.step(7, 1, WEST)
  assert.equal(attacks(), 2)
})

test('a neutral creature the party attacks turns hostile and fights; with no hostile one left up, the encounter ends', () => {
  const { join, run, world } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: GOBLIN, x: 9, y: 4 })
  gm.say({ t: 'place', id: ada.id, x: 2, y: 4 })
  ada.say({ t: 'target', id: KEEPER })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  const turned = ofType(ada.inbox, 'actor.add').find(add => add.actor.id === KEEPER)
  assert.equal(turned?.actor.disposition, 'hostile', 'at once, everyone sees its ring turn red')
  assert.ok(ofType(ada.inbox, 'encounter').at(-1)?.encounter?.order.some(one => one.id === KEEPER && one.side === 'hostile'))
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text === 'hits Innkeeper.'), false, 'choosing it starts the fight: everyone rolls Initiative first')
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter?.turn, ada.id)
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'hits Innkeeper.'), 'on her turn she hits it')
  ada.say({ t: 'turn.end' })
  run(2)
  assert.equal(hits(ada.inbox), 1, 'on its turn it hits back, and has done all it can')
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter?.turn, ada.id)
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  assert.equal(ofType(ada.inbox, 'actor.remove').at(-1)?.id, KEEPER, 'two hits kill it')
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter, null, 'the goblin, behind the wall, does not see her')
  gm.say({ t: 'place', id: GOBLIN, x: 9, y: 1 })
  gm.say({ t: 'place', id: ada.id, x: 1, y: 4 })
  gm.say({ t: 'control', id: GOBLIN })
  world.tick()
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter, null, 'a goblin someone drives starts nothing by itself')
})

test('a hostile verb out of a fight wants a target in sight, and starts the fight rather than being taken', () => {
  const { join, run } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 4 })
  gm.say({ t: 'control', id: GOBLIN })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'Choose a target in sight to start a fight.' })
  assert.deepEqual(ofType(ada.inbox, 'verbs').at(-1)?.selected, {}, 'nothing is selected')
  run(ROUND_MS / 1000)
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter ?? null, null)
})

test('creatures of one stat block joining together take one Initiative, and players order their own tied characters yet to act', () => {
  const pit = {
    ...testMap({ id: 'pit', legend: { '.': 'floor', '#': 'wall' }, rows: ['########', '#......#', '#......#', '########'] }),
    creatures: ['a', 'b'].map((id, index) => ({
      id: `goblin-${id}`, name: `Goblin ${id.toUpperCase()}`, kind: 'monster' as const, x: 6, y: 1 + index, facing: WEST, speed: 30, events: [],
      statBlock: 'goblin-warrior',
    })),
  }
  const { join, world } = makeWorld(contentOf(pit))
  const [ada, bo, cy] = ['ada', 'bo', 'cy'].map(key => join(key))
  const gm = join('gm', GM)
  world.tick()
  const lines = ofType(gm.inbox, 'log').filter(line => line.id?.startsWith('test/pit/goblin'))
  assert.deepEqual(lines.map(line => line.text), ['rolls Initiative: 10.', 'takes the Initiative of the others like it: 10.'],
    'the GM rolls once for the group')

  const order = (): { id: string; character?: boolean }[] => ofType(gm.inbox, 'encounter').at(-1)?.encounter?.order ?? []
  const characters = order().filter(one => one.character).map(one => one.id)
  assert.deepEqual(new Set(characters), new Set([ada!.id, bo!.id, cy!.id]), 'the characters are marked as such')
  const [first, second, third] = order().map(one => one.id)
  const player = (id: string | undefined) => [ada, bo, cy].find(each => each!.id === id)!
  // Tied at 10, a player whose character is yet to act puts it before another character yet to act.
  player(third).say({ t: 'encounter.order', ids: [first!, third!] })
  assert.deepEqual(order().slice(0, 3).map(one => one.id), [first, third, second])
  // Not the character whose turn it is, nor a creature, nor another player's character alone.
  player(first).say({ t: 'encounter.order', ids: [third!, first!] })
  player(second).say({ t: 'encounter.order', ids: [first!, third!, 'test/pit/goblin-a'] })
  player(second).say({ t: 'encounter.order', ids: [first!, 'test/pit/goblin-b'] })
  assert.deepEqual(order().slice(0, 3).map(one => one.id), [first, third, second])
  gm.say({ t: 'encounter.order', ids: ['test/pit/goblin-b'] })
  assert.equal(order()[0]?.id, 'test/pit/goblin-b', 'a Game Master orders anyone')
})

test('one who directs the scene begins a fight by hand, as Foundry: those put in combat alone roll Initiative, and it goes on while two in it are up', () => {
  const [wolf, keeper] = ['test/hall/wolf', 'test/hall/keeper']
  const { join, world } = hallWithCreatures()
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'combat', id: ada.id, on: true })
  assert.equal(ofType(ada.inbox, 'muster').length, 0, 'a player is shown nobody put in combat')
  assert.deepEqual(ofType(gm.inbox, 'muster').at(-1)?.muster, [], 'and puts nobody in')
  gm.say({ t: 'combat', id: ada.id, on: true })
  gm.say({ t: 'encounter.begin' })
  assert.deepEqual(ofType(gm.inbox, 'notice').at(-1), { t: 'notice', text: 'Put at least two in combat to begin.' })
  gm.say({ t: 'combat', id: keeper, on: true })
  gm.say({ t: 'combat.surprised', id: keeper, on: true })
  assert.deepEqual(ofType(gm.inbox, 'muster').at(-1)?.muster,
    [{ id: ada.id, name: 'ada\'s character', surprised: false }, { id: keeper, name: 'Innkeeper', surprised: true }])
  gm.say({ t: 'encounter.begin' })
  const begun = ofType(ada.inbox, 'encounter').at(-1)?.encounter
  assert.deepEqual(new Set(begun?.order.map(one => one.id)), new Set([ada.id, keeper]), 'the wolf near them stays out of it')
  assert.equal(begun?.order.find(one => one.id === keeper)?.surprised, true)
  assert.deepEqual(ofType(gm.inbox, 'muster').at(-1)?.muster, [])
  assert.equal(world.keep().fights?.[0]?.byHand, true, 'its table keeps that it was begun by hand')

  const now = () => ofType(ada.inbox, 'encounter').at(-1)?.encounter
  for (let turn = 0; turn < 2; turn++) (now()?.turn === ada.id ? ada : gm).say({ t: 'turn.end' })
  assert.equal(now()?.round, 2, 'neither of them hostile, it goes on')
  gm.say({ t: 'combat', id: wolf, on: true })
  assert.deepEqual(now()?.waiting.map(one => one.id), [wolf], 'one put in a fight on joins as the next round begins')
  const current = now()!.turn!
  gm.say({ t: 'combat', id: current, on: false })
  assert.match(ofType(gm.inbox, 'notice').at(-1)?.text ?? '', /^End .*'s turn first\.$/)
  gm.say({ t: 'combat', id: current === ada.id ? keeper : ada.id, on: false })
  assert.equal(now(), null, 'with fewer than two in it, it is over')
})
