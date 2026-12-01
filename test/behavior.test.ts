import assert from 'node:assert/strict'
import { test } from 'node:test'
import { terrainOf } from '../src/utils/map.ts'
import { testMap } from '../src/testing/maps.ts'
import { TEST_GRID } from '../src/testing/rules.ts'
import { arrived, nextStep } from '../src/world/behavior.ts'

const FIELD = terrainOf(testMap({
  id: 'field', legend: { '.': 'floor', '#': 'wall' },
  rows: [
    '#######',
    '#.....#',
    '#.....#',
    '#..#..#',
    '#.....#',
    '#######',
  ],
}), TEST_GRID)
const anywhere = (): boolean => true

test('walking up to someone, a creature takes the first step of the shortest way, and stops beside them', () => {
  const toward = { toward: { x: 5, y: 1 }, within: 1 }
  assert.deepEqual(nextStep(FIELD, { x: 1, y: 1 }, toward, anywhere), { x: 2, y: 1 })
  assert.deepEqual(nextStep(FIELD, { x: 2, y: 4 }, toward, anywhere), { x: 2, y: 3 }, 'round the wall, the shortest way, north first on a tie')
  assert.equal(arrived({ x: 4, y: 2 }, toward), true, 'beside them is there')
  assert.equal(nextStep(FIELD, { x: 4, y: 2 }, toward, anywhere), null)
})

test('a creature goes round a wall to get home, never through it or where `free` says no, and waits when there is no way', () => {
  const home = { toward: { x: 4, y: 3 }, within: 0 }
  const first = nextStep(FIELD, { x: 2, y: 3 }, home, anywhere)
  assert.deepEqual(first, { x: 2, y: 2 }, 'north, to go round the wall')
  assert.equal(nextStep(FIELD, { x: 1, y: 1 }, { toward: { x: 3, y: 1 }, within: 0 }, at => at.x < 2), null, 'no way through squares that are not free')
})

test('keeping away, a creature steps to where it is furthest, and stops once far enough', () => {
  const away = { awayFrom: { x: 1, y: 1 }, farEnough: 3 }
  assert.deepEqual(nextStep(FIELD, { x: 2, y: 2 }, away, anywhere), { x: 3, y: 2 })
  assert.equal(arrived({ x: 4, y: 1 }, away), true)
})

test('a Large creature walks up to another\'s space and stops beside it, its own space a square from theirs, as the grid counts it', () => {
  // An ogre's space, 2 by 2, walking up to one standing at 5, 4: the first step east, then beside them at 3, 3, its south-east square at 4, 4.
  const toward = { toward: { x: 5, y: 4 }, within: 1, around: { at: { x: 5, y: 4 }, size: 1 } }
  const open = terrainOf(testMap({ id: 'open', legend: { '.': 'floor' }, rows: ['.......', '.......', '.......', '.......', '.......', '.......'] }), TEST_GRID)
  assert.equal(arrived({ x: 3, y: 3 }, toward, 2), true, 'its south-east square beside them is there')
  assert.equal(arrived({ x: 3, y: 3 }, toward), false, 'the control: one square across, at 3, 3, is two squares off')
  assert.equal(nextStep(open, { x: 3, y: 3 }, toward, anywhere, 2), null)
  assert.deepEqual(nextStep(open, { x: 1, y: 3 }, toward, anywhere, 2), { x: 2, y: 3 })
  // Toward a Large one, its space 2 by 2 at 4, 1: one square across is beside it at 3, 2, west of its north-west square's row below.
  assert.equal(arrived({ x: 3, y: 2 }, { toward: { x: 4, y: 1 }, within: 1, around: { at: { x: 4, y: 1 }, size: 2 } }), true)
  const fled = { awayFrom: { x: 4, y: 1 }, farEnough: 2, around: { at: { x: 4, y: 1 }, size: 2 } }
  assert.equal(arrived({ x: 3, y: 2 }, fled), false, 'nor far enough away from it')
})
