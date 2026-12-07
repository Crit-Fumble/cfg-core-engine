import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Terrain, Vec } from '../types/grid.ts'
import { flood, key, nearestFree, squares, trace } from './grid.ts'

/** An open field of squares with solid walls around it: `walls` are squares nothing can enter, and so nothing sees through. */
function field(width = 20, height = 20, walls: Vec[] = []): Terrain {
  const solid = new Set(walls.map(key))
  const open = (v: Vec) => v.x >= 0 && v.y >= 0 && v.x < width && v.y < height && !solid.has(key(v))
  return {
    width, height,
    canStep: (from, to) => {
      if (!open(from) || !open(to)) return false
      const diagonal = from.x !== to.x && from.y !== to.y
      return !diagonal || (open({ x: to.x, y: from.y }) && open({ x: from.x, y: to.y }))
    },
  }
}

test('distance counts a diagonal as one square', () => {
  assert.equal(squares({ x: 0, y: 0 }, { x: 3, y: 2 }), 3)
  assert.equal(squares({ x: 4, y: 4 }, { x: 4, y: 4 }), 0)
})

test('a flood reaches every square within budget, goes around walls and never cuts a corner', () => {
  const open = flood(field(9, 9), { x: 4, y: 4 }, 2, () => 1)
  assert.equal(open.size, 25, 'two squares in every direction, the start included')

  const walled = field(5, 5, [{ x: 1, y: 0 }, { x: 1, y: 1 }])
  const reached = flood(walled, { x: 0, y: 0 }, 10, () => 1)
  assert.equal(reached.get(key({ x: 2, y: 0 }))?.cost, 6, 'down, around the wall and back up: straight through would be 2')
  assert.deepEqual(trace(reached, { x: 1, y: 2 }).map(key), ['0,1', '0,2', '1,2'], 'the wall at 1,1 is not cut across from 0,1')
})

test('a diagonal step is refused when either square beside it is a wall', () => {
  const terrain = field(4, 4, [{ x: 1, y: 0 }])
  assert.equal(terrain.canStep({ x: 0, y: 0 }, { x: 1, y: 1 }), false)
  assert.equal(terrain.canStep({ x: 0, y: 1 }, { x: 1, y: 2 }), true, 'the control: an open diagonal')
})

test('the nearest free square is found by walking outward, and none is found inside a sealed room', () => {
  const terrain = field(6, 6)
  const taken = new Set(['2,2', '3,2', '2,3'])
  assert.deepEqual(nearestFree(terrain, { x: 2, y: 2 }, at => !taken.has(key(at))), { x: 2, y: 1 })
  const sealed = field(3, 3, [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }])
  assert.equal(nearestFree(sealed, { x: 0, y: 0 }, at => at.x === 2), null)
})
