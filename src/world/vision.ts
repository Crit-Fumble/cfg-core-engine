/**
 * Vision and Light for the world (utils/light.ts; owner, 2026-11-27: full Foundry vision). A
 * player who plays a character sees only what it and the creatures following it see: of those on their
 * level, they are sent the ones in that sight, each added as it comes into sight and taken away as it
 * leaves it, and nothing else about the rest. Their browser is told which squares they see now, and
 * how well, and which they have explored, to draw the rest dark or fogged as Foundry does, and of those
 * seen or explored in part, point by point (utils/sight.ts); what each character explored is
 * kept with the table, point by point. One who directs a scene sees everything, as Foundry's
 * Game Master does; one who looks on with no character sees everyone but those hidden from them.
 *
 * One a Game Master hid, or a foe that hides (hiding.ts), is hidden from players: they are sent nothing of it, whoever looks.
 *
 * What a player sees is worked out again only as something it depends on changes: where the eyes
 * stand, what lights shine and where, and the map itself.
 *
 * The rules ask it too how well one sees another, or a square (`seesFrom`), by the one's own senses: a
 * creature in the dark is unseen, so it may hide there, and the SRD's Unseen Attackers and Targets play.
 * One the game system calls invisible is seen only by the senses that see the invisible, by the rules
 * and by players alike.
 */
import type { Vec } from '../types/grid.ts'
import type { GameMap } from '../types/map/map.ts'
import type { ActorView, ServerMessage } from '../types/protocol/server.ts'
import { cellFeet } from '../utils/scale.ts'
import { lightOf, NO_SENSES, packPoints, rotationOfFacing, seenBy, sightOf, unpackPoints, type Eye, type Shine } from '../utils/light.ts'
import { ALL_POINTS, POINTS_ACROSS } from '../utils/sight.ts'
import type { Space } from '../types/footprint.ts'
import { cellsOf, shapeOf } from '../utils/footprint.ts'
import { floorKey, mapSize, sceneKey } from '../utils/map.ts'
import { directs } from '../utils/roles.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Place, Player } from './places.ts'

/** Everyone on a level as Vision needs them: what players are told of each, where it stands, the squares it takes up, and its state. */
export type OnLevel = { view: ActorView; at: Vec; space: Space; state: unknown }

/**
 * One on a level that sees or is seen, by its id, standing on a square, its space `size` squares across; with no id, only
 * the square, seen with no senses but sight.
 */
export type Seer = { id?: string; at: Vec; size?: number; width?: number; height?: number }

type VisionHost = {
  system: GameSystem
  players(): Iterable<Player>
  player(id: string): Player | undefined
  onLevel(place: Place): OnLevel[]
  /** The creatures following a player's character, by id. */
  followers(player: Player): readonly string[]
  /** Whether one that hides is hidden from a player (Hiding.from). */
  hiddenFrom(player: Player, id: string): boolean
  /** Sends a player a message as it is, past Vision. */
  deliver(playerId: string, message: ServerMessage): void
  /** Ones have come into a player's sight: what everyone else was told of them (their bars, their conditions), told them too. */
  shown(player: Player): void
}

/** The messages about one on the level, by its id, which a player who does not see it is not sent. */
const ABOUT_ONE: ReadonlySet<ServerMessage['t']> = new Set(['actor.move', 'actor.hidden', 'actor.down', 'actor.statuses', 'bars', 'gear'])

/** What a player saw, last worked out: on which map, from what, how well each square, which points of those seen in part, and with which eyes in what light. */
type Seen = { map: GameMap; key: string; grid: Uint8Array; parts: Map<number, number>; eyes: readonly Eye[]; light: Uint8Array }

export class Vision {
  readonly #host: VisionHost
  /** Who each player has been sent of those on their level, by player id. */
  readonly #known = new Map<string, Set<string>>()
  readonly #seen = new Map<string, Seen>()
  /** What each player was last told they see, to tell them again only when it changes. */
  readonly #told = new Map<string, string>()
  /** The points each character has explored of each square, by player id and floorKey: as kept, until they are needed. */
  readonly #explored = new Map<string, Map<string, Uint16Array | string>>()
  /** Each level's light, by its map, with what it was worked out from. */
  readonly #light = new WeakMap<GameMap, { key: string; grid: Uint8Array }>()

  constructor(host: VisionHost, kept: Readonly<Record<string, Record<string, string>>> = {}) {
    this.#host = host
    for (const [id, levels] of Object.entries(kept)) this.#explored.set(id, new Map(Object.entries(levels)))
  }

  /** A message to a player, as Vision lets it through: null for one about someone they do not see. One who directs the scene sees everyone. */
  pass(playerId: string, message: ServerMessage): ServerMessage | null {
    const player = this.#host.player(playerId)
    if (!player || directs(player.role)) return message
    if (message.t === 'zone') {
      const known = new Set(this.#visible(player).map(each => each.view.id))
      this.#known.set(player.id, known)
      this.#told.delete(player.id)
      return { ...message, actors: message.actors.filter(actor => known.has(actor.id)) }
    }
    const known = this.#known.get(player.id)
    if (!known) return message
    if (message.t === 'actor.add') {
      const one = this.#host.onLevel(player.place).find(each => each.view.id === message.actor.id)
      const visible = one ? this.#sees(player, one) : !message.actor.hidden && this.#seesPoint(player, message.actor)
      if (message.actor.id !== player.id && !visible) return null
      known.add(message.actor.id)
      return message
    }
    if (message.t === 'actor.remove') return known.delete(message.id) ? message : null
    if (ABOUT_ONE.has(message.t) && !known.has((message as { id: string }).id)) return null
    if (message.t === 'effect') return this.#seesPoint(player, message) ? message : null
    return message
  }

  /** As the clock ticks: each player is told what came into their sight and what left it, and what they see. */
  tick(): void {
    for (const player of this.#host.players()) if (!player.away) this.refresh(player)
  }

  /** Works out again whom a player sees, telling them of those come into sight and gone from it, and which squares they see. */
  refresh(player: Player): void {
    const known = this.#known.get(player.id)
    if (!known || directs(player.role)) return
    const visible = this.#visible(player)
    const coming = visible.filter(each => !known.has(each.view.id))
    for (const each of coming) {
      known.add(each.view.id)
      this.#host.deliver(player.id, { t: 'actor.add', actor: each.view })
    }
    const seen = new Set(visible.map(each => each.view.id))
    for (const id of [...known]) {
      if (seen.has(id)) continue
      known.delete(id)
      this.#host.deliver(player.id, { t: 'actor.remove', id })
    }
    if (coming.length) this.#host.shown(player)
    if (limited(player)) this.#tell(player, this.#seen.get(player.id)!)
  }

  /** Forgets what every character has explored of a scene, as Foundry's Reset Fog of War does; what each sees now is explored again. */
  resetFog(world: string, scene: string): void {
    const prefix = `${sceneKey(world, scene)}@`
    for (const levels of this.#explored.values()) for (const key of [...levels.keys()]) if (key.startsWith(prefix)) levels.delete(key)
    this.#seen.clear()
  }

  /** What each character has explored, as its table keeps it. */
  keep(): Record<string, Record<string, string>> {
    return Object.fromEntries([...this.#explored].map(([id, levels]) => [
      id, Object.fromEntries([...levels].map(([level, points]) => [level, typeof points === 'string' ? points : packPoints(points)])),
    ]))
  }

  /**
   * How well one on a level sees another there, or a square, by its own senses, as though it stood where it is said to stand:
   * 0 not at all (out of its line of sight, in the dark, or invisible to it), 1 dimly, 2 clearly.
   */
  seesFrom(place: Place, viewer: Seer, target: Seer): number {
    const { light, onLevel } = this.#lightOn(place)
    const by = viewer.id === undefined ? undefined : onLevel.find(each => each.view.id === viewer.id)
    const from = shapeOf({ size: 1, ...viewer })
    const eye: Eye = by ? this.#eyeOf(place.map, { ...by, space: from }) : { ...from, senses: NO_SENSES }
    const of = target.id === undefined ? undefined : onLevel.find(each => each.view.id === target.id)
    // One taking up several squares is seen as well as the best seen of them (owner, 2026-11-28: any square seen).
    const invisible = of ? this.#host.system.senses.invisible(of.state) : false
    return Math.max(...cellsOf(shapeOf({ size: 1, ...target })).map(cell => seenBy(place.map, light.grid, eye, cell, invisible)))
  }

  /** A level's light now, with those on it: worked out again only when a light shed there moves or changes. */
  #lightOn(place: Place): { light: { key: string; grid: Uint8Array }; onLevel: OnLevel[] } {
    const { map } = place
    const feet = cellFeet(map.grid)
    const onLevel = this.#host.onLevel(place)
    const shines = onLevel.flatMap((each): Shine[] => {
      const shine = this.#host.system.senses.shines(each.state)
      if (!shine) return []
      const cone = shine.cone ? { cone: { rotation: rotationOfFacing(each.view.facing), half: shine.cone } } : {}
      return [{ ...each.space, bright: shine.bright / feet, dim: shine.dim / feet, ...cone }]
    })
    const key = JSON.stringify(shines)
    let light = this.#light.get(map)
    if (light?.key !== key) this.#light.set(map, (light = { key, grid: lightOf(map, shines, feet) }))
    return { light, onLevel }
  }

  #eyeOf(map: GameMap, each: OnLevel): Eye {
    const feet = cellFeet(map.grid)
    const { darkvision, blindsight, truesight, blinded } = this.#host.system.senses.senses(each.state)
    return { ...each.space, senses: { darkvision: darkvision / feet, blindsight: blindsight / feet, truesight: truesight / feet, blinded } }
  }

  /** Everyone on a player's level they see: their own character and those following it always. */
  #visible(player: Player): OnLevel[] {
    const always = new Set([player.id, ...this.#host.followers(player)])
    if (limited(player)) this.#look(player)
    return this.#host.onLevel(player.place).filter(each => always.has(each.view.id) || this.#sees(player, each))
  }

  /**
   * Whether a player sees one on their level: never one hidden from them; else, with a character, by its eyes as last worked
   * out, on any square they see of those it takes up, and seen if it is invisible.
   */
  #sees(player: Player, each: OnLevel): boolean {
    if (each.view.hidden || this.#host.hiddenFrom(player, each.view.id)) return false
    if (!limited(player)) return true
    const squares = cellsOf(each.space)
    if (!squares.some(cell => this.#seesPoint(player, cell))) return false
    if (!this.#host.system.senses.invisible(each.state)) return true
    const seen = this.#seen.get(player.id)!
    return seen.eyes.some(eye => squares.some(cell => seenBy(seen.map, seen.light, eye, cell, true) > 0))
  }

  /** Whether a player sees a point of their level: every one of them, looking on; with a character, by its eyes as last worked out. */
  #seesPoint(player: Player, at: { x: number; y: number }): boolean {
    if (!limited(player)) return true
    const seen = this.#seen.get(player.id)
    return seen?.map === player.place.map && seenAt(seen, at)
  }

  /** What a player sees now, worked out again if anything it depends on changed; what they see is explored. */
  #look(player: Player): Seen {
    const { map } = player.place
    const { light, onLevel } = this.#lightOn(player.place)
    const following = new Set(this.#host.followers(player))
    const eyes = onLevel.filter(each => each.view.id === player.id || following.has(each.view.id)).map(each => this.#eyeOf(map, each))
    const key = `${light.key}|${JSON.stringify(eyes)}`
    const before = this.#seen.get(player.id)
    if (before?.map === map && before.key === key) return before
    const seen: Seen = { map, key, ...sightOf(map, light.grid, eyes), eyes, light: light.grid }
    this.#seen.set(player.id, seen)
    const explored = this.#exploredOf(player, map)
    for (const [index, sight] of seen.grid.entries()) if (sight) explored[index] = explored[index]! | (seen.parts.get(index) ?? ALL_POINTS)
    return seen
  }

  #exploredOf(player: Player, map: GameMap): Uint16Array {
    const { width, height } = mapSize(map)
    const levels = this.#explored.get(player.id) ?? new Map<string, Uint16Array | string>()
    this.#explored.set(player.id, levels)
    const level = floorKey(map.world, map.id, map.level)
    const kept = levels.get(level)
    const points = kept instanceof Uint16Array && kept.length === width * height ? kept
      : typeof kept === 'string' ? unpackPoints(kept, width * height) : new Uint16Array(width * height)
    levels.set(level, points)
    return points
  }

  /**
   * Tells a player which squares they see now and how well, and which they have explored, if that changed: a digit a square,
   * and of a square seen or explored in part, a digit a point (protocol `sight`).
   */
  #tell(player: Player, seen: Seen): void {
    const { width, height } = mapSize(seen.map)
    const explored = this.#exploredOf(player, seen.map)
    let cells = ''
    const parts: string[] = []
    for (let index = 0; index < width * height; index++) {
      const sight = seen.grid[index]!
      const cell = sight ? String(1 + sight) : explored[index] ? '1' : '0'
      cells += cell
      const shown = sight ? (seen.parts.get(index) ?? ALL_POINTS) : 0
      if (shown === ALL_POINTS || (!sight && (explored[index] === 0 || explored[index] === ALL_POINTS))) continue
      let points = ''
      for (let point = 0; point < POINTS_ACROSS * POINTS_ACROSS; point++) {
        points += (shown >> point) & 1 ? String(1 + sight) : (explored[index]! >> point) & 1 ? '1' : '0'
      }
      parts.push(`${index}:${points}`)
    }
    const told = parts.length ? { parts: parts.join(',') } : {}
    const key = `${cells}|${told.parts ?? ''}`
    if (this.#told.get(player.id) === key) return
    this.#told.set(player.id, key)
    this.#host.deliver(player.id, { t: 'sight', width, height, cells, ...told })
  }
}

/** Whether a player's sight is their character's: one with a character who does not direct a scene. */
const limited = (player: Player): boolean => player.body !== null && !directs(player.role)

/** Whether a square is seen at all. */
function seenAt(seen: Seen, at: { x: number; y: number }): boolean {
  const { width } = mapSize(seen.map)
  return (seen.grid[Math.floor(at.y) * width + Math.floor(at.x)] ?? 0) > 0
}
