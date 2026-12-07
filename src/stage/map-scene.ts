/**
 * A map drawn on the stage, and a pawn for every character standing on it. With the game's art
 * each tile is drawn with the model the catalog names for it and each pawn is an animated
 * person, walking or running as it moves; without it, or for a tile whose model is missing, a
 * tile is a plain block or a flat square of its color, and each pawn a capsule. Either way a
 * faint grid of squares lies over the ground, a pawn glides from cell to cell and faces the way
 * its character does. Nothing at all is drawn in a cell off the scene's Super Tiles or of unbuilt
 * rock (`drawnAt`), so a dungeon's rooms stand in the dark.
 *
 * The ways on the level stand on their squares as plain shapes of their own colors, which a ray
 * picks: stairs as steps, a door as a frame, a teleporter as a ring of light and an elevator as a
 * platform between posts. Its exits, the cells off it that lead on, are drawn as faint squares: one
 * picked is walked onto, and so is the exit nearest a point picked beyond the map's edge, which leads
 * on to the scene there.
 *
 * One world unit is one square's width; x runs east, z runs south, y is up. The map's cell
 * (x, y) is centered on the ground where cells.ts says, at x + 0.5, y + 0.5 for a square. Pawns that share a square, as characters and
 * creatures may while exploring, stand apart in it, so none hides another.
 */
import {
  BoxGeometry, BufferGeometry, CapsuleGeometry, CircleGeometry, DirectionalLight, DoubleSide,
  EdgesGeometry, Group, HemisphereLight, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry,
  Plane, RingGeometry, Vector3, type Intersection, type Material, type Object3D, type Raycaster,
} from 'three'
import { heightStep } from '../utils/height.ts'
import { headingOf } from '../utils/facing.ts'
import type { Facing, Standing, Vec } from '../types/grid.ts'
import { cellOf, isOpen, mapSize, waysStanding } from '../utils/map.ts'
import type { Space } from '../types/footprint.ts'
import { centerOf, takenOn } from '../utils/footprint.ts'
import type { GameMap } from '../types/map/map.ts'
import type { CreatureKind } from '../types/creature.ts'
import type { Disposition } from '../types/disposition.ts'
import type { ActorView } from '../types/protocol/server.ts'
import type { Art, Character, DrawnMap } from './art.ts'
import { backgroundOf } from './background.ts'
import { cellPoint, chasmShape, groundShape, hexEdges, pointCell } from './cells.ts'
import { propLooksOf, sceneTilesOf } from './scene-tiles.ts'
import { hideUnexplored, type Sight } from './fog.ts'
import { FLOOR_COLOR, plainTiles, squaresTexture, wayShape } from './plain-shapes.ts'
import { createRings } from './rings.ts'
import type { Stage, StageScene } from './render-host.ts'
import { statusMarkers } from './status-markers.ts'
import type { Picked } from '../utils/route.ts'
import type { Area, Ground } from '../types/view.ts'

export { squaresTexture }

export type MapScene = StageScene & {
  /** How high a character's eyes are, for first person. */
  readonly eyeHeight: number
  /** The area a player can look across: for now, the whole map. */
  readonly viewable: Area
  /** Puts these characters on the map in place of whoever was drawn. `selfId` is the player's own. */
  setActors(actors: readonly ActorView[], selfId: string): void
  addActor(actor: ActorView): void
  /**
   * Moves a character to a cell and a height above the floor, in feet, and turns it, gliding there over `glideMs`; 0 puts it there at
   * once. One that leapt arcs on its way, `leap` feet high at the top.
   */
  moveActor(id: string, to: Standing & { elevation?: number }, glideMs: number, leap?: number): void
  /** Turns a character where it stands. */
  turnActor(id: string, facing: Facing): void
  /** Lays a character on its back where it stands, down, or stands it up again. */
  layActor(id: string, down: boolean): void
  /** A character or a creature hiding: drawn faint, or not drawn and not picked at all; null shows it again. */
  hideActor(id: string, how: 'faint' | 'gone' | null): void
  removeActor(id: string): void
  /** Draws a character's or a creature's conditions over it, by their icons' addresses (status-markers.ts); none, nothing. */
  markActor(id: string, icons: readonly string[]): void
  /** First person hides the player's own character, which would otherwise fill the view from inside. */
  showSelf(visible: boolean): void
  /** Calls `listener` with where the player's own character is drawn, and how high, each time that changes. */
  onSelfMoved(listener: (at: Ground & { y: number }) => void): void
  /** What a ray from the camera lands on: a square of floor, or a thing or another character to walk up to. */
  pick(ray: Raycaster): Picked | null
  /** Marks the square the player's character is walking to, or clears the mark. */
  markDestination(cell: Vec | null): void
  /** What a ray from the camera lands on, if it is a character, a creature or a thing: which one, and the ground it stands on. */
  identify(ray: Raycaster): Identified | null
  /** Rings what has been selected (rings.ts): characters and creatures, by id, or a point of the ground; null, nothing. */
  markSelected(mark: { actors: readonly string[] } | Ground | null): void
  /** Where a character's or a creature's pawn is drawn now, by its id, in squares; null for none on the map. */
  positionOf(id: string): { x: number; y: number; z: number } | null
  /** Rings each target by its id, the first being the one the player's verbs are taken on, following each as it moves; none, no rings. */
  markTarget(ids: readonly string[]): void
  /** Shows something on the map that is not part of it, under a name, such as the builder's copy following the pointer; null takes it away. */
  showExtra(name: string, object: Object3D | null): void
  /** Hides what is drawn in the squares a sight says were never explored, and shows again what an earlier one hid; null hides nothing. */
  hideUnexplored(sight: Sight | null): void
}

/** A character or creature by its id, one of the map's things by its place in the list, or one of its ways by its id, and where it stands. */
type Identified = ({ actor: string } | { thing: number } | { way: string }) & { at: Ground }

/** A Medium creature in a 5-foot square: a little over half the square wide, its eyes near the top. */
/** The ground, level with the floor, where a point beyond the map's edge is picked. */
const GROUND_PLANE = new Plane(new Vector3(0, 1, 0), 0)

const PAWN_RADIUS = 0.28
/** Where in a square the pawns sharing it stand, by how many do, from its middle in squares; past four they take the corners again. */
const SHARED_SPOTS: readonly (readonly Ground[])[] = [
  [{ x: 0, z: 0 }],
  [{ x: -0.22, z: 0 }, { x: 0.22, z: 0 }],
  [{ x: -0.22, z: -0.2 }, { x: 0.22, z: -0.2 }, { x: 0, z: 0.22 }],
  [{ x: -0.22, z: -0.22 }, { x: 0.22, z: -0.22 }, { x: -0.22, z: 0.22 }, { x: 0.22, z: 0.22 }],
]
const MIDDLE: Ground = { x: 0, z: 0 }
/** How long a pawn takes to make room in its square for another, in milliseconds. */
const MAKE_ROOM_MS = 150
const PAWN_HEIGHT = 1.05
/** How high a rider sits on its mount, in the scene's units for each square across the mount's space. */
const MOUNT_SEAT = 0.45
const EYE_HEIGHT = 0.9
/** How much of a hiding pawn shows, drawn for those who may see it. */
const FAINT_OPACITY = 0.4
/** How far a pawn lying down is raised, in squares, so its back rests on the floor rather than in it. */
const LYING_LIFT = 0.12
const NOSE = { width: 0.16, height: 0.12, depth: 0.2 }
const SELF_COLOR = 0xd9a441
const OTHER_COLOR = 0x6fb3d9
const NOSE_COLOR = 0x20242c
const MARK = { inner: 0.3, outer: 0.44, color: 0xe0b057, lift: 0.02 }

/** A chasm's rock sides and its floor, drawn where no art is (owner, 2026-11-30). */
const [CHASM_SIDE, CHASM_FLOOR] = ['#4b4f58', '#1c1e24']
/** How strongly the grid shows over a ground drawn with art, and over a plain one. */
const GRID_OVER_ART = 0.35
const GRID_OVER_PLAIN = 1
/** Where the grid's lines lie: above any flat tile on the ground, below anything that stands up from it. */
const GRID_LIFT = 0.01
/** A character that stops for this long between steps stands still; a shorter stop does not break its stride. */
const STRIDE_KEPT_SECONDS = 0.15
/** How often characters who are only standing about are drawn: their idle is small. */
const IDLE_FRAME_MS = 1000 / 15

type Pawn = {
  /** The square it stands on, or glides to: the north-west one of its space. */
  cell: Vec
  /** How many squares across its space is; it is drawn as large (owner, 2026-11-28: the SRD's Space). */
  size: number
  body: Group
  /** What is drawn of it, and the capsule a ray picks it by first: all of it lies down when it is down; its rings stay flat. */
  figure: Group
  /** The animated person drawn for the pawn, when there is art for one. */
  character: Character | null
  from: Ground
  to: Ground
  /** How high it glides from and to, in the scene's units: a square's side to a height step. */
  fromY: number
  toY: number
  /** Its shadow on the floor, shown while it is above it. */
  shadow: Mesh
  progress: number
  glideMs: number
  /** How high it arcs at its glide's middle, in the scene's units, as one leaping does. */
  arc: number
  /** The creature it rides, on whose back it is drawn wherever that goes (world/mounts.ts); null for one on its own feet. */
  mount: string | null
  /** How long the pawn has been still since it last glided. */
  stillFor: number
  /** How it stands toward the players' characters, which colors its target ring. */
  disposition: Disposition
}

const EXIT = { color: 0xe0b057, opacity: 0.4, inset: 0.04 }

/** Where each kind of creature starts is marked, while building, by a ring of this color. */
const START_COLOR: Readonly<Record<CreatureKind, number>> = { npc: 0x6fb3d9, animal: 0x7fc98a, monster: 0xd9534f }
/** A region on the level is marked, while building, by a faint sheet over its squares with its edge drawn; a light by a ring of lamplight. */
const REGION = { color: 0xb48cff, opacity: 0.16, lift: 0.04 }
const LAMP = { color: 0xffd36b, inner: 0.18, outer: 0.32, lift: 0.05 }
const SOUND_COLOR = 0x6fb3d9

/**
 * The map's scene, drawn with `art` and the map as `drawn` with it, or plain where either is
 * missing. With `starts`, where each of the map's creatures starts is marked with a ring, each region on the level is marked,
 * and each light and sound ringed.
 */
export function mapScene(map: GameMap, art: Art | null, drawn: DrawnMap | null, starts = false, exits: readonly Vec[] = [], squeezes = false): MapScene {
  const { width, height } = mapSize(map)
  const root = new Group()
  let stage: Stage | null = null
  let selfId: string | null = null
  let selfShown = true
  let selfMoved: (at: Ground & { y: number }) => void = () => {}
  const pawns = new Map<string, Pawn>()
  /** The squares a pawn's space takes up standing on a square: all of them, or squeezed into an opening, only those (owner, 2026-11-28). */
  const takenAt = (cell: Vec, size: number): Space => takenOn(map, { at: cell, size }, squeezes)
  /** Where a pawn stands: the middle of the squares it takes up, drawn as large as its space all the same. */
  const middleAt = (cell: Vec, size: number): Ground => {
    if (map.grid.type === 'hex') return cellPoint(map.grid, cell)
    const { x, y } = centerOf(takenAt(cell, size))
    return { x, z: y }
  }
  /** What is shown on the map that is not part of it, by name; none of it is this scene's to free. */
  const extras = new Map<string, Object3D>()
  /** Shows again what the fog last hid. */
  let unhide = (): void => {}

  // The ground is the level's background picture, or else the ground tile's art, or a flat shape of its color, over the squares
  // that are drawn. The grid lies over it, and a ray finds a square on the grid.
  const squaresShape = groundShape(map)
  const background = backgroundOf(map, squaresShape, () => stage?.invalidate())
  const groundDrawn = !background && (drawn?.drew.has(map.ground) ?? false)
  const groundSkin = new MeshLambertMaterial({ color: map.tiles[map.ground]?.color ?? FLOOR_COLOR })
  const squares = squaresTexture(1, 1, true)
  const overArt = groundDrawn || background !== null
  const gridSkin = new MeshBasicMaterial({ map: squares, transparent: true, opacity: overArt ? GRID_OVER_ART : GRID_OVER_PLAIN, depthWrite: false })
  const ground = background ? new Mesh(background.geometry, background.material) : new Mesh(squaresShape, groundSkin)
  ground.visible = !groundDrawn
  // On hexes, the grid is their edges, and the ground a ray finds a hex on is not drawn over the ground again.
  const grid = new Mesh(squaresShape, map.grid.type === 'hex' ? new MeshBasicMaterial({ visible: false }) : gridSkin)
  grid.position.y = GRID_LIFT
  const hexLines = new LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: gridSkin.opacity })
  if (map.grid.type === 'hex') grid.add(new LineSegments(hexEdges(map), hexLines))
  const grounds = [ground]
  const grids = [grid]
  // A chasm's sides and floor, in rock (owner, 2026-11-30), facing either way.
  const chasm = chasmShape(map)
  const chasms = [new Mesh(chasm.sides, new MeshLambertMaterial({ color: CHASM_SIDE, side: DoubleSide })),
    new Mesh(chasm.floors, new MeshLambertMaterial({ color: CHASM_FLOOR, side: DoubleSide }))]

  // The level's Tiles, Foundry's pictures, lying on the floor or standing (scene-tiles.ts).
  const sceneTiles = sceneTilesOf(map, () => stage?.invalidate())
  const propLooks = propLooksOf(map, () => stage?.invalidate())
  /** The nearest hit among `objects` and the props drawn from art of their own. */
  const nearest = (ray: Raycaster, objects: Object3D[]): Intersection | undefined =>
    [...ray.intersectObjects(objects, false), ...ray.intersectObject(propLooks.group, true)].sort((a, b) => a.distance - b.distance)[0]
  /** Which of the map's things a part of a prop drawn from its own art is, by its place in the list; null for none. */
  const lookOf = (object: Object3D): number | null => {
    for (let at: Object3D | null = object; at; at = at.parent) if (typeof at.userData.thing === 'number') return at.userData.thing
    return null
  }
  const plain = plainTiles(map, drawn)
  const solids: Object3D[] = [...(drawn?.objects ?? []), plain.mesh]
  const squareOf = (object: Object3D, instance: number | undefined): Vec | null =>
    instance === undefined ? null : object === plain.mesh ? (plain.cells[instance] ?? null) : (drawn?.squareOf(object, instance) ?? null)

  const sun = new DirectionalLight(0xffffff, 1.6)
  sun.position.set(-6, 12, 8)
  const mark = new Mesh(new RingGeometry(MARK.inner, MARK.outer, 24), new MeshBasicMaterial({ color: MARK.color }))
  mark.rotation.x = -Math.PI / 2
  mark.visible = false
  const rings = createRings(root, id => pawns.get(id))
  root.add(...grounds, ...grids, ...chasms, ...solids, sceneTiles.group, propLooks.group, mark, sun, new HemisphereLight(0xdfe6f0, 0x20242c, 1.2))
  const startRing = new RingGeometry(MARK.inner, MARK.outer, 24)
  const startSkins = new Map<CreatureKind, MeshBasicMaterial>()
  for (const creature of starts ? map.creatures : []) {
    let skin = startSkins.get(creature.kind)
    if (!skin) startSkins.set(creature.kind, (skin = new MeshBasicMaterial({ color: START_COLOR[creature.kind] })))
    const ring = new Mesh(startRing, skin)
    ring.rotation.x = -Math.PI / 2
    const middle = cellPoint(map.grid, creature)
    ring.position.set(middle.x, MARK.lift, middle.z)
    root.add(ring)
  }
  const regionSheet = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const regionEdge = new EdgesGeometry(regionSheet)
  const regionSkin = new MeshBasicMaterial({ color: REGION.color, transparent: true, opacity: REGION.opacity, depthWrite: false })
  const regionLine = new LineBasicMaterial({ color: REGION.color })
  for (const { area } of starts ? map.regions.filter(region => region.level === map.level) : []) {
    const marked = new Group().add(new Mesh(regionSheet, regionSkin), new LineSegments(regionEdge, regionLine))
    marked.scale.set(area.width, 1, area.height)
    marked.position.set(area.x + area.width / 2, REGION.lift, area.y + area.height / 2)
    root.add(marked)
  }
  // While building, each light is ringed; how the level is lit is shaded for one who directs it (fog.ts).
  const lampRing = new RingGeometry(LAMP.inner, LAMP.outer, 24).rotateX(-Math.PI / 2)
  const lampSkin = new MeshBasicMaterial({ color: LAMP.color })
  const soundSkin = new MeshBasicMaterial({ color: SOUND_COLOR })
  for (const [at, skin] of starts ? [...map.lights.map(each => [each, lampSkin] as const), ...map.sounds.map(each => [each, soundSkin] as const)] : []) {
    const ring = new Mesh(lampRing, skin)
    ring.position.set(cellPoint(map.grid, at).x, LAMP.lift, cellPoint(map.grid, at).z)
    root.add(ring)
  }

  // The ways on the level, each a shape a ray picks, and the exits off it, each a faint square.
  const wayBox = new BoxGeometry(1, 1, 1)
  const waySkins = new Map<string, Material>()
  const waySkin = (color: number, glow = false): Material => {
    const id = `${color}${glow ? 'glow' : ''}`
    let made = waySkins.get(id)
    if (!made) {
      made = glow ? new MeshBasicMaterial({ color, transparent: true, opacity: 0.45, side: DoubleSide, depthWrite: false }) : new MeshLambertMaterial({ color })
      waySkins.set(id, made)
    }
    return made
  }
  const wayGroups = waysStanding(map).map(({ way, at }) => {
    const leadsTo = way.kind === 'stairs' ? (way.to.way ? map.ways.find(each => each.id === way.to.way) : null) : null
    const down = way.kind === 'stairs' && !way.to.scene &&
      ((leadsTo && leadsTo.kind === 'stairs' && leadsTo.at.level < map.level) || (way.to.level ?? map.level) < map.level)
    const shape = wayShape(way, down, { box: wayBox, skin: waySkin })
    shape.position.set(cellPoint(map.grid, at).x, 0, cellPoint(map.grid, at).z)
    return shape
  })
  const wayParts = wayGroups.flatMap(group => group.children)
  const exitShape = new PlaneGeometry(1 - 2 * EXIT.inset, 1 - 2 * EXIT.inset)
  const exitSkin = new MeshBasicMaterial({ color: EXIT.color, transparent: true, opacity: EXIT.opacity, depthWrite: false })
  const exitMarks = exits.map(cell => {
    const mark = new Mesh(exitShape, exitSkin)
    mark.rotation.x = -Math.PI / 2
    mark.position.set(cellPoint(map.grid, cell).x, GRID_LIFT, cellPoint(map.grid, cell).z)
    return mark
  })
  if (wayGroups.length) root.add(...wayGroups)
  if (exitMarks.length) root.add(...exitMarks)

  /** A point picked on the ground beyond the map's edge: the exit nearest it, to walk onto and on to the scene there; null for none. */
  const beyondEdge = (ray: Raycaster): Picked | null => {
    const point = ray.ray.intersectPlane(GROUND_PLANE, new Vector3())
    if (!point || !exits.length) return null
    const cell = pointCell(map.grid, point)
    const { width, height } = mapSize(map)
    if (cell.x >= 0 && cell.y >= 0 && cell.x < width && cell.y < height) return null
    const away = (each: Vec): number => Math.max(Math.abs(each.x - cell.x), Math.abs(each.y - cell.y))
    const nearest = exits.reduce((best, each) => (away(each) < away(best) ? each : best))
    return { cell: { x: nearest.x, y: nearest.y }, beside: false }
  }

  const capsule = new CapsuleGeometry(PAWN_RADIUS, PAWN_HEIGHT - 2 * PAWN_RADIUS)
  // Under a character above the floor, a shadow, so how high it is reads from any angle.
  const shadowShape = new CircleGeometry(PAWN_RADIUS * 1.4, 24)
  const shadowSkin = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
  const nose = new BoxGeometry(NOSE.width, NOSE.height, NOSE.depth)
  const selfSkin = new MeshLambertMaterial({ color: SELF_COLOR })
  const otherSkin = new MeshLambertMaterial({ color: OTHER_COLOR })
  const noseSkin = new MeshLambertMaterial({ color: NOSE_COLOR })
  const owned: { dispose(): void }[] = [
    squares, squaresShape, groundSkin, gridSkin, plain.mesh.geometry, plain.mesh.material, plain.mesh,
    mark.geometry, mark.material, rings,
    capsule, nose, selfSkin, otherSkin, noseSkin, startRing, ...startSkins.values(), shadowShape, shadowSkin,
    regionSheet, regionEdge, regionSkin, regionLine, lampRing, lampSkin, soundSkin,
    wayBox, ...waySkins.values(), exitShape, exitSkin,
    ...wayParts.flatMap(part => (part instanceof Mesh && part.geometry !== wayBox ? [part.geometry as BufferGeometry] : [])),
  ]
  if (drawn) owned.push(drawn)
  if (background) owned.push(background)
  owned.push(sceneTiles, propLooks)

  /** The character a drawn object belongs to, if it is part of one's pawn. */
  function actorOf(object: Object3D | null): string | null {
    for (let part = object; part; part = part.parent) if (typeof part.userData.actorId === 'string') return part.userData.actorId
    return null
  }

  /**
   * Stands the pawns on a square apart from each other, in the order of their ids so each keeps its
   * spot; the player's own stays in its middle, where the view follows it, and the others take its
   * corners. One still glides there over `glideMs`, or is put there at once with 0; one gliding onto
   * the square goes on to its spot.
   */
  function spread(cell: Vec, glideMs: number): void {
    const here = [...pawns].filter(([, pawn]) => !pawn.mount && pawn.cell.x === cell.x && pawn.cell.y === cell.y).sort(([a], [b]) => a.localeCompare(b))
    const others = here.filter(([id]) => id !== selfId)
    const spots = others.length < here.length ? SHARED_SPOTS[SHARED_SPOTS.length - 1]! : SHARED_SPOTS[Math.min(here.length, SHARED_SPOTS.length) - 1] ?? []
    here.forEach(([id, pawn]) => {
      const index = others.findIndex(([other]) => other === id)
      // One whose space is more than a square stands in the middle of it, sharing it with none.
      const spot = index < 0 || pawn.size > 1 ? MIDDLE : spots[index % spots.length]!
      const middle = middleAt(cell, pawn.size)
      const to = { x: middle.x + spot.x, z: middle.z + spot.z }
      if (pawn.to.x === to.x && pawn.to.z === to.z) return
      if (pawn.progress < 1) pawn.to = to
      else if (glideMs > 0) Object.assign(pawn, { from: { x: pawn.body.position.x, z: pawn.body.position.z }, to, progress: 0, glideMs })
      else Object.assign(pawn, { from: to, to })
      draw(pawn, id)
    })
  }

  function draw(pawn: Pawn, id: string): void {
    // A rider sits on its mount's back, wherever that is.
    const mount = pawn.mount ? pawns.get(pawn.mount) : undefined
    if (mount) {
      const { x, y, z } = mount.body.position
      pawn.body.position.set(x, y + mount.size * MOUNT_SEAT, z)
      pawn.shadow.visible = false
      if (id === selfId) selfMoved({ x, y: pawn.body.position.y, z })
      return
    }
    const x = pawn.from.x + (pawn.to.x - pawn.from.x) * pawn.progress
    const z = pawn.from.z + (pawn.to.z - pawn.from.z) * pawn.progress
    const y = pawn.fromY + (pawn.toY - pawn.fromY) * pawn.progress + pawn.arc * 4 * pawn.progress * (1 - pawn.progress)
    pawn.body.position.set(x, y, z)
    pawn.shadow.position.set(x, MARK.lift, z)
    pawn.shadow.visible = y > 0
    if (id === selfId) selfMoved({ x, y, z })
  }

  function add(actor: ActorView): void {
    const body = new Group()
    const figure = new Group()
    // The capsule is what a ray picks a pawn by. With art it is not drawn, and a person stands in it.
    const trunk = new Mesh(capsule, actor.id === selfId ? selfSkin : otherSkin)
    trunk.position.y = PAWN_HEIGHT / 2
    const character = art?.character(actor.id, actor.look) ?? null
    if (character) {
      trunk.visible = false
      figure.add(trunk, character.root)
    } else {
      // The nose sits on the pawn's north side, and the pawn turns clockwise from there.
      const face = new Mesh(nose, noseSkin)
      face.position.set(0, EYE_HEIGHT, -PAWN_RADIUS)
      figure.add(trunk, face)
    }
    body.add(figure)
    body.rotation.y = -headingOf(actor.facing)
    body.userData.actorId = actor.id
    body.visible = actor.id !== selfId || selfShown
    // A space more than a square across is drawn as large, its rings with it; a Small or Tiny one smaller (ActorView `drawn`).
    const size = actor.size ?? 1
    body.scale.setScalar(size * (actor.drawn ?? 1))
    root.add(body)
    const at = middleAt(actor, size)
    const y = (actor.elevation ?? 0) / heightStep(map)
    const shadow = new Mesh(shadowShape, shadowSkin)
    shadow.rotation.x = -Math.PI / 2
    shadow.scale.setScalar(size * (actor.drawn ?? 1))
    root.add(shadow)
    const disposition = actor.disposition ?? 'friendly'
    const pawn: Pawn = {
      cell: { x: actor.x, y: actor.y }, size, body, figure, character, from: at, to: at, fromY: y, toY: y, shadow, progress: 1, glideMs: 0, arc: 0,
      stillFor: STRIDE_KEPT_SECONDS, disposition, mount: actor.mount ?? null,
    }
    pawns.set(actor.id, pawn)
    lay(pawn, actor.down ?? false)
    draw(pawn, actor.id)
    rings.drawn(actor.id, pawn)
    // Hidden by a Game Master, it is drawn faint for those who direct the scene, the only ones told of it.
    if (actor.hidden) fade(pawn, true)
  }

  /** Draws a pawn see-through, or solid again: its parts take a faint copy of their skin, kept apart from every other pawn's. */
  function fade(pawn: Pawn, faint: boolean): void {
    pawn.figure.traverse(part => {
      if (!(part instanceof Mesh)) return
      const solid = part.userData.solid as Material | undefined
      if (faint && !solid) {
        const ghost = (part.material as Material).clone()
        Object.assign(ghost, { transparent: true, opacity: FAINT_OPACITY, depthWrite: false })
        part.userData.solid = part.material
        part.material = ghost
      } else if (!faint && solid) {
        ;(part.material as Material).dispose()
        part.material = solid
        delete part.userData.solid
      }
    })
  }

  /** Lays a pawn on its back across its square, or stands it up. */
  function lay(pawn: Pawn, down: boolean): void {
    pawn.figure.rotation.x = down ? Math.PI / 2 : 0
    pawn.figure.position.set(0, down ? LYING_LIFT : 0, down ? -PAWN_HEIGHT / 2 : 0)
  }

  function remove(id: string): void {
    const pawn = pawns.get(id)
    if (!pawn) return
    root.remove(pawn.body, pawn.shadow)
    pawns.delete(id)
    spread(pawn.cell, MAKE_ROOM_MS)
  }

  return {
    eyeHeight: art?.eyeHeight ?? EYE_HEIGHT,
    viewable: { minX: 0, minZ: 0, maxX: width, maxZ: height },

    init(onto) {
      stage = onto
      onto.scene.add(root)
    },

    tick(seconds) {
      let moving = false
      let people = false
      for (const [id, pawn] of pawns) {
        if (pawn.progress < 1) {
          pawn.progress = Math.min(1, pawn.progress + (seconds * 1000) / pawn.glideMs)
          pawn.stillFor = 0
          draw(pawn, id)
          moving ||= pawn.progress < 1
        } else if (pawn.stillFor < STRIDE_KEPT_SECONDS) {
          pawn.stillFor += seconds
          moving = true
          if (pawn.stillFor >= STRIDE_KEPT_SECONDS) pawn.character?.move(0)
        }
        if (pawn.character && Number.isFinite(seconds)) {
          pawn.character.update(seconds)
          people ||= pawn.body.visible
        }
      }
      // Riders go with their mounts, which have moved now.
      for (const [id, pawn] of pawns) if (pawn.mount) draw(pawn, id)
      // A player who asked for reduced motion sees characters stand, never their idle.
      return moving || (people && Number.isFinite(seconds) ? IDLE_FRAME_MS : false)
    },

    setActors(actors, self) {
      for (const id of [...pawns.keys()]) remove(id)
      selfId = self
      for (const actor of actors) add(actor)
      for (const pawn of pawns.values()) spread(pawn.cell, 0)
      stage?.invalidate()
    },

    addActor(actor) {
      remove(actor.id)
      add(actor)
      spread(actor, MAKE_ROOM_MS)
      stage?.invalidate()
    },

    moveActor(id, to, glideMs, leap = 0) {
      const pawn = pawns.get(id)
      if (!pawn) return
      const from = { x: pawn.body.position.x, z: pawn.body.position.z }
      const target = middleAt(to, pawn.size)
      const toY = (to.elevation ?? 0) / heightStep(map)
      const glides = glideMs > 0
      const left = pawn.cell
      pawn.cell = { x: to.x, y: to.y }
      pawn.body.rotation.y = -headingOf(to.facing)
      const arc = glides ? leap / heightStep(map) : 0
      Object.assign(pawn, { from: glides ? from : target, to: target, fromY: glides ? pawn.body.position.y : toY, toY, progress: glides ? 0 : 1, glideMs, arc })
      if (glides) pawn.character?.move(1000 / glideMs)
      draw(pawn, id)
      if (left.x !== to.x || left.y !== to.y) spread(left, MAKE_ROOM_MS)
      spread(pawn.cell, glides ? MAKE_ROOM_MS : 0)
      stage?.invalidate()
    },

    turnActor(id, facing) {
      const pawn = pawns.get(id)
      if (!pawn) return
      pawn.body.rotation.y = -headingOf(facing)
      stage?.invalidate()
    },

    layActor(id, down) {
      const pawn = pawns.get(id)
      if (!pawn) return
      lay(pawn, down)
      stage?.invalidate()
    },

    hideActor(id, how) {
      const pawn = pawns.get(id)
      if (!pawn) return
      fade(pawn, how === 'faint')
      pawn.body.visible = how !== 'gone' && (id !== selfId || selfShown)
      pawn.shadow.visible = how !== 'gone' && pawn.body.position.y > 0
      stage?.invalidate()
    },

    removeActor(id) {
      remove(id)
      stage?.invalidate()
    },

    markActor(id, icons) {
      const pawn = pawns.get(id)
      if (!pawn) return
      const before = pawn.body.getObjectByName('status-markers')
      if (before) pawn.body.remove(before)
      if (icons.length) pawn.body.add(statusMarkers(icons, PAWN_HEIGHT * pawn.size, () => stage?.invalidate()))
      stage?.invalidate()
    },

    showSelf(visible) {
      selfShown = visible
      const self = selfId ? pawns.get(selfId) : undefined
      if (!self || self.body.visible === visible) return
      self.body.visible = visible
      stage?.invalidate()
    },

    onSelfMoved(listener) {
      selfMoved = listener
      const self = selfId ? pawns.get(selfId) : undefined
      if (self) listener({ x: self.body.position.x, y: self.body.position.y, z: self.body.position.z })
    },

    pick(ray) {
      // Others are picked by their capsules, never by the rigged people drawn in them.
      // One not drawn, hiding from the player, is not picked either.
      const others = [...pawns].flatMap(([id, pawn]) => (id === selfId || !pawn.body.visible ? [] : [pawn.figure.children[0]!]))
      const hit = nearest(ray, [...grids, ...solids, ...others, ...wayParts, ...exitMarks])
      if (!hit) return beyondEdge(ray)
      // An exit is walked onto: it leads on to the scene beside.
      if ((exitMarks as Object3D[]).includes(hit.object)) return { cell: pointCell(map.grid, hit.point), beside: false }
      const pawn = pawns.get(actorOf(hit.object) ?? '')
      const taken = pawn && takenAt(pawn.cell, pawn.size)
      if (taken) return { cell: taken.at, beside: true, space: taken }
      const way = typeof hit.object.userData.wayId === 'string' ? map.ways.find(each => each.id === hit.object.userData.wayId) : undefined
      if (way && way.kind !== 'edge') return { cell: { x: way.at.x, y: way.at.y }, beside: !isOpen(map, way.at) }
      // A thing is picked as the square it stands on; the ground, and anything standing for no one square, by where the ray lands.
      const looked = map.things[lookOf(hit.object) ?? -1]
      const cell = (looked ? cellOf(looked) : null) ?? (solids.includes(hit.object) ? squareOf(hit.object, hit.instanceId) : null)
        ?? pointCell(map.grid, hit.point)
      return { cell, beside: !isOpen(map, cell) }
    },

    markDestination(cell) {
      mark.visible = cell !== null
      if (cell) mark.position.set(cellPoint(map.grid, cell).x, MARK.lift, cellPoint(map.grid, cell).z)
      stage?.invalidate()
    },

    identify(ray) {
      const others = [...pawns].flatMap(([id, pawn]) => (pawn.body.visible || id === selfId ? [pawn.figure.children[0]!] : []))
      const hit = nearest(ray, [...solids, ...others, ...wayParts])
      if (!hit) return null
      const wayId = hit.object.userData.wayId
      const way = typeof wayId === 'string' ? map.ways.find(each => each.id === wayId) : undefined
      if (way && way.kind !== 'edge') return { way: way.id, at: { x: way.at.x + 0.5, z: way.at.y + 0.5 } }
      const actor = actorOf(hit.object)
      const pawn = actor ? pawns.get(actor) : undefined
      if (actor && pawn) return { actor, at: { ...pawn.to } }
      const thing = lookOf(hit.object)
        ?? (hit.object === plain.mesh ? (plain.things[hit.instanceId ?? -1] ?? null) : (drawn?.thingOf(hit.object, hit.instanceId) ?? null))
      const placed = thing === null ? undefined : map.things[thing]
      return thing === null || !placed ? null : { thing, at: { x: placed.x, z: placed.y } }
    },

    markSelected(selected) {
      rings.select(selected)
      stage?.invalidate()
    },

    positionOf(id) {
      const body = pawns.get(id)?.body
      return body ? { x: body.position.x, y: body.position.y, z: body.position.z } : null
    },

    markTarget(ids) {
      rings.target(ids)
      stage?.invalidate()
    },

    hideUnexplored(sight) {
      unhide()
      const { width, height } = mapSize(map)
      unhide = sight && sight.width === width && sight.height === height ? hideUnexplored(solids, squareOf, sight) : () => {}
      // A way, and a Tile by the square its middle stands on, is not drawn where nothing was explored.
      for (const group of [...wayGroups, ...sceneTiles.group.children, ...propLooks.group.children]) {
        const cell = pointCell(map.grid, group.position)
        group.visible = !sight || sight.cells[cell.y * width + cell.x] !== '0'
      }
      stage?.invalidate()
    },

    showExtra(name, object) {
      const shown = extras.get(name)
      if (shown && shown !== object) root.remove(shown)
      if (object) {
        extras.set(name, object)
        root.add(object)
      } else extras.delete(name)
      stage?.invalidate()
    },

    dispose() {
      for (const object of extras.values()) root.remove(object)
      stage?.scene.remove(root)
      stage = null
      for (const item of owned) item.dispose()
    },
  }
}
