import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hexCenter, hexCorners, hexDistance, hexKey, hexNeighbors, insideHex } from '../src/utils/hex.ts'

test('a hex has six neighbors, each a step away and each touching it', () => {
  const home = { q: 2, r: -1 }
  const around = hexNeighbors(home)
  assert.equal(new Set(around.map(hexKey)).size, 6)
  for (const next of around) {
    assert.equal(hexDistance(home, next), 1)
    const [a, b] = [hexCenter(home, 10), hexCenter(next, 10)]
    assert.ok(Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - 10) < 1e-9, 'neighbors\' middles are a hex\'s width apart')
  }
  assert.equal(hexDistance({ q: 0, r: 0 }, { q: 3, r: -1 }), 3)
})

test('a hex points north and south: its east and west sides are flat, as wide apart as the hex', () => {
  const corners = hexCorners({ x: 0, y: 0 }, 10)
  assert.ok(Math.abs(corners[0]!.x) < 1e-9 && corners[0]!.y < 0, 'the first corner is the north point')
  assert.ok(Math.abs(corners[3]!.x) < 1e-9 && corners[3]!.y > 0, 'the fourth is the south point')
  assert.ok(Math.abs(corners[1]!.x - 5) < 1e-9 && Math.abs(corners[2]!.x - 5) < 1e-9, 'the east side runs north to south')
  assert.ok(insideHex({ x: 5, y: 0 }, 10), 'the middle of the east side is on its edge')
  assert.equal(insideHex({ x: 5.01, y: 0 }, 10), false)
  assert.ok(insideHex({ x: 0, y: 5.77 }, 10) && !insideHex({ x: 0, y: 5.78 }, 10), 'the north and south points are 10/√3 from the middle')
})
