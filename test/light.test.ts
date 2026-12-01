import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BRIGHT, DARK, DIM, facingOfRotation, lightOf, NO_SENSES, packPoints, rotationOfFacing, seenBy, sightOf, unpackPoints } from '../src/utils/light.ts'
import { ALL_POINTS } from '../src/utils/sight.ts'
import { testMap } from '../src/testing/maps.ts'

/** A dark cellar, a wall down its middle with a gap at its foot: five squares west of the wall, four east. */
const CELLAR = {
  ...testMap({ id: 'cellar', legend: { '.': 'floor', '#': 'wall' }, rows: ['.....#....', '.....#....', '.....#....', '..........'] }),
  light: 'dark' as const,
}
const at = (grid: Uint8Array, x: number, y: number): number => grid[y * 10 + x]!

test('a light sheds Bright Light out to its bright reach and Dim Light beyond, counted as the grid counts, and a wall stops it', () => {
  const lit = lightOf({ ...CELLAR, lights: [{ id: 'torch', x: 1, y: 1, bright: 10, dim: 20 }] }, [], 5)
  assert.deepEqual(
    [at(lit, 1, 1), at(lit, 3, 1), at(lit, 4, 1), at(lit, 6, 1)], [BRIGHT, BRIGHT, DIM, DARK],
    'two squares bright, two more dim, none past the wall',
  )
  assert.equal(at(lit, 3, 3), BRIGHT, 'two squares off on the diagonal are 10 feet away, as on the straight')
  const carried = lightOf(CELLAR, [{ at: { x: 8, y: 0 }, bright: 1, dim: 1 }], 5)
  assert.deepEqual([at(carried, 8, 0), at(carried, 9, 1), at(carried, 8, 2), at(carried, 4, 0)], [BRIGHT, BRIGHT, DIM, DARK])
  assert.equal(at(lightOf({ ...CELLAR, light: 'bright' }, [], 5), 7, 2), BRIGHT, 'a level in Bright Light is lit everywhere')
})

test('a placed light is Foundry\'s: dim its whole reach, an angle aimed by its rotation, walls stopping it unless they do not, off when hidden', () => {
  const torch = { id: 'torch', x: 1, y: 1, bright: 5, dim: 10 }
  const lit = (light: object) => lightOf({ ...CELLAR, lights: [{ ...torch, ...light }] }, [], 5)
  assert.deepEqual([at(lit({}), 2, 1), at(lit({}), 3, 1), at(lit({}), 4, 1)], [BRIGHT, DIM, DARK], 'a 5-foot bright, 10-foot whole reach')
  assert.equal(at(lit({ bright: 10, dim: 5 }), 3, 1), BRIGHT, 'a bright reach past its whole reach is still bright')
  const south = lit({ angle: 90 })
  assert.deepEqual([at(south, 1, 3), at(south, 1, 0), at(south, 3, 1)], [DIM, DARK, DARK], 'rotation 0 aims a 90-degree light south')
  assert.equal(at(lit({ angle: 90, rotation: 270 }), 3, 1), DIM, 'rotation 270 aims it east')
  const wide = { x: 4, y: 1, dim: 15 }
  assert.deepEqual([at(lit(wide), 6, 1), at(lit({ ...wide, walls: false }), 6, 1)], [DARK, DIM], 'through the wall only where walls do not stop it')
  assert.equal(at(lit({ hidden: true }), 1, 1), DARK, 'a light turned off sheds none')
})

test('one sees what is lit in its line of sight; Darkvision sees Darkness as Dim Light, and Blindsight perceives within its reach', () => {
  const light = lightOf({ ...CELLAR, lights: [{ id: 'torch', x: 1, y: 1, bright: 5, dim: 10 }] }, [], 5)
  const eye = (darkvision: number, blindsight = 0) => sightOf(CELLAR, light, [{ at: { x: 0, y: 0 }, senses: { ...NO_SENSES, darkvision, blindsight } }]).grid
  assert.deepEqual([at(eye(0), 1, 1), at(eye(0), 3, 1), at(eye(0), 4, 3)], [BRIGHT, DIM, DARK], 'without Darkvision, the dark is unseen')
  assert.deepEqual([at(eye(12), 4, 3), at(eye(12), 3, 1), at(eye(12), 7, 0)], [DIM, BRIGHT, DARK], 'Darkvision sees in the dark, but not through a wall')
  assert.equal(at(eye(0, 3), 2, 2), BRIGHT, 'Blindsight perceives in the dark')
})

test('Blinded, one sees only by Blindsight; Truesight sees through Darkness; the Invisible are seen only by Blindsight or Truesight', () => {
  const light = lightOf({ ...CELLAR, lights: [{ id: 'torch', x: 1, y: 1, bright: 5, dim: 10 }] }, [], 5)
  const from = (senses: Partial<typeof NO_SENSES>) => ({ at: { x: 0, y: 0 }, senses: { ...NO_SENSES, ...senses } })
  assert.equal(seenBy(CELLAR, light, from({ blinded: true }), { x: 1, y: 1 }), DARK, 'Blinded, the lit square beside it is unseen')
  assert.equal(seenBy(CELLAR, light, from({ blinded: true, blindsight: 2 }), { x: 1, y: 1 }), BRIGHT, 'but Blindsight still perceives it')
  assert.equal(seenBy(CELLAR, light, from({ truesight: 4 }), { x: 4, y: 3 }), BRIGHT, 'Truesight sees in the dark within its range')
  assert.equal(seenBy(CELLAR, light, from({ truesight: 4, blinded: true }), { x: 4, y: 3 }), DARK, 'but not when Blinded')
  assert.equal(seenBy(CELLAR, light, from({}), { x: 1, y: 1 }, true), DARK, 'one Invisible in the light is unseen')
  assert.equal(seenBy(CELLAR, light, from({ darkvision: 12 }), { x: 1, y: 1 }, true), DARK, 'Darkvision does not see the Invisible')
  assert.equal(seenBy(CELLAR, light, from({ truesight: 2 }), { x: 1, y: 1 }, true), BRIGHT, 'Truesight does')
  assert.equal(seenBy(CELLAR, light, from({ blindsight: 2 }), { x: 2, y: 2 }, true), BRIGHT, 'and so does Blindsight')
  assert.equal(seenBy(CELLAR, light, from({ truesight: 20 }), { x: 7, y: 0 }, true), DARK, 'but not through a wall')
})

test('a light shed in a Cone lights only the way its bearer faces, as wide as it is far', () => {
  const half = (Math.atan(0.5) * 180) / Math.PI
  const lit = lightOf(CELLAR, [{ at: { x: 1, y: 1 }, bright: 3, dim: 0, cone: { rotation: rotationOfFacing(2), half } }], 5)
  const seen = [at(lit, 1, 1), at(lit, 4, 1), at(lit, 3, 2), at(lit, 2, 3), at(lit, 0, 1)]
  assert.deepEqual(seen, [BRIGHT, BRIGHT, BRIGHT, DARK, DARK], 'east: on, aside at its edge, not wider, not behind')
})

test('a square a wall or a doorway cuts is seen in part, point by point; one standing anywhere in it is seen', () => {
  const lit = { ...CELLAR, light: 'bright' as const }
  // From the cellar's foot, west of the wall, through the gap at its end.
  const { grid, parts } = sightOf(lit, lightOf(lit, [], 5), [{ at: { x: 2, y: 3 }, senses: NO_SENSES }])
  assert.equal(at(grid, 6, 2), BRIGHT, 'seen, by one point of it')
  assert.equal(parts.get(2 * 10 + 6), 1 << 15, 'its south-east point alone')
  assert.equal(parts.has(3 * 10 + 6), false, 'the gap itself is seen whole')
  assert.equal(at(grid, 6, 1), DARK, 'behind the wall')
  assert.equal(seenBy(lit, lightOf(lit, [], 5), { at: { x: 2, y: 3 }, senses: NO_SENSES }, { x: 6, y: 2 }), BRIGHT, 'the rules see one there too')
})

test('what was explored is kept point by point, four hex digits a square; a table kept before reads as whole squares', () => {
  assert.equal(packPoints(Uint16Array.from([ALL_POINTS, 0, 15])), 'ffff0000000f')
  assert.deepEqual([...unpackPoints('ffff0000000f', 3)], [ALL_POINTS, 0, 15])
  assert.deepEqual([...unpackPoints('581', 9)], [1, 0, 1, 0, 0, 0, 0, 1, 1].map(bit => bit * ALL_POINTS))
})

test('a facing turns as Foundry\'s rotation, 0 toward the south and clockwise, and back to the nearest eighth', () => {
  assert.deepEqual([0, 2, 4, 6].map(facing => rotationOfFacing(facing as 0 | 2 | 4 | 6)), [180, 270, 0, 90])
  for (const facing of [0, 1, 2, 3, 4, 5, 6, 7] as const) assert.equal(facingOfRotation(rotationOfFacing(facing)), facing)
  assert.deepEqual([350, -90, 630, 200].map(facingOfRotation), [4, 2, 2, 0], 'any angle, to the nearest eighth')
})
