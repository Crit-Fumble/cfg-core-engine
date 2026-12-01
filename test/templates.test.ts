import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MeasuredTemplate } from '../src/models/templates.ts'
import { templateSquares } from '../src/utils/templates.ts'

const template = (more: Partial<MeasuredTemplate>): MeasuredTemplate => ({
  id: 'template-1', t: 'circle', x: 0, y: 0, distance: 5, direction: 0, author: 'ada', ...more,
})
const keys = (squares: { x: number; y: number }[]): string[] => squares.map(({ x, y }) => `${x},${y}`).sort()

test('a template covers the squares whose middles lie in its shape, as Foundry highlights them', () => {
  const circle = keys(templateSquares(template({ x: 2.5, y: 2.5 }), 6, 6))
  assert.deepEqual(circle, ['1,2', '2,1', '2,2', '2,3', '3,2'], 'a circle of 5 feet: its square and the four beside it')
  const ray = keys(templateSquares(template({ t: 'ray', x: 0, y: 0.5, distance: 30 }), 10, 3))
  assert.deepEqual(ray, ['0,0', '1,0', '2,0', '3,0', '4,0', '5,0'], 'a ray 30 feet east')
  const cone = keys(templateSquares(template({ t: 'cone', x: 0, y: 2.5, distance: 15 }), 10, 5))
  assert.deepEqual(cone, ['0,2', '1,2', '2,1', '2,2', '2,3'], 'a cone 15 feet east, as wide at its end as it is long')
  const rect = keys(templateSquares(template({ t: 'rect', x: 1, y: 1, distance: Math.hypot(2, 2) * 5, direction: 45 }), 6, 6))
  assert.deepEqual(rect, ['1,1', '1,2', '2,1', '2,2'], 'a rectangle from its corner to the far one')
  const away = templateSquares(template({ t: 'ray', x: 0, y: 0.5, distance: 30, direction: 180 }), 10, 3)
  assert.deepEqual(away, [], 'one pointing off the level covers none of it')
})
