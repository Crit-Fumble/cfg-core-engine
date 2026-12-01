/**
 * A scene's cells on the stage, as its grid shapes them (utils/cells.ts): a square a stage unit across, its corner
 * at its column and row; or a hex pointing north and south, a stage unit from flat side to flat side, its rows closer
 * together and every odd row half a hex east. Where a cell's middle lies, which cell a point on the ground is in, and the
 * ground and grid lines drawn over the cells that are drawn.
 */
import { BufferGeometry, Float32BufferAttribute } from 'three'
import type { Vec } from '../models/grid.ts'
import type { GameMap } from '../models/map.ts'
import type { SceneGrid } from '../models/scale.ts'
import { floorAt, heightStep } from '../utils/height.ts'
import { chasmAt, drawnAt, mapSize } from '../utils/map.ts'
import type { Ground } from '../models/view.ts'

/** How far apart rows of hexes lie, a hex being a unit across. */
export const HEX_ROW = Math.sqrt(3) / 2
/** A hex's corners from its middle: a unit across its flat sides makes it this far to a corner. */
const HEX_RADIUS = 1 / Math.sqrt(3)
/** The hex's corners, by their angle from east, south counted positive as the ground's z runs: pointing north and south. */
const CORNERS = [-90, -30, 30, 90, 150, 210].map(degrees => (degrees * Math.PI) / 180)

const odd = (row: number): boolean => ((row % 2) + 2) % 2 === 1

/** Where a cell's middle lies on the ground. */
export const cellPoint = (grid: SceneGrid, at: Vec): Ground =>
  (grid.type === 'hex' ? { x: at.x + 0.5 + (odd(at.y) ? 0.5 : 0), z: at.y * HEX_ROW + 0.5 } : { x: at.x + 0.5, z: at.y + 0.5 })

/** The cell a point on the ground lies in: on hexes, the one whose middle is nearest. */
export function pointCell(grid: SceneGrid, point: Ground): Vec {
  if (grid.type !== 'hex') return { x: Math.floor(point.x), y: Math.floor(point.z) }
  const row = Math.round((point.z - 0.5) / HEX_ROW)
  let best: Vec = { x: 0, y: row }
  let nearest = Infinity
  for (let y = row - 1; y <= row + 1; y++) {
    const x = Math.round(point.x - 0.5 - (odd(y) ? 0.5 : 0))
    for (const at of [{ x: x - 1, y }, { x, y }, { x: x + 1, y }]) {
      const middle = cellPoint(grid, at)
      const far = (middle.x - point.x) ** 2 + (middle.z - point.z) ** 2
      if (far < nearest) [best, nearest] = [at, far]
    }
  }
  return best
}

/** Where a piece standing on the cell under a point on the ground is set: half a cell west and north of the cell's middle. */
export function pieceUnder(grid: SceneGrid | undefined, point: Ground): Ground {
  const middle = grid ? cellPoint(grid, pointCell(grid, point)) : { x: Math.floor(point.x) + 0.5, z: Math.floor(point.z) + 0.5 }
  return { x: middle.x - 0.5, z: middle.z - 0.5 }
}

/** A hex's corners on the ground, from the north one clockwise. */
const cornersOf = (grid: SceneGrid, at: Vec): Ground[] => {
  const middle = cellPoint(grid, at)
  return CORNERS.map(angle => ({ x: middle.x + HEX_RADIUS * Math.cos(angle), z: middle.z + HEX_RADIUS * Math.sin(angle) }))
}

/** The cells of a map that are drawn, not solid rock (utils/map.ts `drawnAt`). */
function* drawnCells(map: GameMap): Generator<Vec> {
  const { width, height } = mapSize(map)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (drawnAt(map, { x, y })) yield { x, y }
}

/** The ground of the cells that are drawn, one flat face facing up, its picture's coordinates a cell to a unit. */
export function groundShape(map: GameMap): BufferGeometry {
  return map.grid.type === 'hex' ? drawnHexes(map) : drawnSquares(map)
}

/** The edges of the hexes that are drawn, for the grid's lines. */
export function hexEdges(map: GameMap): BufferGeometry {
  const positions: number[] = []
  for (const at of drawnCells(map)) {
    const corners = cornersOf(map.grid, at)
    corners.forEach((corner, index) => {
      const next = corners[(index + 1) % corners.length]!
      positions.push(corner.x, 0, corner.z, next.x, 0, next.z)
    })
  }
  const shape = new BufferGeometry()
  shape.setAttribute('position', new Float32BufferAttribute(positions, 3))
  return shape
}

function drawnHexes(map: GameMap): BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (const at of drawnCells(map)) {
    const middle = cellPoint(map.grid, at)
    const first = positions.length / 3
    for (const point of [middle, ...cornersOf(map.grid, at)]) {
      positions.push(point.x, 0, point.z)
      uvs.push(point.x, -point.z)
    }
    // A fan from the middle round its corners, clockwise seen from above, facing up.
    for (let corner = 1; corner <= CORNERS.length; corner++) indices.push(first, first + (corner % CORNERS.length) + 1, first + corner)
  }
  return faces(positions, uvs, indices)
}

function drawnSquares(map: GameMap): BufferGeometry {
  const { width, height } = mapSize(map)
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!drawnAt(map, { x, y })) continue
      let end = x + 1
      while (end < width && drawnAt(map, { x: end, y })) end++
      const first = positions.length / 3
      // The corners north-west, north-east, south-west and south-east, facing up.
      positions.push(x, 0, y, end, 0, y, x, 0, y + 1, end, 0, y + 1)
      uvs.push(x, -y, end, -y, x, -y - 1, end, -y - 1)
      indices.push(first, first + 2, first + 1, first + 1, first + 2, first + 3)
      x = end - 1
    }
  }
  return faces(positions, uvs, indices)
}

const SIDES: readonly Vec[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }]

/**
 * A chasm's sides and floor (owner, 2026-11-30: default sidewalls), on a map of squares: a face down each edge a chasm square
 * shares with ground, from the floor's height to its floor, and its floor that far down; one open onto the level below, its
 * sides down to that level's ceiling and no floor. A height step is a stage unit, as a pawn's height is.
 */
export function chasmShape(map: GameMap): { sides: BufferGeometry; floors: BufferGeometry } {
  const sides: number[] = []
  const floors: number[] = []
  const step = heightStep(map)
  if (map.grid.type === 'hex') return { sides: faces([], [], []), floors: faces([], [], []) }
  const { width, height } = mapSize(map)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const depth = chasmAt(map, { x, y })
      if (!depth) continue
      const floor = floorAt(map, { x, y })
      const down = (floor < 0 ? -floor : map.height) / step
      if (floor < 0) floors.push(x, -down, y, x + 1, -down, y, x, -down, y + 1, x + 1, -down, y + 1)
      for (const side of SIDES) {
        const beside = { x: x + side.x, y: y + side.y }
        if (chasmAt(map, beside) || !drawnAt(map, beside)) continue
        // The edge it shares with the ground beside it, from one end to the other.
        const [ax, az] = side.x === 1 ? [x + 1, y] : side.y === 1 ? [x, y + 1] : [x, y]
        const [bx, bz] = side.x === -1 ? [x, y + 1] : side.y === -1 ? [x + 1, y] : [x + 1, y + 1]
        sides.push(ax, 0, az, bx, 0, bz, ax, -down, az, bx, -down, bz)
      }
    }
  }
  const quads = (positions: number[]): BufferGeometry => {
    const indices: number[] = []
    const uvs: number[] = []
    for (let first = 0; first < positions.length / 3; first += 4) {
      indices.push(first, first + 2, first + 1, first + 1, first + 2, first + 3)
      uvs.push(0, 1, 1, 1, 0, 0, 1, 0)
    }
    return faces(positions, uvs, indices)
  }
  return { sides: quads(sides), floors: quads(floors) }
}

function faces(positions: number[], uvs: number[], indices: number[]): BufferGeometry {
  const shape = new BufferGeometry()
  shape.setAttribute('position', new Float32BufferAttribute(positions, 3))
  shape.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  shape.setIndex(indices)
  shape.computeVertexNormals()
  return shape
}
