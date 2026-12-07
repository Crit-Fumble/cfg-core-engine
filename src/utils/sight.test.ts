import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sees } from './sight.ts'
import { testMap } from '../testing/maps.ts'

const HALL = testMap({
  id: 'hall', legend: { '.': 'floor', '#': 'wall', 'o': 'pillar', ':': 'rubble' },
  rows: [
    '#########',
    '#...#...#',
    '#.o.....#',
    '#.......#',
    '#::.....#',
    '#########',
  ],
})

test('a square sees another along a line that crosses nothing that blocks; a wall or a pillar between hides it', () => {
  assert.equal(sees(HALL, { at: { x: 1, y: 1 }, size: 1 }, { x: 7, y: 3 }), true)
  assert.equal(sees(HALL, { at: { x: 3, y: 1 }, size: 1 }, { x: 5, y: 1 }), false, 'the wall between')
  assert.equal(sees(HALL, { at: { x: 1, y: 2 }, size: 1 }, { x: 3, y: 2 }), false, 'the pillar between')
  assert.equal(sees(HALL, { at: { x: 1, y: 4 }, size: 1 }, { x: 6, y: 4 }), true, 'rubble hides nothing')
  assert.equal(sees(HALL, { at: { x: 2, y: 1 }, size: 1 }, { x: 2, y: 1 }), true, 'its own square')
  assert.equal(sees(HALL, { at: { x: 3, y: 1 }, size: 1 }, { x: 4, y: 1 }), true, 'a square never hides itself: the wall is seen')
  assert.equal(sees(HALL, { at: { x: 1, y: 1 }, size: 1 }, { x: 7, y: 3 }), sees(HALL, { at: { x: 7, y: 3 }, size: 1 }, { x: 1, y: 1 }), 'both ways alike')
})

test('a Large creature sees from the middle of its space, round a pillar its north-west square stands behind', () => {
  const rows = ['#######', '#.....#', '#.o...#', '#.....#', '#.....#', '#######']
  const room = testMap({ id: 'room', legend: { '.': 'floor', 'o': 'pillar', '#': 'wall' }, rows })
  // Its space from 2, 3: from the middle of its north-west square the pillar at 2, 2 hides 3, 1; from the middle of its space, 3, 4, it does not.
  assert.equal(sees(room, { at: { x: 2, y: 3 }, size: 1 }, { x: 3, y: 1 }), false, 'the control: one square across')
  assert.equal(sees(room, { at: { x: 2, y: 3 }, size: 2 }, { x: 3, y: 1 }), true)
  assert.equal(sees(room, { at: { x: 2, y: 3 }, size: 2 }, { x: 3, y: 4 }), true, 'its own squares never hide what is in them')
})
