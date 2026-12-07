/**
 * Where things lie in a world (constants/space.ts): a Provincial Tile on the world's map, and
 * where a scene lies inside one.
 */
import type { Vec } from './grid.ts'

/** A hex on a map, in axial coordinates (utils/hex.ts), such as a Provincial Tile on its world's. */
export type Hex = { q: number; r: number }

/**
 * Where a scene lies in its world: its Provincial Tile, the Mega Tile in that, and the Super Tile
 * in the Mega Tile at the north-west corner of the scene's box, each counted from the north-west.
 */
export type SceneAt = { provincial: Hex; mega: Vec; super: Vec }
