/**
 * The exits of a level of a scene: the cells just off it that a character walks on into, and
 * where each leads. Off the side of a level's box an edge way leads where it says. Anywhere else a
 * level runs on into the scene beside it, of the same world and Provincial Tile, at its level whose
 * floor is as high, wherever that scene's cell is open floor. Where nothing of its world lies beside
 * and the world lies within a scene of another, the cell leads out to where the world lies. A cell
 * of a Super Tile its own scene holds on another level leads nowhere: it is air above the ground
 * and stone below. A scene that is not of 5-foot squares stands off that layout: only its edge ways lead off it.
 */
import { NEIGHBORS } from '../constants/grid.ts'
import type { Vec } from '../models/grid.ts'
import type { GameMap, Within } from '../models/map.ts'
import { key } from '../utils/grid.ts'
import { hexKey } from '../utils/hex.ts'
import { floorOf, isOpen, mapSize, placedAt, sceneKey } from '../utils/map.ts'
import { originOf, sceneSuperTiles, superTileOf } from '../utils/space.ts'
import { onLayout } from '../utils/scale.ts'
import { alongSide, landingOf, sideBeyond, type Landing } from '../utils/ways.ts'

/** Every scene of every world by the Super Tiles it holds, so the scene a cell lies in is found at once. */
type SuperTileIndex = Map<string, GameMap>

/** How a Super Tile is known across worlds: its world, its Provincial Tile and where it lies in that, by utils/space.ts's `originOf`. */
const indexKey = (world: string, map: GameMap, superTile: Vec): string => `${world}|${hexKey(map.at.provincial)}|${key(superTile)}`

export function superTileIndex(scenes: Iterable<GameMap>): SuperTileIndex {
  const index: SuperTileIndex = new Map()
  for (const map of scenes) {
    // A scene that stands on its own, not of 5-foot squares, is beside nothing: its ways lead in and out.
    if (!onLayout(map.grid)) continue
    const origin = superTileOf(originOf({ ...map.at, super: { x: 0, y: 0 } }))
    for (const tile of sceneSuperTiles(map.levels, map.at)) index.set(indexKey(map.world, map, { x: origin.x + tile.x, y: origin.y + tile.y }), map)
  }
  return index
}

/** What the exits are worked out against: every scene, and where each world lies within another. */
type ExitContext = { index: SuperTileIndex; scenes: ReadonlyMap<string, GameMap>; within(world: string): Within | null }

/** A level's exits, by the cell's key (utils/grid.ts), each with where it leads. */
export function exitsOf(floor: GameMap, { index, scenes, within }: ExitContext): Map<string, Landing> {
  const exits = new Map<string, Landing>()
  const { width, height } = mapSize(floor)
  const origin = originOf(floor.at)
  const sceneOf = (world: string, scene: string): GameMap | undefined => scenes.get(sceneKey(world, scene))
  const out = within(floor.world)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isOpen(floor, { x, y })) continue
      for (const step of NEIGHBORS) {
        const cell = { x: x + step.x, y: y + step.y }
        if (placedAt(floor, cell) || exits.has(key(cell))) continue
        const leads = exitAt(cell)
        if (leads) exits.set(key(cell), leads)
      }
    }
  }
  return exits

  function exitAt(cell: Vec): Landing | null {
    const side = sideBeyond(cell, width, height)
    const edge = side && floor.ways.find(way => way.kind === 'edge' && way.level === floor.level && way.side === side)
    if (side && edge && edge.kind === 'edge') {
      const landing = landingOf(edge.to, { world: floor.world, scene: floor.id, crossing: { side, along: alongSide(cell, side) } }, sceneOf)
      return typeof landing === 'string' ? null : landing
    }
    // A scene off its world's layout is beside nothing, and lies within nothing: only its edge ways lead off it.
    if (!onLayout(floor.grid)) return null
    const base = { x: origin.x + cell.x, y: origin.y + cell.y }
    const beside = index.get(indexKey(floor.world, floor, superTileOf(base)))
    if (beside && beside.id !== floor.id) {
      const level = beside.levels.find(each => each.elevation === floor.elevation)
      const there = beside.at && originOf(beside.at)
      const at = { x: base.x - there.x, y: base.y - there.y }
      const shown = level ? floorOf(beside, level.level) : null
      return shown && isOpen(shown, at) ? { world: beside.world, scene: beside.id, level: shown.level, at } : null
    }
    if (beside || !out) return null
    const landing = landingOf(out, { world: out.world, scene: out.scene }, sceneOf)
    return typeof landing === 'string' ? null : landing
  }
}
