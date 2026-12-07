import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cellMiddle, cellsApart, facingOfCellStep, hexesApart, hexesBeside, hexesToward } from './cells.ts'
import { flood } from './grid.ts'
import { terrainOf } from './map.ts'
import { testMap } from '../testing/maps.ts'
import { TEST_GRID } from '../testing/rules.ts'

const HEX = { type: 'hex' as const, distance: 1, units: 'mi' as const }
const SQUARE = { type: 'square' as const, distance: 5, units: 'ft' as const }

test('hexes in rows pointing north and south: six beside each, an odd row shoved half a hex east', () => {
  assert.deepEqual(hexesBeside({ x: 2, y: 2 }), [{ x: 3, y: 2 }, { x: 1, y: 2 }, { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 3 }, { x: 2, y: 3 }])
  assert.deepEqual(hexesBeside({ x: 2, y: 1 }), [{ x: 3, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 2, y: 2 }, { x: 3, y: 2 }])
  for (const beside of hexesBeside({ x: 2, y: 1 })) assert.equal(hexesApart({ x: 2, y: 1 }, beside), 1)
  const origin = { x: 0, y: 0 }
  assert.deepEqual([hexesApart(origin, { x: 3, y: 0 }), hexesApart(origin, { x: 0, y: 4 }), hexesApart(origin, { x: 2, y: 4 })], [3, 4, 4])
  const corner = { x: 3, y: 3 }
  assert.deepEqual([cellsApart(SQUARE, origin, corner), cellsApart(HEX, origin, corner)], [3, 5], 'a square\'s diagonal is one; a hex\'s is not')
  assert.deepEqual(cellMiddle(HEX, { x: 1, y: 1 }), { x: 1.5, y: Math.sqrt(3) / 2 })
})

test('a step on hexes faces the nearest of the eight ways: east, west, and the four between north or south and them', () => {
  const from = { x: 2, y: 2 }
  assert.deepEqual(hexesBeside(from).map(to => facingOfCellStep(HEX, from, to)), [2, 6, 7, 1, 5, 3])
  assert.equal(facingOfCellStep(HEX, from, { x: 2, y: 4 }), null, 'not beside it')
  assert.equal(facingOfCellStep(SQUARE, from, { x: 2, y: 1 }), 0)
})

test('on a hex map one steps only to the six hexes beside, and a flood counts hexes', () => {
  const map = { ...testMap({ id: 'moor', legend: { '.': 'floor' }, rows: ['.....', '.....', '.....', '.....'] }), grid: HEX }
  const terrain = terrainOf(map, TEST_GRID)
  assert.equal(terrain.hex, true)
  const from = { x: 2, y: 2 }
  assert.deepEqual([terrain.canStep(from, { x: 2, y: 1 }), terrain.canStep(from, { x: 3, y: 1 })], [true, false], 'an even row\'s north-east is its own column')
  const reached = flood(terrain, { x: 0, y: 0 }, 10, () => 1)
  assert.equal(reached.get('4,3')?.cost, hexesApart({ x: 0, y: 0 }, { x: 4, y: 3 }))
})

test('walking one of the eight ways on hexes goes to the hex beside nearest it, then the next nearest', () => {
  assert.deepEqual(hexesToward({ x: 2, y: 2 }, 2), [{ x: 3, y: 2 }, { x: 2, y: 1 }], 'east, then north-east')
  assert.deepEqual(hexesToward({ x: 2, y: 2 }, 0).sort((a, b) => a.x - b.x), [{ x: 1, y: 1 }, { x: 2, y: 1 }], 'north: north-west and north-east')
  assert.deepEqual(hexesToward({ x: 2, y: 1 }, 3)[0], { x: 3, y: 2 }, 'south-east of an odd-row hex')
})
