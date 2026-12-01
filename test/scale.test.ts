import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TILES_ACROSS, FEET_PER_MILE, SCALES, SCALE_ORDER } from '../src/constants/scale.ts'
import { cellFeet, distanceText, gridOf, lengthText, onLayout, scaleOf, travelMiles } from '../src/utils/scale.ts'

test('the six scales are squares of 5, 50 and 500 feet, then provincialTiles of 1, 6 and 60 miles of 5,280 feet', () => {
  const rows = SCALE_ORDER.map(id => [id, SCALES[id].grid, SCALES[id].feetPerCell])
  assert.deepEqual(rows, [
    ['personal', 'square', 5],
    ['super', 'square', 50],
    ['mega', 'square', 500],
    ['provincial', 'hex', 5280],
    ['national', 'hex', 31_680],
    ['continental', 'hex', 316_800],
  ])
})

test('a tile of 10 tiles across at one square scale is a tile of the next, and a Provincial Tile is a mile of 5,280 feet', () => {
  assert.equal(TILES_ACROSS, 10)
  const steps = SCALE_ORDER.slice(0, 3).map(id => SCALES[id].feetPerCell)
  for (let index = 1; index < steps.length; index++) assert.equal(steps[index], steps[index - 1]! * TILES_ACROSS)
  assert.equal(FEET_PER_MILE, 5280)
  assert.equal(SCALES.provincial.feetPerCell, FEET_PER_MILE)
})

test('the order lists every scale once, each cell larger than the one before', () => {
  assert.deepEqual([...SCALE_ORDER].sort(), Object.keys(SCALES).sort())
  const feet = SCALE_ORDER.map(id => SCALES[id].feetPerCell)
  assert.deepEqual(feet, [...feet].sort((a, b) => a - b))
  assert.equal(new Set(feet).size, feet.length)
})

test('each scale is filed under its own id', () => {
  for (const id of SCALE_ORDER) assert.equal(SCALES[id].id, id)
})

test('a distance reads in cells and in feet, and in miles from a mile up', () => {
  assert.equal(distanceText(1, gridOf(SCALES.personal)), '1 square, 5 ft')
  assert.equal(distanceText(6, gridOf(SCALES.personal)), '6 squares, 30 ft')
  assert.equal(distanceText(3, gridOf(SCALES.super)), '3 squares, 150 ft')
  assert.equal(distanceText(11, gridOf(SCALES.mega)), '11 squares, 1 mi')
  assert.deepEqual([lengthText(9, gridOf(SCALES.personal)), lengthText(11, gridOf(SCALES.mega))], ['45 ft', '1 mi'],
    'a length alone, as a token\'s ruler says its cost')
  assert.equal(distanceText(13, gridOf(SCALES.mega)), '13 squares, 1.2 mi')
  assert.equal(distanceText(2, gridOf(SCALES.national)), '2 hexes, 12 mi')
})

test('a scene\'s grid is any shape and size; a scale\'s grid is one of them, and only 5-foot squares lie on the layout', () => {
  const league = { type: 'hex' as const, distance: 3, units: 'mi' as const }
  assert.deepEqual([cellFeet(league), travelMiles(league), scaleOf(league), onLayout(league)], [15_840, 3, null, false])
  assert.deepEqual(gridOf(SCALES.provincial), { type: 'hex', distance: 1, units: 'mi' })
  assert.deepEqual([scaleOf(gridOf(SCALES.national)), onLayout(gridOf(SCALES.personal)), travelMiles(gridOf(SCALES.mega))], ['national', true, null])
})
