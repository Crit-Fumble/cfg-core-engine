/**
 * What a measured template covers (models/templates.ts): the squares whose middles lie in its shape, as
 * Foundry highlights a template's grid spaces, on a level of the given size, in squares of 5 feet.
 */
import type { Vec } from '../models/grid.ts'
import type { MeasuredTemplate } from '../models/templates.ts'

/** A cone's opening, in degrees, as wide at its end as it is long (Foundry's 5e default). */
const CONE_DEGREES = 53.13
/** A ray's width in feet, a square's (Foundry's default). */
const RAY_FEET = 5
export const FEET_PER_SQUARE = 5

/** Whether a point lies in a template's shape, all in squares. */
export function inTemplate(template: MeasuredTemplate, point: Vec): boolean {
  const reach = template.distance / FEET_PER_SQUARE
  const dx = point.x - template.x
  const dy = point.y - template.y
  const turn = (template.direction * Math.PI) / 180
  // Along the template's way, and across it.
  const along = dx * Math.cos(turn) + dy * Math.sin(turn)
  const across = -dx * Math.sin(turn) + dy * Math.cos(turn)
  const far = Math.hypot(dx, dy)
  switch (template.t) {
    case 'circle':
      return far <= reach
    case 'cone':
      return far <= reach && along >= 0 && Math.abs(Math.atan2(across, along)) <= (CONE_DEGREES / 2) * (Math.PI / 180)
    case 'ray':
      return along >= 0 && along <= reach && Math.abs(across) <= RAY_FEET / FEET_PER_SQUARE / 2
    case 'rect': {
      // From its corner to the far corner its length reaches, the way it points: Foundry's rectangle.
      const [endX, endY] = [template.x + reach * Math.cos(turn), template.y + reach * Math.sin(turn)]
      return point.x >= Math.min(template.x, endX) && point.x <= Math.max(template.x, endX)
        && point.y >= Math.min(template.y, endY) && point.y <= Math.max(template.y, endY)
    }
  }
}

/** The squares a template covers on a level so wide and so deep. */
export function templateSquares(template: MeasuredTemplate, width: number, height: number): Vec[] {
  const covered: Vec[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (inTemplate(template, { x: x + 0.5, y: y + 0.5 })) covered.push({ x, y })
  }
  return covered
}
