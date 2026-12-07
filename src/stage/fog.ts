/**
 * The fog over a map for one who plays a character (owner, 2026-11-27: full Foundry vision), from what
 * the server says they see (protocol `sight`): squares never explored are black, and whatever is drawn
 * in them hidden, so nothing of them shows; squares explored but not seen now are shaded, as are those
 * seen only dimly; squares seen clearly are left as they are. A square seen or explored only in part is
 * shaded point by point, four by four, so a wall or a doorway cuts it as Foundry's fog does (owner,
 * 2026-11-27). One who directs a scene, playing or building, sees no fog and every creature, and instead how the level is
 * lit where no light is carried, shaded the same way, as Foundry's Game Master sees a scene's darkness (owner, 2026-11-27).
 * On hexes, a hex is shaded whole.
 */
import { DataTexture, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, NearestFilter, PlaneGeometry, RGBAFormat, type Object3D } from 'three'
import { cellFeet } from '../utils/scale.ts'
import type { GameMap } from '../types/map/map.ts'
import { lightOf } from '../utils/light.ts'
import { mapSize } from '../utils/map.ts'
import { POINTS_ACROSS } from '../utils/sight.ts'
import { HEX_ROW, pointCell } from './cells.ts'
import type { MapScene } from './map-scene/map-scene.ts'

/** How dark each kind of square is shaded, out of 255: unexplored, explored, seen dimly, seen clearly. */
const SHADE = [255, 160, 90, 0] as const
/** How dark a square is shaded for one who directs, by its light: Darkness, Dim Light, Bright Light. */
const LIGHT_SHADE = [150, 70, 0] as const
/** How far over the floor the fog lies, in squares: over the grid's lines and the ground's pieces. */
const FLOOR_LIFT = 0.06

/** What the server says a player sees of their level (protocol `sight`): its size in squares, one digit a square, and point by point those seen in part. */
export type Sight = { width: number; height: number; cells: string; parts?: string }

type FogKeeper = {
  /** The player's sight is told, or with null, they came onto another map and it is yet to be: the fog is drawn again. */
  told(sight: Sight | null): void
  /** Draws the fog again, on a map newly shown or as who the player is changes. */
  draw(): void
  /** What the player sees, one digit a square, for the minimap; null for one who sees everything. */
  cells(): string | null
}

/**
 * Keeps the fog for one who plays a character, drawn over the map on show (`shown`) as their sight is
 * told, through `showExtra`; on a map their sight is not yet told for, all of it is fogged. One who sees
 * everything (`seesAll`, as one who directs a scene does) has none, and the level's light shaded instead.
 */
export function fogKeeper(on: {
  shown(): { map: GameMap; scene: MapScene } | null; seesAll(): boolean; showExtra(name: string, object: Object3D | null): void
}): FogKeeper {
  let sight: Sight | null = null
  let drawn: { dispose(): void } | null = null
  function draw(): void {
    const here = on.shown()
    if (!here) return
    const { width, height } = mapSize(here.map)
    const seen = on.seesAll() ? null : sight?.width === width && sight.height === height ? sight : { width, height, cells: '0'.repeat(width * height) }
    const made = here.map.grid.type === 'hex' ? hexShadeOf(here.map, seen) : seen ? fogOf(seen) : lightShadeOf(here.map)
    on.showExtra('fog', made)
    drawn?.dispose()
    drawn = made
    here.scene.hideUnexplored(seen)
  }
  return {
    told(next) {
      sight = next
      draw()
    },
    draw,
    cells: () => (on.seesAll() ? null : (sight?.cells ?? null)),
  }
}

/**
 * A sheet over a map's floor, `width` by `height` squares, shaded out of 255 in `across` by `across` parts a square, each part
 * by its column and row from the map's north-west corner; with `dispose` to free what it made.
 */
function shadeOf(width: number, height: number, across: number, shade: (column: number, row: number) => number): Mesh & { dispose(): void } {
  const [columns, rows] = [width * across, height * across]
  const shades = new Uint8Array(columns * rows * 4)
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) shades[(row * columns + column) * 4 + 3] = shade(column, row)
  const texture = new DataTexture(shades, columns, rows, RGBAFormat)
  texture.magFilter = NearestFilter
  texture.needsUpdate = true
  const skin = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: DoubleSide })
  const plane = new PlaneGeometry(width, height)
  const sheet = new Mesh(plane, skin) as Mesh & { dispose(): void }
  // Turned to lie on the floor with its first row at the map's north edge.
  sheet.rotation.x = Math.PI / 2
  sheet.position.set(width / 2, FLOOR_LIFT, height / 2)
  sheet.raycast = () => {}
  sheet.dispose = () => {
    for (const each of [texture, skin, plane]) each.dispose()
  }
  return sheet
}

/** How a map's level is lit where no light is carried, shaded over its floor for one who directs it: Darkness darkest, Dim Light less. */
function lightShadeOf(map: GameMap): Mesh & { dispose(): void } {
  const { width, height } = mapSize(map)
  const light = lightOf(map, [], cellFeet(map.grid))
  return shadeOf(width, height, 1, (x, y) => LIGHT_SHADE[light[y * width + x]!]!)
}

/** The fog for a sight, over the floor: unexplored black, explored and dimly seen shaded, point by point where a square is seen in part. */
function fogOf({ width, height, cells, parts = '' }: Sight): Object3D & { dispose(): void } {
  const byPoint = new Map(parts.split(',').filter(Boolean).map(each => each.split(':') as [string, string]))
  return shadeOf(width, height, POINTS_ACROSS, (column, row) => {
    const index = Math.floor(row / POINTS_ACROSS) * width + Math.floor(column / POINTS_ACROSS)
    const point = (row % POINTS_ACROSS) * POINTS_ACROSS + (column % POINTS_ACROSS)
    return SHADE[Number(byPoint.get(String(index))?.[point] ?? cells[index] ?? '0') as 0 | 1 | 2 | 3]
  })
}

/** How many parts a stage unit a hex map's shading is made of across: fine enough that a hex's edge reads as one. */
const HEX_PARTS = 8

/**
 * The fog, or the level's light for one who sees everything, over a map of hexes: each part of the sheet shaded as the hex
 * it lies in (cells.ts), a hex seen in part shaded as the server says of it whole.
 */
function hexShadeOf(map: GameMap, seen: Sight | null): Object3D & { dispose(): void } {
  const { width, height } = mapSize(map)
  const light = seen ? null : lightOf(map, [], cellFeet(map.grid))
  const [across, down] = [width + 1, Math.ceil(height * HEX_ROW + 1)]
  const sheet = shadeOf(across, down, HEX_PARTS, (column, row) => {
    const cell = pointCell(map.grid, { x: (column + 0.5) / HEX_PARTS, z: (row + 0.5) / HEX_PARTS })
    if (cell.x < 0 || cell.y < 0 || cell.x >= width || cell.y >= height) return 0
    const index = cell.y * width + cell.x
    return seen ? SHADE[Number(seen.cells[index] ?? '0') as 0 | 1 | 2 | 3] : LIGHT_SHADE[light![index]!]!
  })
  return sheet
}

/**
 * Hides each piece of a map drawn in a square never explored, as a sight says, so nothing of it stands
 * out of the fog: `squareOf` names the square of an instance of a drawn piece. Returns how to show them again.
 */
export function hideUnexplored(
  objects: readonly Object3D[], squareOf: (object: Object3D, instance: number) => { x: number; y: number } | null, sight: Sight,
): () => void {
  const hidden: { mesh: InstancedMesh; instance: number; was: Matrix4 }[] = []
  const nothing = new Matrix4().makeScale(0, 0, 0)
  for (const object of objects) {
    if (!(object instanceof InstancedMesh)) continue
    for (let instance = 0; instance < object.count; instance++) {
      const at = squareOf(object, instance)
      if (!at || sight.cells[at.y * sight.width + at.x] !== '0') continue
      const was = new Matrix4()
      object.getMatrixAt(instance, was)
      hidden.push({ mesh: object, instance, was })
      object.setMatrixAt(instance, nothing)
    }
    object.instanceMatrix.needsUpdate = true
  }
  return () => {
    for (const { mesh, instance, was } of hidden) {
      mesh.setMatrixAt(instance, was)
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}
