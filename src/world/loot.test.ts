import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GameEvent } from '../types/events.ts'
import type { Thing } from '../types/map/map.ts'
import { testMap } from '../testing/maps.ts'
import { ofType, type Inbox } from '../testing/system.ts'
import { GM, ROUND_MS, contentOf, eventOf, makeWorld } from '../testing/world.ts'

/**
 * A corridor with a chest holding two Sticks beside where characters arrive, its hoard rolling on the tables named, and a crate
 * further on that holds nothing as built.
 */
function corridor(events: GameEvent[] = [], kept?: Parameters<typeof makeWorld>[2], hoard?: string[]) {
  const things: Thing[] = [
    {
      id: 'chest', tile: 'chest', x: 2.5, y: 1.5, container: true, items: [{ name: 'Stick', count: 2 }], events, ...(hoard ? { hoard } : {}),
      interactions: [{ id: 'lock', name: 'Lock', kind: 'utilize' }],
    },
    { id: 'crate', tile: 'crate', x: 5.5, y: 1.5, container: true },
  ]
  const map = testMap({ id: 'corridor', legend: { '.': 'floor', '#': 'wall' }, rows: ['#######', '#.....#', '#######'] })
  const shown = { ...map, things, levels: map.levels.map(level => ({ ...level, things })) }
  const made = makeWorld(contentOf(shown), {}, kept)
  const round = (): void => {
    made.wait(ROUND_MS)
    made.world.tick()
  }
  return { ...made, round }
}

const takes = (inbox: Inbox) => (ofType(inbox, 'verbs').at(-1)?.verbs ?? []).filter(verb => verb.id.startsWith('take'))
const sticks = (world: ReturnType<typeof makeWorld>['world'], id: string): number =>
  (world.fights.fighterOf(world.seats.player(id)!)!.state as { sticks?: number }).sticks ?? 1

test('beside a thing that holds Items, Take lists them; taken at the round\'s end, they are carried, and it holds them no more', () => {
  const { world, join, round } = corridor()
  const ada = join('ada')
  const bo = join('bo')
  assert.deepEqual(takes(ada.inbox).map(verb => [verb.id, verb.label, verb.options?.map(option => option.label)]), [
    ['take:chest', 'Take (Chest)', ['2 × Stick']],
  ], 'the crate is too far, and holds nothing')
  ada.say({ t: 'select', cost: 'go', verb: 'take:chest/0' })
  round()
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === ada.id && line.text === 'takes 2 × Stick from the chest.'))
  assert.equal(sticks(world, ada.id), 3, 'she carries them')
  assert.deepEqual(takes(ada.inbox), [], 'and the chest is empty')
})

test('a player puts an Item down beside their character, a thing of its own that goes with its last Item; never further off', () => {
  const { world, join, round } = corridor()
  const ada = join('ada')
  const bo = join('bo')
  ada.say({ t: 'item.drop', item: { name: 'Stick', count: 1 }, to: { at: { x: 4, y: 1 } }, from: ada.id })
  assert.equal(ofType(ada.inbox, 'notice').at(-1)?.text, 'Put it down beside you.')
  ada.say({ t: 'item.drop', item: { name: 'Stick', count: 1 }, to: { at: { x: 2, y: 1 } }, from: ada.id })
  const down = ofType(bo.inbox, 'thing').at(-1)
  assert.equal(down?.thing?.tile, 'item', 'everyone sees it put down')
  assert.equal(sticks(world, ada.id), 0)
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === ada.id && line.text === 'puts the Stick down.'))
  const pile = takes(ada.inbox).find(verb => verb.id === `take:${down!.id}`)
  assert.equal(pile?.label, 'Take (Stick)')
  ada.say({ t: 'select', cost: 'go', verb: `take:${down!.id}/0` })
  round()
  assert.deepEqual(ofType(bo.inbox, 'thing').at(-1), { t: 'thing', id: down!.id, tile: null }, 'taken up, it is gone')
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === ada.id && line.text === 'takes the Stick.'))
})

test('a player hands an Item to a character beside theirs; only the world\'s Items come from one who directs the scene, anywhere', () => {
  const { world, join, wait } = corridor()
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  ada.say({ t: 'item.drop', item: { name: 'Stick', count: 1 }, to: { token: bo.id }, from: ada.id })
  assert.deepEqual([sticks(world, ada.id), sticks(world, bo.id)], [0, 2])
  assert.ok(ofType(gm.inbox, 'log').some(line => line.id === ada.id && line.text === 'gives the Stick to bo\'s character.'))
  ada.say({ t: 'item.drop', item: { name: 'Stick', count: 1 }, to: { thing: 'crate' }, from: null })
  assert.equal(ofType(ada.inbox, 'notice').at(-1)?.text, 'A Game Master or an Assistant GM puts the world\'s Items on the map.')
  gm.say({ t: 'item.drop', item: { name: 'Stick', count: 3 }, to: { thing: 'crate' }, from: null })
  for (const x of [2, 3, 4]) {
    ada.step(x, 1, 2)
    wait(1000)
  }
  assert.deepEqual(takes(ada.inbox).find(verb => verb.id === 'take:crate')?.options?.map(option => option.label), ['3 × Stick'], 'the crate holds them')
})

test('a container its events lock offers nothing to take until they unlock it', () => {
  const { join, round, wait } = corridor([eventOf('locks', { on: 'used', interaction: 'lock' }, [{ do: 'set-self', flag: 'locked', to: true }])])
  const ada = join('ada')
  ada.say({ t: 'select', cost: 'go', verb: 'thing:chest:lock' })
  round()
  ada.step(2, 1, 2)
  wait(1000)
  assert.deepEqual(takes(ada.inbox), [])
})

test('what things hold is kept by the table, and Reset Scene puts it back as built', () => {
  const first = corridor()
  const ada = first.join('ada')
  ada.say({ t: 'select', cost: 'go', verb: 'take:chest/0' })
  first.round()
  const kept = first.world.keep()
  assert.deepEqual(kept.things['test/corridor@0']?.chest, { items: [] })
  const again = corridor([], kept)
  const bo = again.join('bo')
  assert.deepEqual(takes(bo.inbox), [], 'the chest is still empty')
  const gm = again.join('gm', GM)
  gm.say({ t: 'reset', what: 'scene', id: 'corridor' })
  const cy = again.join('cy')
  assert.deepEqual(takes(cy.inbox).map(verb => verb.options?.map(option => option.label)), [['2 × Stick']], 'back as built')
})

/** The corridor with the chest's hoard rolling on the world's `gems` table twice, and a roller that gives a Ruby for each table. */
function hoarded(kept?: Parameters<typeof makeWorld>[2]) {
  const made = corridor([], kept, ['gems', 'gems'])
  const rolled: { tables: readonly string[]; opener: string; container: string }[] = []
  made.world.loot.hoards = (_place, tables, opener, container) => {
    rolled.push({ tables, opener: opener.id, container })
    return tables.map(() => ({ name: 'Ruby', count: 1 }))
  }
  return { ...made, rolled }
}

const opens = (inbox: Inbox) => (ofType(inbox, 'verbs').at(-1)?.verbs ?? []).filter(verb => verb.id.startsWith('open'))

test('a container with a hoard offers Open until it is opened: its tables roll once, what they draw joins what it holds', () => {
  const { join, round, rolled } = hoarded()
  const ada = join('ada')
  const bo = join('bo')
  assert.deepEqual(opens(ada.inbox).map(verb => [verb.id, verb.label]), [['open:chest', 'Open (Chest)']])
  assert.deepEqual(takes(ada.inbox), [], 'nothing is taken from it before it is opened')
  ada.say({ t: 'select', cost: 'go', verb: 'open:chest' })
  round()
  assert.deepEqual(rolled, [{ tables: ['gems', 'gems'], opener: ada.id, container: 'chest' }], 'each table named is rolled, once')
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === ada.id && line.text === 'opens the chest: 2 × Stick, 2 × Ruby.'))
  assert.deepEqual(opens(ada.inbox), [], 'opened, it offers Open no more')
  assert.deepEqual(takes(ada.inbox).map(verb => verb.options?.map(option => option.label)), [['2 × Stick', '2 × Ruby']])
  ada.say({ t: 'select', cost: 'go', verb: 'take:chest/1' })
  round()
  assert.equal(rolled.length, 1, 'taking from it rolls nothing more')
})

test('an opened hoard is kept by the table; Reset Scene closes it again, to roll afresh as it is next opened', () => {
  const first = hoarded()
  const ada = first.join('ada')
  ada.say({ t: 'select', cost: 'go', verb: 'open:chest' })
  first.round()
  const kept = first.world.keep()
  assert.deepEqual(kept.things['test/corridor@0']?.chest, { items: [{ name: 'Stick', count: 2 }, { name: 'Ruby', count: 2 }], opened: true })
  const again = hoarded(kept)
  const bo = again.join('bo')
  assert.deepEqual(opens(bo.inbox), [], 'still open')
  assert.equal(takes(bo.inbox).length, 1, 'and what it held is there to take')
  again.join('gm', GM).say({ t: 'reset', what: 'scene', id: 'corridor' })
  const cy = again.join('cy')
  assert.deepEqual(opens(cy.inbox).map(verb => verb.id), ['open:chest'], 'closed again, as built')
})

test('with no roller, a container\'s hoard is never rolled and it offers what it holds as built; locked, it offers nothing', () => {
  const plain = corridor([], undefined, ['gems'])
  const ada = plain.join('ada')
  assert.deepEqual(opens(ada.inbox), [])
  assert.equal(takes(ada.inbox).length, 1)
  const locked = corridor([eventOf('locks', { on: 'used', interaction: 'lock' }, [{ do: 'set-self', flag: 'locked', to: true }])], undefined, ['gems'])
  locked.world.loot.hoards = () => [{ name: 'Ruby', count: 1 }]
  const bo = locked.join('bo')
  assert.equal(opens(bo.inbox).length, 1, 'unlocked, it may be opened')
  bo.say({ t: 'select', cost: 'go', verb: 'thing:chest:lock' })
  locked.round()
  bo.step(2, 1, 2)
  locked.wait(1000)
  assert.deepEqual(opens(bo.inbox), [])
})

/** A box that comes with Open beside where characters arrive, holding two Sticks and rolling a Ruby, unless told otherwise. */
function boxed(own: Partial<Thing> = {}) {
  const things: Thing[] = [{ id: 'box', tile: 'box', x: 2.5, y: 1.5, items: [{ name: 'Stick', count: 2 }], hoard: ['gems'], ...own }]
  const map = testMap({ id: 'corridor', legend: { '.': 'floor', '#': 'wall' }, rows: ['#######', '#.....#', '#######'] })
  const made = makeWorld(contentOf({ ...map, things, levels: map.levels.map(level => ({ ...level, things })) }))
  const rolled: string[] = []
  made.world.loot.hoards = (_place, tables) => {
    rolled.push(...tables)
    return tables.map(() => ({ name: 'Ruby', count: 1 }))
  }
  const round = (): void => {
    made.wait(ROUND_MS)
    made.world.tick()
  }
  return { ...made, round, rolled }
}
const withBox = (inbox: Inbox) => (ofType(inbox, 'verbs').at(-1)?.verbs ?? []).filter(verb => verb.source === 'Box').map(verb => verb.label)

test('a box that comes with Open offers it once, hoard or none, and Take only once it is opened, its hoard rolled as it is', () => {
  const { join, round, rolled } = boxed()
  const ada = join('ada')
  const bo = join('bo')
  assert.deepEqual(withBox(ada.inbox), ['Open (Box)'], 'one Open, and nothing to take while it is shut')
  ada.say({ t: 'select', cost: 'go', verb: 'thing:box:open' })
  round()
  assert.deepEqual(rolled, ['gems'])
  assert.deepEqual(ofType(bo.inbox, 'thing').at(-1), { t: 'thing', id: 'box', tile: 'box-open' }, 'everyone sees its lid up')
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === ada.id && line.text === 'opens the box: 2 × Stick, Ruby.'))
  assert.deepEqual(withBox(ada.inbox), ['Take (Box)'])
  assert.deepEqual(takes(ada.inbox)[0]?.options?.map(option => option.label), ['2 × Stick', 'Ruby'])
  const plain = boxed({ hoard: undefined, items: undefined })
  const cy = plain.join('cy')
  assert.deepEqual(withBox(cy.inbox), ['Open (Box)'], 'with no hoard, and empty for all anyone can tell')
  cy.say({ t: 'select', cost: 'go', verb: 'thing:box:open' })
  plain.round()
  assert.ok(ofType(cy.inbox, 'log').some(line => line.id === cy.id && line.text === 'opens the box: it is empty.'))
  assert.deepEqual(withBox(cy.inbox), [])
})

test('a box that starts open has its hoard rolled as one looks in it; one whose Open is taken away opens as a barrel does', () => {
  const open = boxed({ tile: 'box-open' })
  const ada = open.join('ada')
  assert.deepEqual(withBox(ada.inbox), ['Look in (Box)'])
  ada.say({ t: 'select', cost: 'go', verb: 'open:box' })
  open.round()
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'looks in the box: 2 × Stick, Ruby.'))
  assert.deepEqual(withBox(ada.inbox), ['Take (Box)'])
  assert.deepEqual(withBox(boxed({ interactions: [] }).join('bo').inbox), ['Open (Box)'], 'its hoard\'s own')
  assert.deepEqual(withBox(boxed({ interactions: [], hoard: undefined }).join('cy').inbox), ['Take (Box)'])
})

test('a player puts nothing in a box that is shut; one who directs the scene may', () => {
  const { world, join } = boxed({ hoard: undefined })
  const ada = join('ada')
  const drop = { t: 'item.drop', item: { name: 'Stick', count: 1 }, to: { thing: 'box' } } as const
  ada.say({ ...drop, from: ada.id })
  assert.equal(ofType(ada.inbox, 'notice').at(-1)?.text, 'The box is closed.')
  assert.equal(sticks(world, ada.id), 1, 'she still has it')
  join('gm', GM).say({ ...drop, from: null })
  assert.deepEqual(world.keep().things['test/corridor@0']?.box, { items: [{ name: 'Stick', count: 3 }] })
  const open = boxed({ tile: 'box-open' })
  const bo = open.join('bo')
  bo.say({ ...drop, from: bo.id })
  assert.equal(sticks(open.world, bo.id), 0, 'open, it takes a player\'s')
})
