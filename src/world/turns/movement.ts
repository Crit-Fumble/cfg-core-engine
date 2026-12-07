/**
 * The movement a fighter spends on its turn (turns.ts), in its game system's own measure: each step judged and charged as it is
 * taken, a leap and mounting or getting down charged, and what is left each way told to its driver. A controlled mount ridden on
 * its rider's turn spends its own, started afresh as that turn starts and as its rider mounts it.
 */
import { JUMP } from '../../config/movement.ts'
import type { Verb } from '../../types/actions.ts'
import type { Vec } from '../../types/grid.ts'
import type { MovementAction } from '../../types/movement.ts'
import type { TurnView } from '../../types/protocol/protocol.ts'
import type { ServerMessage } from '../../types/protocol/server.ts'
import type { GameSystem } from '../../types/system/system.ts'
import type { Encounters } from '../encounters.ts'
import type { Body, Place } from '../places.ts'
import type { Fighter } from '../verbs.ts'

/** How long a square of movement takes to show on a turn, in milliseconds: quick, since movement limits it, not time. */
export const TURN_STEP_MS = 200

/** Who rides a controlled mount, and what controlled mount a rider rides, as the world's mounts say (mounts.ts). */
export type Riding = { riderOf(fighter: Fighter): Fighter | null; steedOf(fighter: Fighter): Fighter | null }

/** Another creature in a square, as one moving into it sees it: its state, and whether it is an ally. */
export type Occupant = { state: unknown; ally: boolean }

export type MovementHost = {
  system: GameSystem
  send(playerId: string, message: ServerMessage): void
  encounters: Encounters
  fighter(id: string): Fighter | undefined
  where(fighter: Fighter): { place: Place; body: Body } | null
  /** Who drives a fighter now, by their player id; null for nobody. */
  driverOf(fighter: Fighter): string | null
  /** What a fighter may do now, its game system's verbs and what it may do with things beside it. */
  offered(fighter: Fighter): Verb[]
  /** The creatures and characters standing in a square of a map, but one. */
  occupants(place: Place, at: Vec, except: Fighter): Occupant[]
}

/** What the movement asks of the turns it is spent on. */
type OnTurns = {
  holds(fighter: Fighter): boolean
  isTurnOf(fighter: Fighter): boolean
  /** Why a fighter on turns may not move now, or null. */
  mayMove(fighter: Fighter): string | null
  riding(): Riding | null
}

export class TurnMovement {
  readonly #host: MovementHost
  readonly #turns: OnTurns
  /** What each fighter on its turn has moved, in the game system's own measure, by its id. */
  readonly #moved = new Map<string, number>()
  /** Controlled mounts ridden on a turn, by their ids, with whose turn: what each spent holds to that turn's end, got down from or not. */
  readonly #ridden = new Map<string, string>()

  constructor(host: MovementHost, turns: OnTurns) {
    this.#host = host
    this.#turns = turns
  }

  /**
   * Judges a step a fighter on turns takes the way it moves, into a square of the map `entry` squares
   * of movement dear, and charges it: null for one not on turns, who moves in real time; else the
   * milliseconds it takes to show, or why it may not.
   */
  gate(fighter: Fighter, way: MovementAction, to: Vec, entry: number): { ms: number } | { refused: string } | null {
    if (!this.#turns.holds(fighter)) return null
    const refused = this.#turns.mayMove(fighter)
    if (refused) return { refused }
    const where = this.#host.where(fighter)!
    const { movement, grid } = this.#host.system
    let dear = entry
    for (const other of this.#host.occupants(where.place, to, fighter)) {
      const passing = movement.passing(fighter.state, other)
      if (passing === 'closed') return { refused: 'Someone is in the way.' }
      if (passing === 'difficult') dear = Math.max(dear, grid.difficultCost)
    }
    const cost = movement.stepCost(fighter.state, way, dear)
    const left = this.left(fighter, way)
    if (left === null || cost > left) return { refused: 'You have no movement left this turn.' }
    this.#moved.set(fighter.id, (this.#moved.get(fighter.id) ?? 0) + cost)
    this.send(fighter)
    return { ms: dear * TURN_STEP_MS }
  }

  /**
   * A fighter on turns about to leap (leaps.ts): the movement it has left walking and the costs it has not spent this turn; null for
   * one not on turns, who leaps in real time; or why it may not move now.
   */
  leapTurn(fighter: Fighter): { left: number; unspent: string[] } | { refused: string } | null {
    if (!this.#turns.holds(fighter)) return null
    const refused = this.#turns.mayMove(fighter)
    if (refused) return { refused }
    const unspent = this.#host.system.actions.costs.flatMap(cost => (fighter.selected[cost.id] ? [] : [cost.id]))
    return { left: this.left(fighter, 'walk') ?? 0, unspent }
  }

  /** The others standing in a square of a map, as a fighter moving into it sees them. */
  occupantsAt(place: Place, at: Vec, fighter: Fighter): Occupant[] {
    return this.#host.occupants(place, at, fighter)
  }

  /** Charges a fighter on its turn for a leap its game system priced: `cost` of its movement, and a cost it spends as well. */
  chargeLeap(fighter: Fighter, cost: number, spends: string | undefined): void {
    this.#moved.set(fighter.id, (this.#moved.get(fighter.id) ?? 0) + cost)
    if (spends) fighter.selected[spends] = JUMP
    this.send(fighter)
  }

  /**
   * A fighter on turns mounts or dismounts (mounts.ts), at `cost` of its movement walking: null for one not on turns, who does it
   * in real time; else why it may not, or the milliseconds it takes to show, charged.
   */
  mounting(fighter: Fighter, cost: number): { ms: number } | { refused: string } | null {
    if (!this.#turns.holds(fighter)) return null
    const refused = this.#turns.mayMove(fighter)
    if (refused) return { refused }
    const { movement } = this.#host.system
    if (cost > (this.left(fighter, 'walk') ?? 0)) return { refused: 'You have not enough movement left this turn.' }
    this.#moved.set(fighter.id, this.moved(fighter) + cost)
    this.send(fighter)
    return { ms: (cost / movement.stepCost(fighter.state, 'walk', 1)) * TURN_STEP_MS }
  }

  /**
   * A rider on turns has mounted a creature it controls: the mount moves and acts on its rider's turn from now, its Initiative its
   * rider's; afresh, unless it was ridden already this turn, when it has what it had left.
   */
  steered(rider: Fighter, steed: Fighter): void {
    if (!this.#turns.holds(rider)) return
    if (this.#ridden.get(steed.id) !== rider.id) this.#ride(rider, steed)
    const encounter = this.#host.encounters.of(rider.id)
    if (encounter && this.#host.encounters.of(steed.id) === encounter) this.#host.encounters.match(encounter, steed.id, rider.id)
    this.send(rider)
  }

  /**
   * A rider has got down from a creature it controlled: its turn is told it moves on its own feet again, and the creature goes
   * back to the Initiative it rolled (owner, 2026-11-30).
   */
  unsteered(rider: Fighter, steed: Fighter): void {
    const encounter = this.#host.encounters.of(steed.id)
    if (encounter) this.#host.encounters.unmatch(encounter, steed.id)
    this.send(rider)
  }

  /** The movement a fighter has spent on its turn, in its game system's unit. */
  moved(fighter: Fighter): number {
    return this.#moved.get(fighter.id) ?? 0
  }

  /** The movement a fighter has left on its turn moving a way; null when it is not its turn, or it cannot move so. */
  left(fighter: Fighter, way: MovementAction): number | null {
    if (!this.#turns.isTurnOf(fighter)) return null
    const total = this.#host.system.movement.turnMovement(fighter.state, Object.values(fighter.selected), way)
    return total === null ? null : total - (this.#moved.get(fighter.id) ?? 0)
  }

  /** What a fighter on its turn had moved, as its table kept it. */
  restoreMoved(id: string, moved: number): void {
    this.#moved.set(id, moved)
  }

  /** A fighter's turn starts: nothing moved yet, and a controlled mount it rides starts its part of the turn with it. */
  start(fighter: Fighter, steed: Fighter | null | undefined): void {
    this.#moved.set(fighter.id, 0)
    if (steed) this.#ride(fighter, steed)
  }

  /** A fighter's turn is over: what it moved is forgotten. */
  close(fighter: Fighter): void {
    this.#moved.delete(fighter.id)
    // A mount ridden on the turn is done with it; one in no fight is done with what it took, too.
    for (const [id, rider] of this.#ridden) {
      if (rider !== fighter.id) continue
      this.#ridden.delete(id)
      this.#moved.delete(id)
      const steed = this.#host.fighter(id)
      if (steed && !this.#turns.holds(steed)) steed.selected = {}
    }
  }

  /**
   * Tells a fighter's driver, on its turn, the movement it has left each way it can move and what a square costs each way; a
   * rider's, its controlled mount's, with the verbs the mount may take and what it took.
   */
  send(fighter: Fighter): void {
    const rider = this.#turns.riding()?.riderOf(fighter)
    if (rider) return this.send(rider)
    const driver = this.#host.driverOf(fighter)
    if (!driver || !this.#turns.isTurnOf(fighter)) return
    const { movement, actions } = this.#host.system
    const steed = this.#turns.riding()?.steedOf(fighter) ?? null
    const mover = steed ?? fighter
    const ways: TurnView['ways'] = {}
    for (const way of movement.actions(mover.state)) {
      const left = this.left(mover, way)
      if (left !== null) ways[way] = { left, square: movement.stepCost(mover.state, way, 1) }
    }
    const verbs = steed ? this.#host.offered(steed).filter(verb => actions.mountActions.includes(verb.id)) : []
    const ridden = steed ? { steed: { id: steed.id, verbs, selected: { ...steed.selected } } } : {}
    this.#host.send(driver, { t: 'turn', turn: { actor: fighter.id, ways, unit: movement.unit, ...ridden } })
  }

  /** A controlled mount starts its part of its rider's turn: nothing taken, nothing moved. */
  #ride(rider: Fighter, steed: Fighter): void {
    steed.selected = {}
    this.#moved.set(steed.id, 0)
    this.#ridden.set(steed.id, rider.id)
  }
}
