import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Facing } from '../src/models/grid.ts'
import type { GameMap } from '../src/models/map.ts'
import { testMap } from '../src/testing/maps.ts'
import { TURN_STEP_MS } from '../src/world/turns.ts'
import { ofType, type Inbox } from '../src/testing/system.ts'
import { EAST, GM, WALK_MS, WEST, contentOf, makeWorld } from '../src/testing/world.ts'

/**
 * A hall with a chasm two squares wide (open air) across its top row, a wall in its middle row, a chest on its bottom row and
 * rubble at that row's east end. Characters arrive at its north-west corner. In the test system a leap goes 15 feet across and 5
 * up.
 */
function hall(): GameMap {
  const map = testMap({
    id: 'hall', legend: { '.': 'floor', '#': 'wall', 'r': 'rubble' },
    rows: ['##########', '#...  ...#', '#...#....#', '#.......r#', '##########'],
  })
  const things = [{ id: 'chest', tile: 'chest', x: 4.5, y: 3.5 }]
  return { ...map, things, levels: map.levels.map(level => ({ ...level, things })) }
}

const notices = (inbox: Inbox): string[] => ofType(inbox, 'notice').map(notice => notice.text)
const logged = (inbox: Inbox, id: string): string[] => ofType(inbox, 'log').flatMap(line => (line.id === id ? [line.text] : []))

type Walker = { step(x: number, y: number, facing: Facing): void }

/** Walks a character east along a row, a square a second. */
function walkEast(walker: Walker, wait: (ms: number) => void, from: number, to: number, y: number): void {
  for (let x = from; x <= to; x++) {
    walker.step(x, y, EAST)
    wait(WALK_MS)
  }
}

test('a leap clears a chasm as far as the jump goes, a run-up taken as had; everyone sees it land, in the time walking that far takes', () => {
  const { world, join } = makeWorld(contentOf(hall()))
  const ada = join('ada')
  const bo = join('bo')
  ada.say({ t: 'jump', to: { x: 6, y: 1 } })
  assert.equal(notices(ada.inbox).at(-1), 'Too far.', 'twenty-five feet')
  join('gm', GM).say({ t: 'place', id: ada.id, x: 3, y: 1 })
  ada.say({ t: 'jump', to: { x: 6, y: 1 } })
  assert.deepEqual(world.at(ada.id), { x: 6, y: 1, facing: EAST }, 'over the open air')
  assert.deepEqual(ofType(ada.inbox, 'position').at(-1), { t: 'position', x: 6, y: 1, facing: EAST, ms: 3 * WALK_MS, leap: 4 })
  assert.equal(ofType(bo.inbox, 'actor.move').at(-1)?.leap, 4)
  assert.ok(logged(bo.inbox, ada.id).includes('leaps 15 feet.'))
})

test('a wall stops a leap; one over a prop asks whether it clears it where the world asks, and one that does not stops short of it', () => {
  const walled = makeWorld(contentOf(hall()))
  const ada = walled.join('ada')
  walled.join('gm', GM).say({ t: 'place', id: ada.id, x: 1, y: 2 })
  walkEast(ada, walled.wait, 2, 3, 2)
  ada.say({ t: 'jump', to: { x: 6, y: 2 } })
  assert.equal(notices(ada.inbox).at(-1), 'You cannot leap there.')
  for (const settings of [{}, { 'test.obstacles': 'check' }] as Record<string, string>[]) {
    const { world, join, wait } = makeWorld(contentOf(hall()), settings)
    const bo = join('bo')
    join('gm', GM).say({ t: 'place', id: bo.id, x: 1, y: 3 })
    walkEast(bo, wait, 2, 3, 3)
    bo.say({ t: 'jump', to: { x: 6, y: 3 } })
    const checked = Object.keys(settings).length > 0
    assert.deepEqual(world.at(bo.id), { x: checked ? 3 : 6, y: 3, facing: EAST }, checked ? 'it hits the chest, and stops before it' : 'over the chest')
    assert.equal(logged(bo.inbox, bo.id).includes('hits it.'), checked)
  }
})

test('landing in Difficult Terrain does what the system says; a leap straight up catches hold beside a wall', () => {
  const { world, join } = makeWorld(contentOf(hall()))
  const ada = join('ada')
  join('gm', GM).say({ t: 'place', id: ada.id, x: 7, y: 3 })
  ada.say({ t: 'jump', to: { x: 8, y: 3 } })
  assert.ok(logged(ada.inbox, ada.id).includes('lands, and falls.'), 'in the rubble')
  const bo = join('bo')
  bo.say({ t: 'jump', to: { x: 1, y: 1 } })
  assert.equal(world.heightOf(bo.id), 5, 'up the wall beside it, climbing')
  assert.ok(logged(bo.inbox, bo.id).includes('leaps 5 feet up, and catches hold.'))
})

/** A ledge with a gap two squares wide between where characters arrive and a goblin at its east end. */
function ledge() {
  const map = testMap({ id: 'ledge', legend: { '.': 'floor', '#': 'wall' }, rows: ['##########', '#...  ...#', '##########'] })
  const goblin = { id: 'goblin', name: 'Goblin', kind: 'monster' as const, x: 8, y: 1, facing: WEST, speed: 30, events: [] }
  return makeWorld(contentOf({ ...map, creatures: [goblin] }))
}
const GOBLIN = 'test/ledge/goblin'

test('on its turn a leap comes off its movement, and goes no further than it has movement for', () => {
  const { world, join, wait } = ledge()
  const ada = join('ada', { state: { quick: 20 } })
  const gm = join('gm', GM)
  for (const id of [ada.id, GOBLIN]) gm.say({ t: 'combat', id, on: true })
  gm.say({ t: 'encounter.begin' })
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter?.turn, ada.id)
  walkEast(ada, ms => wait(Math.min(ms, TURN_STEP_MS)), 2, 3, 1)
  ada.say({ t: 'jump', to: { x: 6, y: 1 } })
  assert.deepEqual(world.at(ada.id), { x: 6, y: 1, facing: EAST })
  assert.equal(ofType(ada.inbox, 'turn').at(-1)?.turn?.ways.walk?.left, 1, 'two squares walked, three leapt')
  wait(3 * TURN_STEP_MS)
  ada.say({ t: 'jump', to: { x: 3, y: 1 } })
  assert.equal(notices(ada.inbox).at(-1), 'No movement left.', 'fifteen feet back, with five left')
})

test('a creature sent somewhere leaps a gap on its way', () => {
  const { world, join, wait } = ledge()
  const gm = join('gm', GM)
  gm.say({ t: 'go.to', id: GOBLIN, x: 1, y: 1 })
  for (let second = 0; second < 10 && (world.creatureAt(GOBLIN)?.x ?? 0) > 3; second++) {
    wait(WALK_MS)
    world.tick()
  }
  assert.equal(world.creatureAt(GOBLIN)?.x, 3, 'across')
  assert.ok(ofType(gm.inbox, 'actor.move').some(move => move.id === GOBLIN && move.leap !== undefined), 'leaping')
})
