import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TILES_ACROSS } from '../src/constants/scale.ts'
import { OUTSIDE_SCENE } from '../src/constants/space.ts'
import { boxOf, superTilesOf, inProvincialTile, PROVINCIAL_MEGA_TILES } from '../src/utils/space.ts'

test('a Provincial Tile, a mile across, holds the 72 Mega Tiles wholly inside it, in columns of 4, 6, 8, 8, 10, 10, 8, 8, 6, 4', () => {
  assert.equal(PROVINCIAL_MEGA_TILES.length, 72)
  const columns = Array.from({ length: TILES_ACROSS }, (_, x) => PROVINCIAL_MEGA_TILES.filter(each => each.x === x).length)
  assert.deepEqual(columns, [4, 6, 8, 8, 10, 10, 8, 8, 6, 4])
  const rows = Array.from({ length: TILES_ACROSS }, (_, y) => PROVINCIAL_MEGA_TILES.filter(each => each.y === y).length)
  assert.deepEqual(rows, [2, 6, 8, 10, 10, 10, 10, 8, 6, 2], 'the hex points north and south, so the middle rows are whole')
})

test('the Provincial Tile\'s shape mirrors east to west and north to south, and no column has a gap', () => {
  const last = TILES_ACROSS - 1
  for (const { x, y } of PROVINCIAL_MEGA_TILES) {
    assert.ok(inProvincialTile({ x: last - x, y }), `mirrored east to west: ${x},${y}`)
    assert.ok(inProvincialTile({ x, y: last - y }), `mirrored north to south: ${x},${y}`)
  }
  for (let x = 0; x < TILES_ACROSS; x++) {
    const ys = PROVINCIAL_MEGA_TILES.filter(each => each.x === x).map(each => each.y)
    assert.equal(Math.max(...ys) - Math.min(...ys) + 1, ys.length, `column ${x} has no gap`)
  }
  assert.equal(inProvincialTile({ x: 0, y: 0 }), false, 'the block\'s corners stick out of the hex')
  assert.equal(inProvincialTile({ x: 4, y: 0 }), true)
  assert.equal(inProvincialTile({ x: 10, y: 5 }), false, 'nor is anything outside the block')
})

test('a scene\'s rows hold each Super Tile none of whose cells is OUTSIDE_SCENE, and one only partly held is named', () => {
  const full = '.'.repeat(TILES_ACROSS)
  const none = OUTSIDE_SCENE.repeat(TILES_ACROSS)
  const lShape = [...Array(TILES_ACROSS).fill(full + none), ...Array(TILES_ACROSS).fill(full + full)]
  assert.deepEqual(superTilesOf(lShape), { held: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] })
  const broken = [...lShape]
  broken[3] = full + '.' + none.slice(1)
  assert.deepEqual(superTilesOf(broken), { partly: { x: 1, y: 0 } })
  assert.deepEqual(boxOf([{ x: 3, y: 4 }, { x: 5, y: 4 }, { x: 4, y: 6 }]), { at: { x: 3, y: 4 }, wide: 3, long: 3 })
})
