import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FACING_NAMES } from '../src/constants/grid.ts'
import { facingNear, facingOfStep, headingOf, isFacing, stepOf, turned } from '../src/utils/facing.ts'

const QUARTER_TURN = Math.PI / 2

test('the eight facings run clockwise from north, and each steps one cell its own way', () => {
  assert.deepEqual(stepOf(0), { x: 0, y: -1 }, 'north is up the map')
  assert.deepEqual(stepOf(2), { x: 1, y: 0 }, 'east')
  assert.deepEqual(stepOf(4), { x: 0, y: 1 }, 'south')
  assert.deepEqual(stepOf(6), { x: -1, y: 0 }, 'west')
  assert.deepEqual(stepOf(3), { x: 1, y: 1 }, 'south-east')
  assert.deepEqual([FACING_NAMES[0], FACING_NAMES[3], FACING_NAMES[6]], ['north', 'south-east', 'west'])
})

test('a step\'s facing is the one that steps that way, and anything else is no step', () => {
  for (const facing of [0, 1, 2, 3, 4, 5, 6, 7] as const) {
    const step = stepOf(facing)
    assert.equal(facingOfStep({ x: 5, y: 5 }, { x: 5 + step.x, y: 5 + step.y }), facing)
  }
  assert.equal(facingOfStep({ x: 5, y: 5 }, { x: 5, y: 5 }), null, 'standing still')
  assert.equal(facingOfStep({ x: 5, y: 5 }, { x: 7, y: 5 }), null, 'two cells away')
})

test('turning wraps round the compass both ways', () => {
  assert.equal(turned(0, 2), 2)
  assert.equal(turned(6, 3), 1)
  assert.equal(turned(1, -3), 6)
  assert.equal(turned(4, 16), 4)
})

test('a heading rounds to the nearest facing, and a facing gives its heading back', () => {
  assert.equal(facingNear(0), 0)
  assert.equal(facingNear(QUARTER_TURN), 2)
  assert.equal(facingNear(0.3), 0, 'a little east of north is north')
  assert.equal(facingNear(2 * Math.PI - 0.1), 0, 'just short of a full turn is north again')
  assert.equal(facingNear(-QUARTER_TURN), 6, 'a quarter turn the other way is west')
  assert.equal(headingOf(2), QUARTER_TURN)
})

test('only whole numbers from 0 to 7 are facings', () => {
  assert.equal(isFacing(0), true)
  assert.equal(isFacing(7), true)
  for (const not of [8, -1, 1.5, '2', null, undefined]) assert.equal(isFacing(not), false, String(not))
})
