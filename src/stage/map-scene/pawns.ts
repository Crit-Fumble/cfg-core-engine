/**
 * The pawns on a map's scene (map-scene.ts): one for every character and creature standing on it, an animated person with the
 * game's art or else a capsule with a nose. A pawn glides from cell to cell and faces the way its character does, and pawns that
 * share a square stand apart in it, so none hides another.
 */
import {
  BoxGeometry, CapsuleGeometry, CircleGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, type Material, type Object3D,
} from 'three'
import { heightStep } from '../../utils/height.ts'
import { headingOf } from '../../utils/facing.ts'
import type { Facing, Standing, Vec } from '../../types/grid.ts'
import type { Space } from '../../types/footprint.ts'
import { centerOf, takenOn } from '../../utils/footprint.ts'
import type { GameMap } from '../../types/map/map.ts'
import type { Disposition } from '../../types/disposition.ts'
import type { ActorView } from '../../types/protocol/server.ts'
import type { Ground } from '../../types/view.ts'
import type { Art, Character } from '../art.ts'
import { cellPoint } from '../cells.ts'
import type { Rings } from '../rings.ts'
import { statusMarkers } from '../status-markers.ts'
import { MARK } from './marks.ts'

/** A Medium creature in a 5-foot square: a little over half the square wide, its eyes near the top. */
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
export const EYE_HEIGHT = 0.9
/** How much of a hiding pawn shows, drawn for those who may see it. */
const FAINT_OPACITY = 0.4
/** How far a pawn lying down is raised, in squares, so its back rests on the floor rather than in it. */
const LYING_LIFT = 0.12
const NOSE = { width: 0.16, height: 0.12, depth: 0.2 }
const SELF_COLOR = 0xd9a441
const OTHER_COLOR = 0x6fb3d9
const NOSE_COLOR = 0x20242c
/** A character that stops for this long between steps stands still; a shorter stop does not break its stride. */
const STRIDE_KEPT_SECONDS = 0.15
/** How often characters who are only standing about are drawn: their idle is small. */
const IDLE_FRAME_MS = 1000 / 15

export type Pawn = {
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

/** What a map's scene does with its pawns (map-scene.ts `MapScene`). */
export type PawnScene = {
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
  /** Where a character's or a creature's pawn is drawn now, by its id, in squares; null for none on the map. */
  positionOf(id: string): { x: number; y: number; z: number } | null
}

export type Pawns = PawnScene & {
  /** Moves the pawns on by `seconds`, as the scene's tick (render-host.ts `StageScene`). */
  tick(seconds: number): boolean | number
  /** The pawn of a character or a creature, by its id. */
  pawnOf(id: string): Pawn | undefined
  /** What a ray picks pawns by, their capsules: each drawn one's, and with `self` the player's own, drawn or not; without, never its own. */
  capsules(self: boolean): Object3D[]
  /** The squares a character's or a creature's pawn takes up where it stands, by its id; undefined for none on the map. */
  spaceOf(id: string): Space | undefined
  dispose(): void
}

/** The character a drawn object belongs to, if it is part of one's pawn. */
export function actorOf(object: Object3D | null): string | null {
  for (let part = object; part; part = part.parent) if (typeof part.userData.actorId === 'string') return part.userData.actorId
  return null
}

/** The pawns of a map's scene, put on `root`, drawn with `art` or plain and ringed by `rings`; `invalidate` has the stage drawn again. */
export function createPawns(map: GameMap, art: Art | null, root: Object3D, rings: Rings, squeezes: boolean, invalidate: () => void): Pawns {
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

  const capsule = new CapsuleGeometry(PAWN_RADIUS, PAWN_HEIGHT - 2 * PAWN_RADIUS)
  // Under a character above the floor, a shadow, so how high it is reads from any angle.
  const shadowShape = new CircleGeometry(PAWN_RADIUS * 1.4, 24)
  const shadowSkin = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
  const nose = new BoxGeometry(NOSE.width, NOSE.height, NOSE.depth)
  const selfSkin = new MeshLambertMaterial({ color: SELF_COLOR })
  const otherSkin = new MeshLambertMaterial({ color: OTHER_COLOR })
  const noseSkin = new MeshLambertMaterial({ color: NOSE_COLOR })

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
      invalidate()
    },

    addActor(actor) {
      remove(actor.id)
      add(actor)
      spread(actor, MAKE_ROOM_MS)
      invalidate()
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
      invalidate()
    },

    turnActor(id, facing) {
      const pawn = pawns.get(id)
      if (!pawn) return
      pawn.body.rotation.y = -headingOf(facing)
      invalidate()
    },

    layActor(id, down) {
      const pawn = pawns.get(id)
      if (!pawn) return
      lay(pawn, down)
      invalidate()
    },

    hideActor(id, how) {
      const pawn = pawns.get(id)
      if (!pawn) return
      fade(pawn, how === 'faint')
      pawn.body.visible = how !== 'gone' && (id !== selfId || selfShown)
      pawn.shadow.visible = how !== 'gone' && pawn.body.position.y > 0
      invalidate()
    },

    removeActor(id) {
      remove(id)
      invalidate()
    },

    markActor(id, icons) {
      const pawn = pawns.get(id)
      if (!pawn) return
      const before = pawn.body.getObjectByName('status-markers')
      if (before) pawn.body.remove(before)
      if (icons.length) pawn.body.add(statusMarkers(icons, PAWN_HEIGHT * pawn.size, invalidate))
      invalidate()
    },

    showSelf(visible) {
      selfShown = visible
      const self = selfId ? pawns.get(selfId) : undefined
      if (!self || self.body.visible === visible) return
      self.body.visible = visible
      invalidate()
    },

    onSelfMoved(listener) {
      selfMoved = listener
      const self = selfId ? pawns.get(selfId) : undefined
      if (self) listener({ x: self.body.position.x, y: self.body.position.y, z: self.body.position.z })
    },

    positionOf(id) {
      const body = pawns.get(id)?.body
      return body ? { x: body.position.x, y: body.position.y, z: body.position.z } : null
    },

    pawnOf: id => pawns.get(id),

    capsules(self) {
      return [...pawns].flatMap(([id, pawn]) => ((id === selfId ? self : pawn.body.visible) ? [pawn.figure.children[0]!] : []))
    },

    spaceOf(id) {
      const pawn = pawns.get(id)
      return pawn && takenAt(pawn.cell, pawn.size)
    },

    dispose() {
      for (const item of [capsule, nose, selfSkin, otherSkin, noseSkin, shadowShape, shadowSkin]) item.dispose()
    },
  }
}
