/**
 * The art maps and characters are drawn with. A map's tiles name their models in the world's
 * catalog, each loaded once and shared by every map; people are Kenney's Animated Characters
 * Bundle. A copy of the game without the art has none, and the map is drawn in plain blocks
 * instead; a model that fails to load leaves only its own tiles plain.
 *
 * One world unit is one 5-foot square. Things are sized by how wide they are, which is what a
 * square holds: a person is as wide as a real one, and stands as tall as the body's own
 * proportions make it. A kit piece that tiles with its neighbors keeps the kit's own unit.
 */
import {
  AnimationMixer, Box3, Cache, InstancedMesh, LoopRepeat, Matrix4, Mesh, MeshLambertMaterial, Quaternion, SRGBColorSpace, TextureLoader, Vector3,
  type AnimationAction, type AnimationClip, type BufferGeometry, type Group, type Material, type Object3D, type SkinnedMesh,
} from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneRigged } from 'three/addons/utils/SkeletonUtils.js'
import { cellOf, drawnAt, mapSize, placedAt } from '../utils/map.ts'
import type { GameMap, MovedPart, TileArt } from '../types/map/map.ts'
import type { Vec } from '../types/grid.ts'
import { appUrl } from '../dom/url.ts'
import { LOOK_BODIES, LOOK_SKINS } from '../config/look.ts'
import type { Look } from '../types/creation.ts'
import { pawn } from './pawn.ts'
import { drawnStyle } from '../utils/token.ts'
import { cellPoint } from './cells.ts'

const FEET_PER_SQUARE = 5
const PEOPLE = 'kenney/animated-characters'

/** A mesh of a model, and where it sits once the model is centered on its square and scaled. */
type Part = { geometry: BufferGeometry; material: Material | Material[]; matrix: Matrix4 }
type Piece = Part[]

/** A drawn map: what to add to the scene, which tiles it drew, and which square each drawn instance stands on, for picking. */
export type DrawnMap = {
  objects: Object3D[]
  /** The tiles drawn here with their art. Any other tile on the map is the map scene's to draw plain. */
  drew: ReadonlySet<string>
  squareOf(object: Object3D, instance: number | undefined): Vec | null
  /** Which of the map's things a drawn instance is, by its place in the map's list; null for anything else. */
  thingOf(object: Object3D, instance: number | undefined): number | null
  dispose(): void
}

/** How wide a person of ordinary build stands at rest, arms at their sides: 20.5 inches. */
const HUMAN_WIDTH_FEET = 20.5 / 12
/** Where a character's eyes are, as a share of its height. */
const EYES_AT = 0.93
const BODIES = LOOK_BODIES.map(body => body.id)
const SKINS = LOOK_SKINS.map(skin => skin.id)
/** At or above this many squares a second a character runs rather than walks. */
const RUN_FROM_SQUARES_PER_SECOND = 1.5
/** The squares a second each cycle is drawn for: one walking step cycle covers a square, a running one two. */
const SQUARES_PER_CYCLE = { walk: 1, run: 2 }
const CROSSFADE_SECONDS = 0.2

export type Character = {
  readonly root: Object3D
  /** Shows the character moving at `squaresPerSecond`: walking, running when that is quick, or standing still at 0. */
  move(squaresPerSecond: number): void
  update(seconds: number): void
}

export type Art = {
  /** How high a character's eyes are, in squares. */
  readonly eyeHeight: number
  /** Draws a map's tiles with the models the catalog names for them. */
  drawMap(map: GameMap): Promise<DrawnMap>
  /** A character with a look, or one to stand for whoever `seed` names: the same seed always gives the same body and skin. */
  character(seed: string, look?: Look): Character
}

/** The size of the box a body fills in a clip's first pose. Leaves the body at rest again. */
function standingSize(model: Object3D, clip: AnimationClip): Vector3 {
  const mixer = new AnimationMixer(model)
  mixer.clipAction(clip).play()
  mixer.update(0)
  model.updateMatrixWorld(true)
  // A rigged body's cached box is its bind pose; the pose it stands in is measured afresh.
  model.traverse(part => {
    if ((part as SkinnedMesh).isSkinnedMesh) {
      ;(part as SkinnedMesh).skeleton.update()
      ;(part as SkinnedMesh).computeBoundingBox()
    }
  })
  const size = new Box3().setFromObject(model).getSize(new Vector3())
  mixer.stopAllAction()
  mixer.uncacheRoot(model)
  return size
}

function sizeOf(model: Object3D): Vector3 {
  model.updateMatrixWorld(true)
  return new Box3().setFromObject(model).getSize(new Vector3())
}

/** How much a model is scaled to be drawn as its tile's art says. */
function scaleFor(model: Object3D, art: TileArt): number {
  if (art.feetPerUnit !== undefined) return art.feetPerUnit / FEET_PER_SQUARE
  const size = sizeOf(model)
  return (art.feet ?? FEET_PER_SQUARE) / FEET_PER_SQUARE / Math.max(size.x, size.z)
}

const UP = new Vector3(0, 1, 0)
const RADIANS = Math.PI / 180

/** A model with a part of it moved as its tile's art says, a copy, for the model is shared; itself where nothing moves, or it has no such part. */
function movedModel(model: Object3D, moved: MovedPart | undefined, scale: number): Object3D {
  if (!moved || !model.getObjectByName(moved.part)) return model
  const copy = model.clone()
  const part = copy.getObjectByName(moved.part)!
  const alone = part.clone()
  alone.position.set(0, 0, 0)
  const hinge = new Vector3(new Box3().setFromObject(alone).max.x, 0, 0)
  const angle = -(moved.turn ?? 0) * RADIANS
  part.position.add(hinge).sub(hinge.clone().applyAxisAngle(UP, angle))
  part.position.y += (moved.raise ?? 0) / FEET_PER_SQUARE / scale
  part.rotation.y += angle
  part.rotation.x -= (moved.tip ?? 0) * RADIANS
  copy.updateMatrixWorld(true)
  return copy
}

/** A model's parts, centered on its square as it is with nothing moved, so a door opens where it stood. */
function pieceOf(model: Object3D, scale: number, moved?: MovedPart): Piece {
  model.updateMatrixWorld(true)
  const box = new Box3().setFromObject(model)
  const center = box.getCenter(new Vector3())
  const toSquare = new Matrix4().makeScale(scale, scale, scale).multiply(new Matrix4().makeTranslation(-center.x, -box.min.y, -center.z))
  const parts: Piece = []
  movedModel(model, moved, scale).traverse(part => {
    if (part instanceof Mesh) parts.push({ geometry: part.geometry, material: part.material, matrix: toSquare.clone().multiply(part.matrixWorld) })
  })
  return parts
}

/** Every placement of a piece as instanced meshes, one per part of the piece. */
function instance(piece: Piece, placements: readonly Matrix4[]): InstancedMesh[] {
  if (placements.length === 0) return []
  return piece.map(part => {
    const mesh = new InstancedMesh(part.geometry, part.material, placements.length)
    const placed = new Matrix4()
    placements.forEach((placement, index) => mesh.setMatrixAt(index, placed.multiplyMatrices(placement, part.matrix)))
    mesh.computeBoundingSphere()
    return mesh
  })
}

/** Where a piece stands: at x, z on the ground, turned `degrees` clockwise seen from above, `lift` squares up, `scale` times its size. */
const at = (x: number, z: number, degrees = 0, lift = 0, scale = 1): Matrix4 =>
  new Matrix4().compose(new Vector3(x, lift, z), new Quaternion().setFromAxisAngle(UP, (-degrees * Math.PI) / 180), new Vector3(scale, scale, scale))

const hash = (text: string): number => [...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7)

export async function loadArt(): Promise<Art | null> {
  // A pack's models all name the same texture file, which is then fetched once rather than once a model.
  Cache.enabled = true
  const gltf = new GLTFLoader()
  const fbx = new FBXLoader()
  const clipOf = async (name: string, pattern: RegExp): Promise<AnimationClip> => {
    const clip = (await fbx.loadAsync(appUrl(`${PEOPLE}/animations/${name}.fbx`).href)).animations.find(each => pattern.test(each.name))
    if (!clip) throw new Error(`${name}.fbx has no ${pattern} clip`)
    return clip
  }

  // Each Kenney pack paints every model from one texture, so a pack's models share their materials instead of one copy each.
  const materials = new Map<string, Material>()
  const shared = (pack: string, material: Material): Material => {
    const key = `${pack}/${material.name}`
    const kept = materials.get(key)
    if (kept) return kept
    materials.set(key, material)
    return material
  }
  const models = new Map<string, Promise<Object3D | null>>()
  const model = (pack: string, name: string): Promise<Object3D | null> => {
    const key = `${pack}/${name}`
    let loading = models.get(key)
    if (!loading) {
      loading = gltf.loadAsync(appUrl(`kenney/${pack}/models/${name}.glb`).href).then(
        loaded => {
          loaded.scene.traverse(part => {
            if (part instanceof Mesh) part.material = Array.isArray(part.material) ? part.material.map(each => shared(pack, each)) : shared(pack, part.material)
          })
          return loaded.scene
        },
        () => null,
      )
      models.set(key, loading)
    }
    return loading
  }

  try {
    const [idle, walk, run, bodies] = await Promise.all([
      clipOf('idle', /idle/i), clipOf('walk', /walk/i), clipOf('run', /run/i),
      Promise.all(BODIES.map(file => fbx.loadAsync(appUrl(`${PEOPLE}/models/${file}.fbx`).href))),
    ])
    const sized = bodies.map(body => {
      const size = standingSize(body, idle)
      const scale = HUMAN_WIDTH_FEET / FEET_PER_SQUARE / size.x
      return { model: body, scale, height: size.y * scale }
    })
    const skins = new Map<string, MeshLambertMaterial>()
    const textures = new TextureLoader()
    const skin = (name: string): MeshLambertMaterial => {
      let material = skins.get(name)
      if (!material) {
        const texture = textures.load(appUrl(`${PEOPLE}/skins/${name}.png`).href)
        texture.colorSpace = SRGBColorSpace
        material = new MeshLambertMaterial({ map: texture })
        skins.set(name, material)
      }
      return material
    }
    return {
      eyeHeight: Math.max(...sized.map(body => body.height)) * EYES_AT,
      drawMap: map => drawMap(map, model),
      // A character stands as a token on a pawn unless it is given a 3D figure; a creature, with no look, as a person.
      character: (seed, look) => (look?.figure === 'pawn'
        ? pawn(look.token ? appUrl(look.token).href : null, drawnStyle(look.token || null, look.style))
        : character(seed, look, sized, skin, { idle, walk, run })),
    }
  } catch {
    return null
  }
}

/** The instances of one model drawn for one tile: the piece, where each stands, and the cell each stands for. */
type Batch = { piece: Piece; placements: Matrix4[]; cells: Vec[]; things: (number | null)[] }

async function drawMap(map: GameMap, model: (pack: string, name: string) => Promise<Object3D | null>): Promise<DrawnMap> {
  const { width, height } = mapSize(map)
  const arts = Object.entries(map.tiles).flatMap(([id, tile]) => (tile.art ? [{ id, art: tile.art }] : []))
  const loaded = new Map<string, { main: Object3D; lone: Object3D | null }>()
  await Promise.all(arts.map(async ({ id, art }) => {
    const [main, lone] = await Promise.all([model(art.pack, art.model), art.lone ? model(art.pack, art.lone) : null])
    if (main) loaded.set(id, { main, lone })
  }))

  const batches = new Map<string, Batch>()
  const batch = (tile: string, which: 'main' | 'lone'): Batch | null => {
    const key = `${tile}/${which}`
    let found = batches.get(key)
    const art = map.tiles[tile]?.art
    const object = loaded.get(tile)?.[which]
    if (!found && art && object) {
      found = { piece: pieceOf(object, scaleFor(object, art), art.moved), placements: [], cells: [], things: [] }
      batches.set(key, found)
    }
    return found ?? null
  }
  const liftOf = (art: TileArt): number => (art.lift ?? 0) / FEET_PER_SQUARE

  // The ground lies under the whole map, each of its pieces covering as many squares as it is wide,
  // and none on a square that is not drawn: off a Super Tile the scene holds, or of unbuilt rock.
  // Where a piece would reach onto such a square, each drawn square it covers gets the piece shrunk
  // to one square instead, so a wall beside the rock still stands on the ground.
  // A level with a background picture has it in place of the ground's pieces (background.ts).
  // On hexes the ground is the hexes' own shape in the ground's color (cells.ts): square ground pieces do not tile them.
  const groundArt = map.background || map.grid.type === 'hex' ? undefined : map.tiles[map.ground]?.art
  const ground = batch(map.ground, 'main')
  if (groundArt && ground) {
    const size = sizeOf(loaded.get(map.ground)!.main).multiplyScalar(scaleFor(loaded.get(map.ground)!.main, groundArt))
    const across = Math.max(1, Math.round(size.x))
    const down = Math.max(1, Math.round(size.z))
    const lift = liftOf(groundArt)
    const shrunk = new Matrix4().makeScale(1 / across, 1, 1 / down)
    for (let y = 0; y < height; y += down) {
      for (let x = 0; x < width; x += across) {
        // A piece reaching past the map's box overhangs it, as the last of a row may.
        const covered: Vec[] = []
        for (let dy = 0; dy < down && y + dy < height; dy++) for (let dx = 0; dx < across && x + dx < width; dx++) covered.push({ x: x + dx, y: y + dy })
        const drawn = covered.filter(cell => drawnAt(map, cell))
        if (drawn.length === covered.length) ground.placements.push(at(x + across / 2, y + down / 2, 0, lift))
        else for (const cell of drawn) ground.placements.push(at(cell.x + 0.5, cell.y + 0.5, 0, lift).multiply(shrunk))
      }
    }
  }

  const holds = (x: number, y: number, tile: string): boolean => placedAt(map, { x, y })?.some(placed => placed.tile === tile) ?? false
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (const placed of placedAt(map, { x, y }) ?? []) {
        const art = map.tiles[placed.tile]?.art
        if (!art || !loaded.has(placed.tile)) continue
        const place = (which: 'main' | 'lone', degrees: number): void => {
          const into = batch(placed.tile, which)
          const middle = cellPoint(map.grid, { x, y })
          into?.placements.push(at(middle.x, middle.z, degrees, liftOf(art)))
          into?.cells.push({ x, y })
        }
        const turn = (placed.turn ?? 0) + (art.varies ? 90 * (hash(`${x},${y}`) % 4) : 0)
        if (!art.joins) {
          place('main', turn)
          continue
        }
        // A joining tile is drawn as a length running each way it runs on to a neighbor, and alone where it runs on neither way.
        const eastWest = holds(x - 1, y, placed.tile) || holds(x + 1, y, placed.tile)
        const northSouth = holds(x, y - 1, placed.tile) || holds(x, y + 1, placed.tile)
        if (eastWest) place('main', 0)
        if (northSouth) place('main', 90)
        if (!eastWest && !northSouth) place(loaded.get(placed.tile)?.lone ? 'lone' : 'main', turn)
      }
    }
  }

  // Things stand where they were put, anywhere in a square, and count as the square they stand in; one with art of its own
  // is drawn from it instead (scene-tiles.ts).
  for (const [index, thing] of map.things.entries()) {
    const art = thing.src ? undefined : map.tiles[thing.tile]?.art
    const into = art && loaded.has(thing.tile) ? batch(thing.tile, 'main') : null
    if (!art || !into) continue
    const turn = (thing.turn ?? 0) + (art.varies ? 90 * (hash(`${thing.x},${thing.y}`) % 4) : 0)
    into.placements.push(at(thing.x, thing.y, turn, liftOf(art), thing.scale))
    into.cells.push(cellOf(thing))
    into.things[into.placements.length - 1] = index
  }

  const squares = new Map<Object3D, Vec[]>()
  const thingsDrawn = new Map<Object3D, (number | null)[]>()
  const objects: Object3D[] = []
  for (const { piece, placements, cells, things } of batches.values()) {
    for (const mesh of instance(piece, placements)) {
      // The ground's pieces stand for no one square: a ray that lands on them is placed by where it lands.
      if (cells.length === placements.length) squares.set(mesh, cells)
      thingsDrawn.set(mesh, things)
      objects.push(mesh)
    }
  }
  return {
    objects,
    drew: new Set(loaded.keys()),
    squareOf: (object, index) => (index === undefined ? null : (squares.get(object)?.[index] ?? null)),
    thingOf: (object, index) => (index === undefined ? null : (thingsDrawn.get(object)?.[index] ?? null)),
    dispose() {
      // The models' geometry and materials are shared by every map; only what this map made is freed here.
      for (const object of objects) (object as InstancedMesh).dispose()
    },
  }
}

function character(
  seed: string,
  look: Look | undefined,
  bodies: { model: Group; scale: number }[],
  skin: (name: string) => MeshLambertMaterial,
  clips: Record<'idle' | 'walk' | 'run', AnimationClip>,
): Character {
  const choice = hash(seed)
  const chosenBody = look ? BODIES.indexOf(look.body) : -1
  const body = bodies[chosenBody >= 0 ? chosenBody : choice % bodies.length]!
  const model = cloneRigged(body.model)
  model.scale.multiplyScalar(body.scale)
  // The bodies face south as drawn; a character at rest faces north.
  model.rotation.y = Math.PI
  const material = skin(look && SKINS.includes(look.skin) ? look.skin : SKINS[(choice >>> 3) % SKINS.length]!)
  model.traverse(part => {
    if (part instanceof Mesh) {
      part.material = material
      // A rigged body moves away from the box it was measured in, so it is never culled for leaving it.
      if ((part as SkinnedMesh).isSkinnedMesh) part.frustumCulled = false
    }
  })

  const mixer = new AnimationMixer(model)
  const actions: Record<'idle' | 'walk' | 'run', AnimationAction> = {
    idle: mixer.clipAction(clips.idle),
    walk: mixer.clipAction(clips.walk),
    run: mixer.clipAction(clips.run),
  }
  for (const action of Object.values(actions)) action.setLoop(LoopRepeat, Infinity)
  let playing = actions.idle
  playing.play()
  mixer.update(0)

  return {
    root: model,
    move(squaresPerSecond) {
      const gait = squaresPerSecond <= 0 ? 'idle' : squaresPerSecond >= RUN_FROM_SQUARES_PER_SECOND ? 'run' : 'walk'
      const next = actions[gait]
      next.timeScale = gait === 'idle' ? 1 : squaresPerSecond / SQUARES_PER_CYCLE[gait]
      if (next === playing) return
      next.reset().play()
      playing.crossFadeTo(next, CROSSFADE_SECONDS, false)
      playing = next
    },
    update(seconds) {
      mixer.update(seconds)
    },
  }
}
