/**
 * What a map's scene (map-scene.ts) draws plain, as it is without art: the squares of the floor, painted on a texture
 * rather than drawn as lines; a box for each tile that blocks and a flat square for each that does not, and a box for each
 * thing, as large as its share of a square's places; and each way's shape on its square, which a ray picks it by.
 */
import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial,
  RepeatWrapping, RingGeometry, SRGBColorSpace, type Material,
} from 'three'
import type { Vec } from '../models/grid.ts'
import { SQUARE_PLACES } from '../constants/map.ts'
import { cellOf, mapSize, placedAt } from '../utils/map.ts'
import type { GameMap, Way } from '../models/map.ts'
import type { DrawnMap } from './art.ts'
import { cellPoint } from './cells.ts'

export const FLOOR_COLOR = '#3b4252'
const LINE_COLOR = '#6b7689'
const SQUARE_PIXELS = 64
const LINE_PIXELS = 2
/** Keeps the squares' lines sharp where the floor is seen at a shallow angle. */
const FLOOR_ANISOTROPY = 8

/** A tile drawn plain: a box if it blocks, this far in from its cell's edges unless it joins its neighbors; a flat square if not. */
const PLAIN = { height: 1.4, inset: 0.1, flat: 0.006, layer: 0.001, blocked: '#596377', rough: '#77664d' }
/** How big something underfoot that takes no place (an Item put down) is drawn without art, as if it took this much of a square. */
const UNDERFOOT_PLACES = 0.5

/**
 * One square with its edges drawn, repeated across the floor. The squares are painted on the
 * floor rather than drawn as lines: a line that passes behind the camera, as every one does in
 * first person, is dropped by some graphics drivers.
 */
export function squaresTexture(columns: number, rows: number, linesOnly = false): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SQUARE_PIXELS
  const paint = canvas.getContext('2d')
  if (!paint) throw new Error('this browser cannot paint the floor')
  paint.fillStyle = LINE_COLOR
  paint.fillRect(0, 0, SQUARE_PIXELS, SQUARE_PIXELS)
  const inside = [LINE_PIXELS / 2, LINE_PIXELS / 2, SQUARE_PIXELS - LINE_PIXELS, SQUARE_PIXELS - LINE_PIXELS] as const
  if (linesOnly) paint.clearRect(...inside)
  else {
    paint.fillStyle = FLOOR_COLOR
    paint.fillRect(...inside)
  }

  const texture = new CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.repeat.set(columns, rows)
  texture.anisotropy = FLOOR_ANISOTROPY
  texture.colorSpace = SRGBColorSpace
  return texture
}

/** One box or flat square for every tile and thing on the map not drawn with art, and the cell each stands on, in the same order. */
export function plainTiles(
  map: GameMap, drawn: DrawnMap | null,
): { mesh: InstancedMesh<BoxGeometry, MeshLambertMaterial>; cells: Vec[]; things: (number | null)[] } {
  const { width, height } = mapSize(map)
  const standing: { at: Vec; center?: { x: number; y: number }; thing?: number; side: number; tall: number; base: number; color: string }[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (const [layer, placed] of (placedAt(map, { x, y }) ?? []).entries()) {
        const tile = map.tiles[placed.tile]
        // A chasm is drawn as its sides and floor (cells.ts `chasmShape`), not as a square over it.
        if (!tile || tile.unbuilt || tile.chasm || drawn?.drew.has(placed.tile)) continue
        const color = tile.color ?? (tile.blocks ? PLAIN.blocked : tile.terrain ? PLAIN.rough : FLOOR_COLOR)
        if (tile.blocks) standing.push({ at: { x, y }, side: tile.art?.joins ? 1 : 1 - 2 * PLAIN.inset, tall: PLAIN.height, base: 0, color })
        else standing.push({ at: { x, y }, side: 1, tall: PLAIN.flat, base: layer * PLAIN.layer, color })
      }
    }
  }
  // A thing with no art is a box as wide and tall as its share of the square's places; one with art of its own is drawn from it.
  for (const [index, thing] of map.things.entries()) {
    const tile = map.tiles[thing.tile]
    if (!tile || thing.src || drawn?.drew.has(thing.tile)) continue
    // Something underfoot, taking no place, is still drawn, small, to be seen and picked.
    const share = Math.sqrt(Math.max(tile.places ?? 1, UNDERFOOT_PLACES) / SQUARE_PLACES) * (1 - 2 * PLAIN.inset)
    const color = tile.color ?? PLAIN.blocked
    standing.push({ at: cellOf(thing), center: { x: thing.x, y: thing.y }, thing: index, side: share, tall: share * PLAIN.height, base: 0, color })
  }
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial(), standing.length)
  const place = new Matrix4()
  const paint = new Color()
  standing.forEach(({ at, center, side, tall, base, color }, index) => {
    const middle = center ?? (({ x, z }) => ({ x, y: z }))(cellPoint(map.grid, at))
    place.makeScale(side, tall, side).setPosition(middle.x, base + tall / 2, middle.y)
    mesh.setMatrixAt(index, place)
    mesh.setColorAt(index, paint.set(color))
  })
  return { mesh, cells: standing.map(block => block.at), things: standing.map(block => block.thing ?? null) }
}

/** Each kind of way's color, and how its plain shape is sized, in squares. */
const WAY_COLOR: Readonly<Record<Way['kind'], number>> = { stairs: 0xb9a37a, teleporter: 0x8f7bff, elevator: 0x9fb4c8, edge: 0xe0b057 }
const STEPS = 4
const STAIRS_RISE = 0.45
const PORTAL = { radius: 0.42, tube: 0.06, height: 1.2 }
const LIFT = { side: 0.9, deck: 0.06, post: 0.06, height: 1.6 }
const STAIRWELL = 0x1a1420

/**
 * A way's plain shape on its square: what a ray picks it by. Stairs climb from the square's south
 * edge, or sink into it when they lead down.
 */
export function wayShape(way: Way, down: boolean, share: { box: BufferGeometry; skin: (color: number, glow?: boolean) => Material }): Group {
  const shape = new Group()
  const skin = share.skin(WAY_COLOR[way.kind], way.kind === 'teleporter')
  const block = (width: number, height: number, depth: number, x: number, y: number, z: number): void => {
    const piece = new Mesh(share.box, skin)
    piece.scale.set(width, height, depth)
    piece.position.set(x, y + height / 2, z)
    shape.add(piece)
  }
  if (way.kind === 'stairs' && down) {
    // A stairwell: a dark opening with its steps going down into it, each darker than the one above.
    const well = new Mesh(share.box, share.skin(STAIRWELL))
    well.scale.set(0.95, 0.02, 0.95)
    well.position.y = 0.01
    shape.add(well)
    for (let step = 0; step < STEPS; step++) {
      const depth = 0.9 / STEPS
      const tread = new Mesh(share.box, share.skin(new Color(WAY_COLOR.stairs).multiplyScalar(1 - step / STEPS).getHex()))
      tread.scale.set(0.85, 0.02, depth * 0.8)
      tread.position.set(0, 0.025, 0.45 - depth * (step + 0.5))
      shape.add(tread)
    }
  } else if (way.kind === 'stairs') {
    for (let step = 0; step < STEPS; step++) {
      const rise = ((step + 1) / STEPS) * STAIRS_RISE
      const depth = 1 / STEPS
      block(0.9, rise, depth, 0, 0, 0.5 - depth * (step + 0.5))
    }
  } else if (way.kind === 'teleporter') {
    const ring = new Mesh(new RingGeometry(PORTAL.radius - PORTAL.tube, PORTAL.radius, 32), skin)
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.03
    const light = new Mesh(new CylinderGeometry(PORTAL.radius * 0.8, PORTAL.radius * 0.8, PORTAL.height, 24, 1, true), skin)
    light.position.y = PORTAL.height / 2
    shape.add(ring, light)
  } else if (way.kind === 'elevator') {
    block(LIFT.side, LIFT.deck, LIFT.side, 0, 0, 0)
    for (const x of [-1, 1]) for (const z of [-1, 1]) block(LIFT.post, LIFT.height, LIFT.post, (x * LIFT.side) / 2, 0, (z * LIFT.side) / 2)
  }
  shape.traverse(part => (part.userData.wayId = way.id))
  return shape
}
