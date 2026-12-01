import assert from 'node:assert/strict'
import { test } from 'node:test'
import { anchorAround, cellsOf, centerOf, covers, squaresApart } from '../src/utils/footprint.ts'

test('a space is its north-west square and those east and south of it, as many across as its size', () => {
  assert.deepEqual(cellsOf({ at: { x: 3, y: 4 }, size: 1 }), [{ x: 3, y: 4 }])
  assert.deepEqual(cellsOf({ at: { x: 3, y: 4 }, size: 2 }), [{ x: 3, y: 4 }, { x: 4, y: 4 }, { x: 3, y: 5 }, { x: 4, y: 5 }])
  assert.equal(cellsOf({ at: { x: 0, y: 0 }, size: 4 }).length, 16)
  const large = { at: { x: 3, y: 4 }, size: 2 }
  assert.deepEqual([covers(large, { x: 4, y: 5 }), covers(large, { x: 5, y: 5 }), covers(large, { x: 2, y: 4 })], [true, false, false])
  assert.deepEqual([centerOf({ at: { x: 3, y: 4 }, size: 1 }), centerOf(large)], [{ x: 3.5, y: 4.5 }, { x: 4, y: 5 }])
})

test('a space dragged lands centered under the pointer, and two spaces are as far apart as their nearest squares', () => {
  assert.deepEqual([anchorAround({ x: 3.7, y: 4.2 }, 1), anchorAround({ x: 4.1, y: 5.9 }, 2), anchorAround({ x: 4.6, y: 5.5 }, 3)], [
    { x: 3, y: 4 }, { x: 3, y: 5 }, { x: 3, y: 4 },
  ])
  const ogre = { at: { x: 2, y: 2 }, size: 2 }
  assert.equal(squaresApart(ogre, { at: { x: 4, y: 3 }, size: 1 }), 1, 'beside it')
  assert.equal(squaresApart(ogre, { at: { x: 5, y: 5 }, size: 1 }), 2)
  assert.equal(squaresApart(ogre, { at: { x: 3, y: 3 }, size: 1 }), 0, 'within it')
  assert.equal(squaresApart({ at: { x: 0, y: 0 }, size: 1 }, { at: { x: 4, y: 0 }, size: 1 }), 4, 'one square to another, as the grid counts them')
})

test('a space steps where each of its squares may, or squeezed where a space one square narrower may; entering costs its dearest square', async () => {
  const { terrainFor, spaceCost, fitsOn, standsOn } = await import('../src/utils/footprint.ts')
  const { testMap } = await import('../src/testing/maps.ts')
  const { terrainOf } = await import('../src/utils/map.ts')
  const { TEST_GRID } = await import('../src/testing/rules.ts')
  const map = testMap({ id: 'gap', legend: { '.': 'floor', '#': 'wall' }, rows: ['######', '#....#', '#.##.#', '#....#', '######'] })
  const terrain = terrainOf(map, TEST_GRID)
  assert.equal(terrainFor(terrain, map, 2, false).canStep({ x: 1, y: 1 }, { x: 2, y: 1 }), false, 'unsqueezed, the pillar blocks its south squares')
  assert.equal(terrainFor(terrain, map, 2, true).canStep({ x: 1, y: 1 }, { x: 2, y: 1 }), true, 'squeezed, its north squares pass the corridor')
  assert.equal(terrainFor(terrain, map, 1, false).canStep({ x: 1, y: 1 }, { x: 2, y: 1 }), true, 'one square passes')
  const pillared = testMap({ id: 'pillared', legend: { '.': 'floor', '#': 'wall' }, rows: ['#######', '#.....#', '#.....#', '#..#..#', '#.....#', '#######'] })
  assert.equal(terrainFor(terrainOf(pillared, TEST_GRID), pillared, 3, true).canStep({ x: 1, y: 1 }, { x: 2, y: 1 }), true, 'a Huge one squeezes past a pillar')
  assert.equal(terrainFor(terrain, map, 3, true).canStep({ x: 1, y: 1 }, { x: 2, y: 1 }), false, 'but not along a corridor one square wide')
  assert.deepEqual([fitsOn(map, { at: { x: 1, y: 1 }, size: 2 }), fitsOn(map, { at: { x: 3, y: 1 }, size: 2 })], [false, false])
  assert.deepEqual([standsOn(map, { at: { x: 2, y: 1 }, size: 2 }, true), standsOn(map, { at: { x: 2, y: 1 }, size: 2 }, false)], [true, false])
  const room = testMap({ id: 'room', legend: { '.': 'floor', '#': 'wall' }, rows: ['#####', '#...#', '#...#', '#...#', '#####'] })
  assert.equal(standsOn(room, { at: { x: 3, y: 1 }, size: 2 }, true), false, 'never half in a wall it could step clear of')
  assert.equal(terrainFor(terrainOf(room, TEST_GRID), room, 2, true).canStep({ x: 2, y: 1 }, { x: 3, y: 1 }), false)
  // Squeezed along the corridor north of the pillar, one square wide, it takes up the two squares along it; standing free, all four.
  const { takenOn, cellsOf: cells } = await import('../src/utils/footprint.ts')
  const squeezed = takenOn(map, { at: { x: 2, y: 1 }, size: 2 }, true)
  assert.deepEqual(squeezed, { at: { x: 2, y: 1 }, size: 2, width: 2, height: 1 })
  assert.deepEqual(cells(squeezed), [{ x: 2, y: 1 }, { x: 3, y: 1 }])
  assert.deepEqual(takenOn(room, { at: { x: 1, y: 1 }, size: 2 }, true), { at: { x: 1, y: 1 }, size: 2 })
  assert.deepEqual(takenOn(map, { at: { x: 2, y: 1 }, size: 2 }, false), { at: { x: 2, y: 1 }, size: 2 }, 'where nothing squeezes, its space')
  assert.equal(spaceCost(map, TEST_GRID, { at: { x: 1, y: 2 }, size: 1 }, () => 1), 1)
  const open = testMap({ id: 'open', legend: { '.': 'floor', ':': 'rubble' }, rows: ['....', '..:.', '....'] })
  assert.equal(spaceCost(open, TEST_GRID, { at: { x: 1, y: 1 }, size: 2 }, cell => (cell.x === 2 && cell.y === 1 ? 2 : 1)), 2, 'its dearest square')
  assert.equal(spaceCost(map, TEST_GRID, { at: { x: 2, y: 1 }, size: 2 }, () => 1), 2, 'squeezed, it is difficult')
  assert.equal(spaceCost(map, TEST_GRID, { at: { x: 2, y: 1 }, size: 2 }, () => 2), 2, 'and difficulty does not add up')
})
