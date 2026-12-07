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
  BoxGeometry, BufferGeometry, DirectionalLight, DoubleSide,
  Group, HemisphereLight, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry,
  Plane, RingGeometry, Vector3, type Intersection, type Material, type Object3D, type Raycaster,
} from 'three'
import type { Vec } from '../../types/grid.ts'
import { cellOf, isOpen, mapSize, waysStanding } from '../../utils/map.ts'
import type { GameMap } from '../../types/map/map.ts'
import type { Art, DrawnMap } from '../art.ts'
import { backgroundOf } from '../background.ts'
import { cellPoint, chasmShape, groundShape, hexEdges, pointCell } from '../cells.ts'
import { propLooksOf, sceneTilesOf } from '../scene-tiles.ts'
import { hideUnexplored, type Sight } from '../fog.ts'
import { FLOOR_COLOR, plainTiles, squaresTexture, wayShape } from '../plain-shapes.ts'
import { createRings } from '../rings.ts'
import type { Stage, StageScene } from '../render-host.ts'
import type { Picked } from '../../utils/route.ts'
import type { Area, Ground } from '../../types/view.ts'
import { MARK, markBuilding } from './marks.ts'
import { EYE_HEIGHT } from './figures.ts'
import { actorOf, createPawns, type PawnScene } from './pawns.ts'

export type MapScene = StageScene & PawnScene & {
  /** How high a character's eyes are, for first person. */
  readonly eyeHeight: number
  /** The area a player can look across: for now, the whole map. */
  readonly viewable: Area
  /** What a ray from the camera lands on: a square of floor, or a thing or another character to walk up to. */
  pick(ray: Raycaster): Picked | null
  /** Marks the square the player's character is walking to, or clears the mark. */
  markDestination(cell: Vec | null): void
  /** What a ray from the camera lands on, if it is a character, a creature or a thing: which one, and the ground it stands on. */
  identify(ray: Raycaster): Identified | null
  /** Rings what has been selected (rings.ts): characters and creatures, by id, or a point of the ground; null, nothing. */
  markSelected(mark: { actors: readonly string[] } | Ground | null): void
  /** Rings each target by its id, the first being the one the player's verbs are taken on, following each as it moves; none, no rings. */
  markTarget(ids: readonly string[]): void
  /** Shows something on the map that is not part of it, under a name, such as the builder's copy following the pointer; null takes it away. */
  showExtra(name: string, object: Object3D | null): void
  /** Hides what is drawn in the squares a sight says were never explored, and shows again what an earlier one hid; null hides nothing. */
  hideUnexplored(sight: Sight | null): void
}

/** A character or creature by its id, one of the map's things by its place in the list, or one of its ways by its id, and where it stands. */
type Identified = ({ actor: string } | { thing: number } | { way: string }) & { at: Ground }

/** The ground, level with the floor, where a point beyond the map's edge is picked. */
const GROUND_PLANE = new Plane(new Vector3(0, 1, 0), 0)

/** A chasm's rock sides and its floor, drawn where no art is (owner, 2026-11-30). */
const [CHASM_SIDE, CHASM_FLOOR] = ['#4b4f58', '#1c1e24']
/** How strongly the grid shows over a ground drawn with art, and over a plain one. */
const GRID_OVER_ART = 0.35
const GRID_OVER_PLAIN = 1
/** Where the grid's lines lie: above any flat tile on the ground, below anything that stands up from it. */
const GRID_LIFT = 0.01

const EXIT = { color: 0xe0b057, opacity: 0.4, inset: 0.04 }

/**
 * The map's scene, drawn with `art` and the map as `drawn` with it, or plain where either is
 * missing. With `starts`, where each of the map's creatures starts is marked with a ring, each region on the level is marked,
 * and each light and sound ringed.
 */
export function mapScene(map: GameMap, art: Art | null, drawn: DrawnMap | null, starts = false, exits: readonly Vec[] = [], squeezes = false): MapScene {
  const { width, height } = mapSize(map)
  const root = new Group()
  let stage: Stage | null = null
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
  const rings = createRings(root, id => pawns.pawnOf(id))
  root.add(...grounds, ...grids, ...chasms, ...solids, sceneTiles.group, propLooks.group, mark, sun, new HemisphereLight(0xdfe6f0, 0x20242c, 1.2))
  const building = starts ? markBuilding(map, root) : []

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

  const pawns = createPawns(map, art, root, rings, squeezes, () => stage?.invalidate())
  const owned: { dispose(): void }[] = [
    squares, squaresShape, groundSkin, gridSkin, plain.mesh.geometry, plain.mesh.material, plain.mesh,
    mark.geometry, mark.material, rings, pawns, ...building,
    wayBox, ...waySkins.values(), exitShape, exitSkin,
    ...wayParts.flatMap(part => (part instanceof Mesh && part.geometry !== wayBox ? [part.geometry as BufferGeometry] : [])),
  ]
  if (drawn) owned.push(drawn)
  if (background) owned.push(background)
  owned.push(sceneTiles, propLooks)

  return {
    eyeHeight: art?.eyeHeight ?? EYE_HEIGHT,
    viewable: { minX: 0, minZ: 0, maxX: width, maxZ: height },

    init(onto) {
      stage = onto
      onto.scene.add(root)
    },

    tick: pawns.tick,
    setActors: pawns.setActors,
    addActor: pawns.addActor,
    moveActor: pawns.moveActor,
    turnActor: pawns.turnActor,
    layActor: pawns.layActor,
    hideActor: pawns.hideActor,
    removeActor: pawns.removeActor,
    markActor: pawns.markActor,
    showSelf: pawns.showSelf,
    onSelfMoved: pawns.onSelfMoved,

    pick(ray) {
      // Others are picked by their capsules, never by the rigged people drawn in them.
      // One not drawn, hiding from the player, is not picked either.
      const hit = nearest(ray, [...grids, ...solids, ...pawns.capsules(false), ...wayParts, ...exitMarks])
      if (!hit) return beyondEdge(ray)
      // An exit is walked onto: it leads on to the scene beside.
      if ((exitMarks as Object3D[]).includes(hit.object)) return { cell: pointCell(map.grid, hit.point), beside: false }
      const taken = pawns.spaceOf(actorOf(hit.object) ?? '')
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
      const hit = nearest(ray, [...solids, ...pawns.capsules(true), ...wayParts])
      if (!hit) return null
      const wayId = hit.object.userData.wayId
      const way = typeof wayId === 'string' ? map.ways.find(each => each.id === wayId) : undefined
      if (way && way.kind !== 'edge') return { way: way.id, at: { x: way.at.x + 0.5, z: way.at.y + 0.5 } }
      const actor = actorOf(hit.object)
      const pawn = actor ? pawns.pawnOf(actor) : undefined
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

    positionOf: pawns.positionOf,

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
