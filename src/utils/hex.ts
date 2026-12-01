/**
 * Hexes that point north and south, in axial coordinates: q counts east, r south-east, and y on a
 * drawing grows southward. A hex's size is given flat side to flat side, which for these hexes is
 * west to east.
 */
import type { Hex } from '../models/space.ts'

/** The six neighbors' offsets, from the east one round counterclockwise. */
const HEX_DIRECTIONS: readonly Hex[] = [
  { q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 }, { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 },
]

const SQRT3 = Math.sqrt(3)
/** How far outside its edge a point may lie and still count as inside, for the arithmetic's rounding. */
const ON_THE_EDGE = 1e-9

export const hexKey = (hex: Hex): string => `${hex.q},${hex.r}`
export const sameHex = (a: Hex, b: Hex): boolean => a.q === b.q && a.r === b.r
export const hexNeighbors = (hex: Hex): Hex[] => HEX_DIRECTIONS.map(step => ({ q: hex.q + step.q, r: hex.r + step.r }))

/** Hexes apart, a step to a neighbor counting one. */
export const hexDistance = (a: Hex, b: Hex): number => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2

/** A hex's middle, for hexes `width` across, with hex 0,0's middle at 0,0. */
export const hexCenter = (hex: Hex, width: number): { x: number; y: number } => ({ x: width * (hex.q + hex.r / 2), y: ((width * SQRT3) / 2) * hex.r })

/** A hex's six corners, for hexes `width` across, from its north point round clockwise. */
export function hexCorners(center: { x: number; y: number }, width: number): { x: number; y: number }[] {
  const radius = width / SQRT3
  return Array.from({ length: 6 }, (_, corner) => {
    const angle = (Math.PI / 180) * (60 * corner - 90)
    return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) }
  })
}

/** Whether a point lies inside a hex `width` across with its middle at 0,0, its edge included. */
export function insideHex(point: { x: number; y: number }, width: number): boolean {
  const x = Math.abs(point.x)
  const y = Math.abs(point.y)
  return x <= width / 2 + ON_THE_EDGE && y <= width / SQRT3 - x / SQRT3 + ON_THE_EDGE
}
