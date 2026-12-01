import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entryCost, terrainOf } from '../src/utils/map.ts'
import type { GameMap } from '../src/models/map.ts'
import { testMap } from '../src/testing/maps.ts'
import { key, squares } from '../src/utils/grid.ts'
import type { Vec } from '../src/models/grid.ts'
import { TEST_GRID } from '../src/testing/rules.ts'
import { FARTHEST_ROUTE, routeTo } from '../src/utils/route.ts'

/** A hall with a wall across its middle that has one gap, a pillar, and a room nothing can enter. */
const HALL = testMap({
  id: 'hall', legend: { '.': 'floor', '#': 'wall', 'o': 'pillar' },
  rows: [
    '#########',
    '#.......#',
    '#.......#',
    '#####.###',
    '#.....o.#',
    '#.......#',
    '#####...#',
    '#...#...#',
    '#########',
  ],
})
const terrain = terrainOf(HALL, TEST_GRID)
const START = { x: 1, y: 1 }
const flat = (): number => 1

/** Every step of a route is one square on from the last, and one the map allows. */
function assertWalkable(from: Vec, route: Vec[]): void {
  let at = from
  for (const next of route) {
    assert.equal(squares(at, next), 1, `${key(at)} to ${key(next)} is one step`)
    assert.ok(terrain.canStep(at, next), `${key(at)} to ${key(next)} is allowed`)
    at = next
  }
}

test('a route to a square is the shortest way there, through the gap in the wall', () => {
  const route = routeTo(terrain, START, { cell: { x: 1, y: 5 }, beside: false }, flat)?.steps
  assert.ok(route, 'there is a way')
  assertWalkable(START, route)
  assert.deepEqual(route.at(-1), { x: 1, y: 5 })
  assert.ok(route.some(step => step.x === 5 && step.y === 3), 'it goes through the gap')
  assert.equal(route.length, 10, 'four steps to stand above the gap, two straight down through it, four back west')
})

test('a route to a thing ends on the nearest open square beside it, never on it', () => {
  const pillar = { x: 6, y: 4 }
  const route = routeTo(terrain, START, { cell: pillar, beside: true }, flat)?.steps
  assert.ok(route, 'there is a way')
  assertWalkable(START, route)
  const stopped = route.at(-1)!
  assert.equal(squares(stopped, pillar), 1, 'it stops beside the pillar')
  assert.notDeepEqual(stopped, pillar)
  assert.deepEqual(stopped, { x: 5, y: 3 }, 'the first square beside it on the way: the gap, diagonal to the pillar')
})

test('a character already beside the thing, or on the square, has nowhere to walk', () => {
  assert.deepEqual(routeTo(terrain, { x: 5, y: 4 }, { cell: { x: 6, y: 4 }, beside: true }, flat), { steps: [], cost: 0 })
  assert.deepEqual(routeTo(terrain, START, { cell: START, beside: false }, flat), { steps: [], cost: 0 })
})

test('there is no route to a wall, into a sealed room, or to a thing nothing can stand beside', () => {
  assert.equal(routeTo(terrain, START, { cell: { x: 0, y: 0 }, beside: false }, flat), null, 'a wall is not floor to stand on')
  assert.equal(routeTo(terrain, START, { cell: { x: 2, y: 7 }, beside: false }, flat), null, 'the sealed room')
  assert.equal(routeTo(terrain, START, { cell: { x: 0, y: 8 }, beside: true }, flat), null, 'the outer corner of the map')
  assert.ok(routeTo(terrain, START, { cell: { x: 0, y: 2 }, beside: true }, flat), 'the control: a wall with open floor beside it')
})

test('a route is no longer than a character can be sent', () => {
  const corridor: GameMap = { ...HALL, id: 'corridor', rows: ['.'.repeat(FARTHEST_ROUTE + 20)], spawn: { x: 0, y: 0 } }
  const along = terrainOf(corridor, TEST_GRID)
  const far = routeTo(along, { x: 0, y: 0 }, { cell: { x: FARTHEST_ROUTE, y: 0 }, beside: false }, flat)
  assert.equal(far?.steps.length, FARTHEST_ROUTE)
  assert.equal(routeTo(along, { x: 0, y: 0 }, { cell: { x: FARTHEST_ROUTE + 1, y: 0 }, beside: false }, flat), null)
})

test('a route spends the least movement: round terrain that costs more to enter, and into it only to reach a square inside', () => {
  const field = testMap({
    id: 'field', legend: { '.': 'floor', ':': 'rubble' },
    rows: [
      '.......',
      '.:::::.',
      '.......',
    ],
  })
  const open = terrainOf(field, TEST_GRID)
  const cost = (to: Vec): number => entryCost(field, TEST_GRID, to, 0)
  const west = { x: 0, y: 1 }

  const across = routeTo(open, west, { cell: { x: 6, y: 1 }, beside: false }, cost)
  assert.ok(across, 'there is a way across')
  assert.equal(across.steps.filter(step => cost(step) > 1).length, 0, 'it walks round the rubble')
  assert.equal(across.cost, 6, 'six squares round, against eleven straight through')
  const straight = routeTo(open, west, { cell: { x: 6, y: 1 }, beside: false }, flat)
  assert.ok(straight?.steps.every(step => step.y === 1), 'the control: with every square at 1 it goes straight through')

  const into = routeTo(open, west, { cell: { x: 3, y: 1 }, beside: false }, cost)
  assert.ok(into, 'there is a way in')
  assert.deepEqual(into.steps.at(-1), { x: 3, y: 1 })
  assert.equal(into.steps.filter(step => cost(step) > 1).length, 1, 'only the square it is going to')
  assert.deepEqual([into.steps.length, into.cost], [3, 4], 'two squares along the clear side, then two to step in: three steps, four squares of movement')
})

test('a route beside a Large creature ends a square from its whole space, and a Large one\'s ends with its own space a square from theirs', () => {
  const open = terrainOf(testMap({ id: 'open', legend: { '.': 'floor' }, rows: ['........', '........', '........', '........', '........'] }), TEST_GRID)
  const ogre = { cell: { x: 4, y: 1 }, beside: true, space: { at: { x: 4, y: 1 }, size: 2 } }
  const up = routeTo(open, { x: 0, y: 2 }, ogre, flat)
  assert.deepEqual([up?.steps.at(-1), up?.cost], [{ x: 3, y: 2 }, 3], 'beside its west squares, not one of its own')
  const large = routeTo(open, { x: 0, y: 2 }, { cell: { x: 6, y: 2 }, beside: true }, flat, 2)
  assert.deepEqual(large?.steps.at(-1), { x: 4, y: 2 }, 'its space at 4 to 5 across, beside the square at 6, 2')
})
