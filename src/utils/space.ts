/**
 * A world's layout as arithmetic (config/space.ts): which Mega Tiles a Provincial Tile holds,
 * and which Super Tiles of its Mega Tile a scene holds.
 */
import { TILES_ACROSS } from '../config/scale.ts'
import { OUTSIDE_SCENE } from '../config/space.ts'
import type { Vec } from '../types/grid.ts'
import type { SceneAt } from '../types/space.ts'
import { key } from './grid.ts'
import { insideHex } from './hex.ts'

/**
 * The Mega Tiles a Provincial Tile holds, by row and then column: of a block TILES_ACROSS a side
 * centered on its hex, those wholly inside the hex. The hex is as wide as the block, flat side to
 * flat side, so the middle rows are whole and the rows narrow toward its points.
 */
export const PROVINCIAL_MEGA_TILES: readonly Vec[] = (() => {
  const half = TILES_ACROSS / 2
  const kept: Vec[] = []
  for (let y = 0; y < TILES_ACROSS; y++) {
    for (let x = 0; x < TILES_ACROSS; x++) {
      const corners = [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].map(([cx, cy]) => ({ x: cx! - half, y: cy! - half }))
      if (corners.every(corner => insideHex(corner, TILES_ACROSS))) kept.push({ x, y })
    }
  }
  return kept
})()

const inProvincialKeys: ReadonlySet<string> = new Set(PROVINCIAL_MEGA_TILES.map(key))

/** Whether a Provincial Tile holds a Mega Tile. */
export const inProvincialTile = (mega: Vec): boolean => inProvincialKeys.has(key(mega))

/**
 * The Super Tiles of a scene's box that its rows hold, counted from the box's north-west corner:
 * each whose Base Tiles are none of them OUTSIDE_SCENE. Returns the first Super Tile that is only
 * partly held instead, when there is one.
 */
export function superTilesOf(rows: readonly string[]): { held: Vec[] } | { partly: Vec } {
  const held: Vec[] = []
  const wide = Math.ceil((rows[0]?.length ?? 0) / TILES_ACROSS)
  const long = Math.ceil(rows.length / TILES_ACROSS)
  for (let ty = 0; ty < long; ty++) {
    for (let tx = 0; tx < wide; tx++) {
      let inside = 0
      let outside = 0
      for (let y = ty * TILES_ACROSS; y < (ty + 1) * TILES_ACROSS; y++) {
        for (let x = tx * TILES_ACROSS; x < (tx + 1) * TILES_ACROSS; x++) {
          if (rows[y]?.[x] === OUTSIDE_SCENE) outside += 1
          else inside += 1
        }
      }
      if (inside && outside) return { partly: { x: tx, y: ty } }
      if (inside) held.push({ x: tx, y: ty })
    }
  }
  return { held }
}

/** The smallest box round some tiles: its north-west tile and how many tiles it is each way. */
export function boxOf(tiles: readonly Vec[]): { at: Vec; wide: number; long: number } {
  const xs = tiles.map(tile => tile.x)
  const ys = tiles.map(tile => tile.y)
  const at = { x: Math.min(...xs), y: Math.min(...ys) }
  return { at, wide: Math.max(...xs) - at.x + 1, long: Math.max(...ys) - at.y + 1 }
}

/** The Super Tiles a scene holds, counted from its Mega Tile's north-west corner; none for rows that hold one only partly. */
function heldSuperTiles(rows: readonly string[], at: SceneAt): Vec[] {
  const tiles = superTilesOf(rows)
  return 'held' in tiles ? tiles.held.map(held => ({ x: at.super.x + held.x, y: at.super.y + held.y })) : []
}

/** The Super Tiles a scene's levels build between them, counted from its Mega Tile's north-west corner, from north to south and west to east. */
export function sceneSuperTiles(levels: readonly { rows: readonly string[] }[], at: SceneAt): Vec[] {
  const found = new Map<string, Vec>()
  for (const level of levels) for (const tile of heldSuperTiles(level.rows, at)) found.set(key(tile), tile)
  return [...found.values()].sort((a, b) => a.y - b.y || a.x - b.x)
}

/**
 * Where a scene's box lies in its Provincial Tile, in Base Tiles from the north-west corner of the
 * block of Mega Tiles its hex is cut from. Two scenes' cells, counted so, lie side by side as the
 * numbers do, whichever Mega Tiles they are in.
 */
export const originOf = (at: SceneAt): Vec => ({
  x: (at.mega.x * TILES_ACROSS + at.super.x) * TILES_ACROSS,
  y: (at.mega.y * TILES_ACROSS + at.super.y) * TILES_ACROSS,
})

/** The Super Tile a Base Tile counted from that corner lies in, counted the same way. */
export const superTileOf = (base: Vec): Vec => ({ x: Math.floor(base.x / TILES_ACROSS), y: Math.floor(base.y / TILES_ACROSS) })
