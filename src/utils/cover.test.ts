import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coverFrom, coverOf, OPEN } from './cover.ts'
import { testMap } from '../testing/maps.ts'
import type { Vec } from '../types/grid.ts'

/** One square's space. */
const one = (at: Vec) => ({ at, size: 1 })

/** A room with a pillar of wall in it, at square 4, 2. */
const ROOM = testMap({
  id: 'room', legend: { '.': 'floor', '#': 'wall' },
  rows: ['#########', '#.......#', '#...#...#', '#.......#', '#.......#', '#########'],
})

test('a square in the open has no cover; one straight behind a wall is cut off whole, from that side only', () => {
  assert.deepEqual(coverFrom(ROOM, one({ x: 1, y: 1 }), one({ x: 7, y: 1 }), []), OPEN)
  assert.deepEqual(coverFrom(ROOM, one({ x: 2, y: 2 }), one({ x: 6, y: 2 }), []), { blocked: 1, bodies: 0 }, 'the wall between')
  assert.deepEqual(coverFrom(ROOM, one({ x: 7, y: 2 }), one({ x: 6, y: 2 }), []), OPEN, 'from the other side, the wall is behind it')
})

test('a wall\'s edge cuts off a share of the lines, by the way they come', () => {
  assert.deepEqual(coverFrom(ROOM, one({ x: 2, y: 3 }), one({ x: 6, y: 2 }), []), { blocked: 0.375, bodies: 0 }, 'past its corner, under half')
  assert.deepEqual(coverFrom(ROOM, one({ x: 3, y: 1 }), one({ x: 5, y: 3 }), []), { blocked: 1, bodies: 0 }, 'across it, corner to corner')
})

test('a creature between cuts off what its body stands in the way of, told apart from what blocks; one attacking looks from where it sees best', () => {
  const [from, to] = [one({ x: 1, y: 3 }), one({ x: 5, y: 3 })]
  assert.deepEqual(coverFrom(ROOM, from, to, [one({ x: 3, y: 3 })]), { blocked: 0, bodies: 0.75 }, 'squarely between')
  assert.deepEqual(coverOf(ROOM, { x: 1.5, y: 3.5 }, to, [one({ x: 3, y: 3 })]), { blocked: 0, bodies: 1 }, 'from the middle of the square alone, more')
  assert.deepEqual(coverFrom(ROOM, from, to, [one({ x: 2, y: 3 })]), { blocked: 0, bodies: 0.3125 }, 'beside the one attacking, it looks past')
  assert.deepEqual(coverFrom(ROOM, from, one({ x: 5, y: 4 }), [one({ x: 3, y: 3 })]), OPEN, 'off to the side of the lines')
  assert.deepEqual(coverFrom(ROOM, from, to, [from, to]), OPEN, 'those at either end are never between')
})

test('a Large creature half behind a wall has the cover of its whole space: the share of lines to each of its squares cut off', () => {
  // Its space from 5, 2: its north squares straight east of the pillar at 4, 2 from one at 2, 2, its south squares in the open.
  const large = { at: { x: 5, y: 2 }, size: 2 }
  assert.deepEqual(coverFrom(ROOM, one({ x: 2, y: 2 }), large, []), { blocked: 0.5625, bodies: 0 }, 'cut off over half its points')
  assert.deepEqual(coverFrom(ROOM, one({ x: 2, y: 2 }), one({ x: 6, y: 2 }), []), { blocked: 1, bodies: 0 }, 'the control: one square of it alone, whole')
})
