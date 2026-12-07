import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clutterAt, drawnAt, entryCost, isCrowded, isOpen, mapSize, terrainOf, thingsAt, tilesAt } from './map.ts'
import type { GameMap } from '../types/map/map.ts'
import { TEST_TILES, testMap } from '../testing/maps.ts'
import { TEST_GRID } from '../testing/rules.ts'

const MAP = testMap({
  id: 'nook', legend: { '.': 'floor', '#': 'wall', 'o': 'pillar', ':': 'rubble' },
  rows: [
    '####',
    '#.:#',
    '#.o#',
    '####',
  ],
})

test('a cell is the map\'s ground with what its character places on it, and nothing at all off the map', () => {
  const names = (x: number, y: number): string[] | null => tilesAt(MAP, { x, y })?.map(tile => tile.name) ?? null
  assert.deepEqual(mapSize(MAP), { width: 4, height: 4 })
  assert.deepEqual(names(1, 1), ['Floor'])
  assert.deepEqual(names(2, 2), ['Floor', 'Pillar'])
  assert.deepEqual(names(0, 0), ['Floor', 'Wall'])
  assert.equal(names(4, 1), null)
  assert.equal(names(1, -1), null)
  assert.equal(isOpen(MAP, { x: 1, y: 1 }), true)
  assert.equal(isOpen(MAP, { x: 2, y: 2 }), false, 'a pillar is not open')
  assert.equal(isOpen(MAP, { x: 2, y: 1 }), true, 'rubble can be stood on')
  assert.equal(isOpen(MAP, { x: 9, y: 9 }), false)
})

test('unbuilt rock blocks and is not drawn, ground and all, as nothing off the map is', () => {
  const dug = testMap({ id: 'dug', legend: { '#': 'wall', '.': 'floor', '*': 'rock' }, rows: ['*#', '#.'] })
  assert.equal(isOpen(dug, { x: 0, y: 0 }), false)
  assert.deepEqual(
    [drawnAt(dug, { x: 0, y: 0 }), drawnAt(dug, { x: 1, y: 0 }), drawnAt(dug, { x: 1, y: 1 }), drawnAt(dug, { x: 2, y: 0 })],
    [false, true, true, false],
  )
})

test('every tile in a cell counts: the ground\'s terrain, and anything placed on it that blocks or slows', () => {
  const field: GameMap = {
    ...MAP, ground: 'rubble',
    legend: { '.': [], 'o': [{ tile: 'floor' }, { tile: 'pillar', turn: 90 }] },
    rows: ['.o'],
    tiles: TEST_TILES,
  }
  assert.equal(entryCost(field, TEST_GRID, { x: 0, y: 0 }, 0), 2, 'a ground of rubble makes the cell difficult')
  assert.equal(isOpen(field, { x: 1, y: 0 }), false, 'a pillar blocks, whatever lies under it')
  assert.deepEqual(tilesAt(field, { x: 1, y: 0 })?.map(tile => tile.name), ['Rubble', 'Floor', 'Pillar'])
})

test('a step is between open cells, and a diagonal one cuts a corner only under rules that allow it', () => {
  const terrain = terrainOf(MAP, TEST_GRID)
  assert.equal(terrain.canStep({ x: 1, y: 1 }, { x: 2, y: 1 }), true)
  assert.equal(terrain.canStep({ x: 1, y: 1 }, { x: 1, y: 0 }), false, 'into a wall')
  assert.equal(terrain.canStep({ x: 2, y: 1 }, { x: 2, y: 2 }), false, 'into a pillar')
  assert.equal(terrain.canStep({ x: 1, y: 2 }, { x: 2, y: 1 }), false, 'across the pillar\'s corner')
  assert.equal(terrain.canStep({ x: 1, y: 1 }, { x: 1, y: 5 }), false, 'off the map')

  const cutting = terrainOf(MAP, { ...TEST_GRID, cutsCorners: true })
  assert.equal(cutting.canStep({ x: 1, y: 2 }, { x: 2, y: 1 }), true, 'the same diagonal, under a system that lets it pass the corner')
  assert.equal(cutting.canStep({ x: 2, y: 1 }, { x: 2, y: 2 }), false, 'and still never into the pillar itself')
})

test('entering a cell costs what the game system says: more for difficult terrain or a crowd, and never both added up', () => {
  const floor = { x: 1, y: 1 }
  const rubble = { x: 2, y: 1 }
  assert.equal(entryCost(MAP, TEST_GRID, floor, 0), 1)
  assert.equal(entryCost(MAP, TEST_GRID, rubble, 0), 2, 'rubble, under rules that make it difficult')
  assert.equal(entryCost(MAP, { ...TEST_GRID, difficultTerrain: [] }, rubble, 0), 1, 'the same rubble, under rules that say nothing of it')
  assert.equal(entryCost(MAP, { ...TEST_GRID, difficultCost: 3 }, rubble, 0), 3, 'and under rules that price it differently')

  assert.equal(entryCost(MAP, TEST_GRID, floor, 3), 1, 'three already there is not a crowd')
  assert.equal(entryCost(MAP, TEST_GRID, floor, 4), 2, 'four is')
  assert.equal(entryCost(MAP, TEST_GRID, rubble, 6), 2, 'a crowd on rubble is still only difficult')
})

test('a crowd is counted on the scales the system names, and nowhere else', () => {
  const floor = { x: 1, y: 1 }
  assert.equal(isCrowded(MAP, TEST_GRID, floor, 4), true)
  assert.equal(isCrowded(MAP, TEST_GRID, floor, 3), false)
  assert.equal(isCrowded({ ...MAP, grid: { type: 'square', distance: 50, units: 'ft' } }, TEST_GRID, floor, 40), false,
    'on a larger scale any number share a cell')
  assert.equal(isCrowded(MAP, { ...TEST_GRID, crowdedAt: {} }, floor, 40), false, 'and under rules with no crowding, on every scale')
  assert.equal(isCrowded(MAP, TEST_GRID, floor, 2, 2), false, 'two places taken leave room for one taking two')
  assert.equal(isCrowded(MAP, TEST_GRID, floor, 2, 4), true, 'but not for one that takes the whole square')
})

test('things placed freely count in the cell they stand in: their places crowd it, two make it difficult, four fill it', () => {
  const tiles = {
    ...TEST_TILES,
    pot: { name: 'Pot', places: 1 },
    table: { name: 'Table', places: 2, terrain: 'low-furniture' },
    statue: { name: 'Statue', places: 4 },
  }
  const hall: GameMap = {
    ...testMap({ id: 'hall', legend: { '.': 'floor' }, rows: ['....'] }),
    tiles,
    things: [
      { tile: 'pot', x: 0.2, y: 0.7 }, { tile: 'table', x: 1.5, y: 0.5 }, { tile: 'pot', x: 2.1, y: 0.1 }, { tile: 'pot', x: 2.9, y: 0.9 },
      { tile: 'statue', x: 3.5, y: 0.5 },
    ],
  }
  const at = (x: number) => ({ x, y: 0 })
  assert.deepEqual(thingsAt(hall, at(2)).length, 2, 'both pots in the third square, wherever in it they stand')
  assert.deepEqual([0, 1, 2, 3].map(x => clutterAt(hall, at(x))), [1, 2, 2, 4])
  assert.equal(entryCost(hall, TEST_GRID, at(0), 0), 1, 'one place taken slows nobody')
  assert.equal(entryCost(hall, TEST_GRID, at(2), 0), 2, 'two places taken make it difficult')
  assert.equal(isCrowded(hall, TEST_GRID, at(0), 2), false)
  assert.equal(isCrowded(hall, TEST_GRID, at(0), 3), true, 'three creatures and a pot fill the four places')
  assert.equal(isOpen(hall, at(3)), false, 'a statue takes all four: nothing enters')
  assert.deepEqual(tilesAt(hall, at(1))?.map(tile => tile.name), ['Floor', 'Table'], 'a thing\'s terrain counts in its cell')
})
