/**
 * Going up and down, for a player's character: where a step takes it and the way it moves there
 * (walking, climbing, swimming, flying, burrowing), the way its player prefers, what a square takes
 * it each way, and its falls. Where
 * each way holds a creature, and which way a step takes, is utils/height.ts's; what each way
 * costs, and what a fall costs, the game system's.
 *
 * A flyer goes up through open air into the level above, coming out at that level's floor, and down
 * through it into the level below, at that level's ceiling. A character that no way of its own holds
 * where it is any longer, because what it climbed or swam in was taken away, falls to the floor,
 * through open air to the first level with one, and the system says what the fall cost; one under
 * the surface comes up to it.
 */
import type { Vec } from '../types/grid.ts'
import { JUMP, MOVEMENT_ACTIONS } from '../config/movement.ts'
import type { Rng } from '../types/dice.ts'
import { type ChosenAction, type JumpReach, type MovementAction } from '../types/movement.ts'
import type { ServerMessage, WayPaces } from '../types/protocol/server.ts'
import { floorAt, isOpenAir, reach, wayInto, waysFrom, type Paces, type Reached } from '../utils/height.ts'
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import { heightView, type Place, type Player } from './places.ts'
import { TURN_STEP_MS } from './turns/movement.ts'

/** What going up and down needs of the world. */
type HeightHost = {
  system: GameSystem
  rng: Rng
  /** Sends the bars that changed, as a fall's damage changes them. */
  settle(): void
  /** The level of a place's scene above it (1) or below it (-1), if the scene has one. */
  levelBeside(place: Place, by: 1 | -1): Place | undefined
  /** Moves a character to another level of its scene, onto a square at a height, and tells everyone. */
  moveTo(player: Player, place: Place, at: Vec, elevation: number): void
  /** The verbs a character has selected, which may hurry it. */
  selectedOf(player: Player): readonly string[]
  /** The movement a character on turns has left on its turn moving a way (0 out of its turn); null for one moving in real time (turns.ts). */
  turnLeft(player: Player, way: MovementAction): number | null
  /** How far a character may jump now, with the running start it has (leaps.ts); null for not at all. */
  jumps(player: Player): JumpReach | null
  /** A character's journey on a map travelers cross: a step's game time and the line saying so; null on any other map (journeys.ts). */
  journey(player: Player): { ms: number; line: string } | null
  log(player: Player, line: Logged): void
  send(playerId: string, message: ServerMessage): void
  tellOthers(player: Player, message: ServerMessage): void
}

export class Heights {
  readonly #host: HeightHost

  constructor(host: HeightHost) {
    this.#host = host
  }

  /** What a square costs a character each way it has, in seconds at a walk; a way it cannot move is missing. */
  pacesOf(player: Player): Paces {
    return Object.fromEntries(Object.entries(this.#waysOf(player, this.#host.selectedOf(player))).map(([way, pace]) => [way, pace.walk]))
  }

  /**
   * Tells a player how their character moves, when it changed: the milliseconds a square takes it the
   * way it moves now and each way it has, at a walk and hurried by what it has selected, the way it
   * moves and prefers to, and the game system's words, with a Speed for each way it can move from
   * where it stands.
   */
  sendPace(player: Player, selected: readonly string[]): void {
    const { movement } = this.#host.system
    const { body, place } = player
    const action = body?.action ?? 'walk'
    // On turns a square shows quickly, however far the character's movement takes it.
    const left = this.#host.turnLeft(player, action)
    // On a map travelers cross, a step shows quickly too, its journey's time passing on the world's clock.
    const journey = left === null ? this.#host.journey(player) : null
    const ms = (seconds: number | null): number | null => (seconds === null ? null : left !== null || journey ? TURN_STEP_MS : Math.round(seconds * 1000))
    const ways: WayPaces = {}
    for (const [way, pace] of Object.entries(this.#waysOf(player, selected))) {
      ways[way as MovementAction] = { walkMs: ms(pace.walk)!, hurriedMs: left !== null ? null : ms(pace.hurried) }
    }
    const here = body ? waysFrom(place.map, body.at, body.elevation, MOVEMENT_ACTIONS.filter(way => ways[way])) : []
    const message: ServerMessage = {
      t: 'pace', walkMs: ways[action]?.walkMs ?? null, hurriedMs: ways[action]?.hurriedMs ?? null,
      lines: [...movement.describe(player.state, here, left), ...(journey ? [journey.line] : [])],
      action, prefer: body?.prefer ?? null, ways, jump: this.#host.jumps(player),
    }
    const sent = JSON.stringify(message)
    if (sent === player.paceSent) return
    player.paceSent = sent
    this.#host.send(player.id, message)
  }

  /** The seconds a square takes a character each way its game system gives it, at a walk and hurried; a way it cannot move is missing. */
  #waysOf(player: Player, selected: readonly string[]): Partial<Record<MovementAction, { walk: number; hurried: number | null }>> {
    const { movement } = this.#host.system
    const ways: Partial<Record<MovementAction, { walk: number; hurried: number | null }>> = {}
    for (const way of movement.actions(player.state)) {
      const { walk, hurried } = movement.pace(player.state, selected, way)
      if (walk !== null) ways[way] = { walk, hurried }
    }
    return ways
  }

  /** Where a step to a square at a height takes a character, and the way it moves there: its own level, the level above or below, or nowhere. */
  reach(player: Player, to: Vec, wanted: number): Reached<Place> | null {
    const { place, body } = player
    if (!body) return null
    return reach(place, body.at, to, wanted, this.pacesOf(player), body.prefer, by => this.#host.levelBeside(place, by))
  }

  /** The way a character prefers to move, where it works, or Jump, or with null none: one its game system gives it. */
  prefer(player: Player, way: ChosenAction | null): void {
    const { body } = player
    const has = way === null || (way === JUMP ? this.#host.system.movement.jumps(player.state) !== null : this.pacesOf(player)[way] !== undefined)
    if (!body || body.prefer === way || !has) return
    body.prefer = way
    this.settle(player)
    this.sendPace(player, this.#host.selectedOf(player))
  }

  /** Chooses again the way a character moves where it is; one that no way of its own holds there comes down. */
  settle(player: Player): void {
    const { body, place } = player
    // A rider is held by its mount (mounts.ts).
    if (!body || player.mount) return
    const way = wayInto(place.map, body.at, body.elevation, this.pacesOf(player), body.prefer)
    if (!way) return this.fall(player)
    if (way === body.action) return
    body.action = way
    this.#tellMoved(player)
  }

  /**
   * Puts a character on the floor where it stands, a chasm's at its depth, moving the way that works there: as a Game Master
   * places it, or a way takes it.
   */
  land(player: Player): void {
    const { body } = player
    if (!body) return
    body.elevation = floorAt(player.place.map, body.at)
    body.action = this.#wayOnFloor(player, player.place)
  }

  /** The way a character moves on the floor of a place, where it stands. */
  #wayOnFloor(player: Player, place: Place): MovementAction {
    const at = player.body!.at
    return wayInto(place.map, at, floorAt(place.map, at), this.pacesOf(player), player.body!.prefer) ?? 'walk'
  }

  /** A character that cannot hold its height comes down: up to the surface from under it, or falling to the floor. */
  fall(player: Player): void {
    const { body } = player
    if (!body || player.mount) return
    // One under the surface of water or soil comes up to it.
    if (body.elevation < floorAt(player.place.map, body.at)) {
      this.land(player)
      return this.#tellMoved(player)
    }
    let place = player.place
    let feet = body.elevation
    // Through open air, down to the first level with a floor under the square.
    for (let below = this.#host.levelBeside(place, -1); below && isOpenAir(place.map, body.at); below = this.#host.levelBeside(place, -1)) {
      feet += below.map.height
      place = below
    }
    // To the floor there, a chasm's at its depth.
    const floor = floorAt(place.map, body.at)
    feet -= floor
    body.action = this.#wayOnFloor(player, place)
    if (place !== player.place) this.#host.moveTo(player, place, body.at, floor)
    else {
      body.elevation = floor
      this.#tellMoved(player)
    }
    // One on the floor already, as one that cannot move at all (asleep, down) is held there, has not fallen.
    if (feet > 0) for (const line of this.#host.system.movement.fell(player.state, feet, this.#host.rng)) this.#host.log(player, line)
    this.#host.settle()
  }

  /** Tells a character's player where it is now, and everyone else on its map. */
  #tellMoved(player: Player): void {
    const body = player.body!
    const where = { ...body.at, facing: body.facing, ...heightView(body) }
    this.#host.send(player.id, { t: 'position', ...where })
    this.#host.tellOthers(player, { t: 'actor.move', id: player.id, ...where, ms: 0 })
  }
}
