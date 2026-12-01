import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GameEvent } from '../src/models/events.ts'
import type { Thing } from '../src/models/map.ts'
import { testMap } from '../src/testing/maps.ts'
import { ofType, type Inbox } from '../src/testing/system.ts'
import { GM, ROUND_MS, contentOf, eventOf, makeWorld } from '../src/testing/world.ts'

/** A corridor with a chest holding two Sticks beside where characters arrive, and a crate further on that holds nothing as built. */
function corridor(events: GameEvent[] = [], kept?: Parameters<typeof makeWorld>[2]) {
  const things: Thing[] = [
    {
      id: 'chest', tile: 'chest', x: 2.5, y: 1.5, container: true, items: [{ name: 'Stick', count: 2 }], events,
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
