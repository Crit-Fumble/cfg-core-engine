/**
 * A level's Tiles (owner, 2026-11-28: Foundry's, types/map/map.ts `SceneTile`). A Tile of a picture is the picture on a
 * flat sheet as large as the Tile: lying on the floor as Foundry draws one from above, a little over the ground and under
 * what stands there, or standing upright on the middle line of its box, as the owner asked for each Tile; seen from both
 * sides. A Tile of a 3D model is the model as large as fits the Tile's box, standing on its floor in the middle of it; one
 * that is not loaded, past a cap or pointing outside itself (tile-models.ts), is a plain box over the Tile instead.
 * Either is turned clockwise, as opaque as it says, and raised as far as it says. A Tile hidden from players, which only
 * those who direct the scene are sent, is drawn faint. Until its picture or model loads it shows nothing. A prop with a
 * picture or a model of its own is drawn the same way (`propLooksOf`).
 */
import {
  Box3, BoxGeometry, DoubleSide, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace,
  TextureLoader, Vector3, type Material, type Object3D, type Texture,
} from 'three'
import type { GameMap, SceneTile } from '../types/map/map.ts'
import { heightStep } from '../utils/height.ts'
import { isModelSource } from '../utils/models.ts'
import { tileModel } from './tile-models.ts'
import { appUrl } from '../dom/url.ts'

/** How far over the ground a Tile lying flat is drawn, in squares: over the ground and its background, under the grid's lines. */
const FLAT_LIFT = 0.004
/** How faint a hidden Tile is drawn, against its own opacity. */
const HIDDEN_FAINT = 0.4
/** How tall the box a model not loaded is drawn as stands, in squares, and how it looks. */
const BOX_TALL = 1
const BOX_LOOK = { color: 0x9aa3b2, opacity: 0.45, edges: 0xd8dee8 } as const

type SceneTilesDrawn = { group: Group; dispose(): void }

/** What one Tile drew, and how to free what it made. */
type Drawn = { object: Object3D; dispose(): void }
/** How a Tile is shown: how opaque; whether its drawing was freed; told as it loads; and whether a picture keeps its own proportions. */
type Shown = { opacity: number; gone(): boolean; loaded(): void; keepsShape?: boolean }

function pictureTile(tile: SceneTile, { opacity, gone, loaded, keepsShape }: Shown, raised: number, turned: number): Drawn {
  const material = new MeshLambertMaterial({ transparent: true, opacity, side: DoubleSide, depthWrite: !tile.hidden && opacity === 1 })
  material.visible = false
  const geometry = new PlaneGeometry(tile.width, tile.height)
  const mesh = new Mesh(geometry, material)
  if (tile.standing) {
    mesh.position.set(tile.x + tile.width / 2, raised + tile.height / 2, tile.y + tile.height / 2)
    mesh.rotation.set(0, turned, 0)
  } else {
    mesh.position.set(tile.x + tile.width / 2, raised + FLAT_LIFT, tile.y + tile.height / 2)
    mesh.rotation.set(-Math.PI / 2, 0, turned, 'YXZ')
  }
  let texture: Texture | null = null
  new TextureLoader().load(appUrl(tile.src).href, picture => {
    if (gone()) return void picture.dispose()
    picture.colorSpace = SRGBColorSpace
    texture = picture
    // A prop's picture fits its square box as it is, the longer side across the box.
    const { width = 1, height = 1 } = (picture.image ?? {}) as { width?: number; height?: number }
    if (keepsShape && width > 0 && height > 0) {
      mesh.scale.set(Math.min(1, width / height), Math.min(1, height / width), 1)
      if (tile.standing) mesh.position.y = raised + (tile.height * mesh.scale.y) / 2
    }
    material.map = picture
    material.visible = true
    material.needsUpdate = true
    loaded()
  })
  return { object: mesh, dispose: () => (geometry.dispose(), material.dispose(), texture?.dispose()) }
}

/** The model, turned and scaled into the Tile's box, its own copy of each material where it is drawn less than opaque. */
function fitted(model: Object3D, tile: SceneTile, opacity: number, made: { dispose(): void }[]): Object3D {
  const copy = model.clone(true)
  copy.updateMatrixWorld(true)
  const box = new Box3().setFromObject(copy)
  const size = box.getSize(new Vector3())
  const fits = [size.x > 0 ? tile.width / size.x : Infinity, size.z > 0 ? tile.height / size.z : Infinity]
  const scale = Number.isFinite(Math.min(...fits)) ? Math.min(...fits) : 1
  const middle = box.getCenter(new Vector3())
  copy.scale.multiplyScalar(scale)
  copy.position.set(-middle.x * scale, -box.min.y * scale, -middle.z * scale)
  if (opacity < 1) {
    const faded = (material: Material): Material => {
      const own = material.clone()
      own.transparent = true
      own.opacity = opacity
      own.depthWrite = false
      made.push(own)
      return own
    }
    copy.traverse(part => {
      if (part instanceof Mesh) part.material = Array.isArray(part.material) ? part.material.map(faded) : faded(part.material)
    })
  }
  return copy
}

/** A plain box over a Tile's squares, for a model not loaded. */
function boxFor(tile: SceneTile, opacity: number, made: { dispose(): void }[]): Object3D {
  const geometry = new BoxGeometry(tile.width, BOX_TALL, tile.height)
  const edges = new EdgesGeometry(geometry)
  const material = new MeshLambertMaterial({ color: BOX_LOOK.color, transparent: true, opacity: BOX_LOOK.opacity * opacity, depthWrite: false })
  const lines = new LineBasicMaterial({ color: BOX_LOOK.edges, transparent: true, opacity })
  const box = new Mesh(geometry, material)
  box.add(new LineSegments(edges, lines))
  box.position.y = BOX_TALL / 2
  made.push(geometry, edges, material, lines)
  return box
}

function modelTile(tile: SceneTile, { opacity, gone, loaded }: Shown, raised: number, turned: number): Drawn {
  const holder = new Group()
  holder.position.set(tile.x + tile.width / 2, raised, tile.y + tile.height / 2)
  holder.rotation.set(0, turned, 0)
  const made: { dispose(): void }[] = []
  void tileModel(tile.src).then(found => {
    if (gone()) return
    holder.add('model' in found ? fitted(found.model, tile, opacity, made) : boxFor(tile, opacity, made))
    loaded()
  })
  // The model's own geometry and materials are shared by every Tile of it; only what this Tile made is freed.
  return { object: holder, dispose: () => made.forEach(each => each.dispose()) }
}

/** What one Tile is drawn as: its picture or its model. */
const drawnTile = (tile: SceneTile, shown: Shown, raised: number, turned: number): Drawn =>
  (isModelSource(tile.src) ? modelTile : pictureTile)(tile, shown, raised, turned)

/** The Tiles of a map's level, drawn; `loaded` is told as each picture or model is there to draw. */
export function sceneTilesOf(map: GameMap, loaded: () => void): SceneTilesDrawn {
  const group = new Group()
  const made: Drawn[] = []
  let gone = false
  for (const tile of map.sceneTiles) {
    const shown: Shown = { opacity: (tile.alpha ?? 1) * (tile.hidden ? HIDDEN_FAINT : 1), gone: () => gone, loaded }
    const raised = (tile.elevation ?? 0) / heightStep(map)
    const turned = -((tile.rotation ?? 0) * Math.PI) / 180
    const drawn = drawnTile(tile, shown, raised, turned)
    group.add(drawn.object)
    made.push(drawn)
  }
  return {
    group,
    dispose() {
      gone = true
      for (const each of made) each.dispose()
    },
  }
}

/**
 * The level's props drawn from a picture or a model of their own (types/map/map.ts `Thing`, owner 2026-11-28), each as a
 * Tile one square across at its size, standing in the middle of its square box and turned with it: a picture lying flat
 * or standing upright, keeping its proportions, or a model as large as fits. Each drawn one says which of the map's
 * things it is, by its place in the list, as `userData.thing`, for picking.
 */
export function propLooksOf(map: GameMap, loaded: () => void): SceneTilesDrawn {
  const group = new Group()
  const made: Drawn[] = []
  let gone = false
  for (const [index, thing] of map.things.entries()) {
    if (!thing.src) continue
    const side = thing.scale ?? 1
    const box: SceneTile = {
      id: thing.id ?? `${index}`, src: thing.src, x: thing.x - side / 2, y: thing.y - side / 2, width: side, height: side,
      ...(thing.standing ? { standing: true } : {}),
    }
    const drawn = drawnTile(box, { opacity: 1, gone: () => gone, loaded, keepsShape: true }, 0, -((thing.turn ?? 0) * Math.PI) / 180)
    drawn.object.userData.thing = index
    group.add(drawn.object)
    made.push(drawn)
  }
  return {
    group,
    dispose() {
      gone = true
      for (const each of made) each.dispose()
    },
  }
}
