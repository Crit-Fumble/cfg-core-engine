/** A fixture for geometry and rules tests: an open field of squares with solid walls around it. */
import type { Terrain, Vec } from '../src/models/grid.ts'
import { key } from '../src/utils/grid.ts'

/** `walls` are squares nothing can enter, and so nothing sees through. */
export function field(width = 20, height = 20, walls: Vec[] = []): Terrain {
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
