/**
 * Leaps (owner, 2026-11-30: Foundry's Jump action): a character, or a creature, jumps from the floor where it stands, across in a
 * straight line to a square (utils/leap.ts), or straight up, as far as its game system says, a running start taken as had
 * (owner, 2026-11-30: a VTT with CRPG elements, not a platformer).
 *
 * Across, it passes over what the leap's line passes; on its turn, past others as moving through their spaces is (the game
 * system's), and it lands where it fits. A leap over clutter or a prop asks the game system whether it clears it, as the world's
 * settings say, and one that does not stops in the square before it. Landing in Difficult Terrain, the system says what that
 * does. Straight up, it rises as high as its jump goes in the map's height steps, and holds on where something to climb is there,
 * climbing; else it comes down where it stood.
 *
 * What a leap costs is the game system's: on its turn, off its turn's movement, and a cost it spends as well; in real time, the
 * time walking that far takes it. Nothing here knows a rule of any game system.
 */
import type { Vec } from '../types/grid.ts'
import type { JumpReach } from '../types/movement.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { cellsApart, facingOfCellStep } from '../utils/cells.ts'
import { cellsOf } from '../utils/footprint.ts'
import { same } from '../utils/grid.ts'
import { ceilingOf, heightStep, holds, wayInto, type Paces } from '../utils/height.ts'
import { firstObstacle, gapAt, leapOver, leapsOn } from '../utils/leap.ts'
import { entryCost } from '../utils/map.ts'
import { cellFeet } from '../utils/scale.ts'
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Rng } from '../types/dice.ts'
import type { Leaping } from './behavior.ts'
import type { Body, Place } from './places.ts'
import { TURN_STEP_MS } from './turns/movement.ts'
import type { Turns } from './turns/turns.ts'
import type { Fighter } from './verbs.ts'

/** A step may arrive this much before the one before it has ended, for the time a message takes to travel (creatures.ts). */
const EARLY_MS = 150

/** One that leaps, as the world holds it: a player's character, or a creature. */
export type Mover = {
  fighter: Fighter
  place: Place
  body: Body
  /** What stands for it among those in a square, as the world counts them (`others`). */
  self: unknown
  /** When the step it is taking ends by the world's clock. */
  stepEndsAt: number
  /** Who drives it, by player id, told why not; null for a creature going its own way. */
  driver: string | null
  /** What a square takes it each way it has (utils/height.ts). */
  paces: Paces
  /** It leapt: its step clock now ends then, and everyone is told, its driver by `position`; `leap`, how many feet high it went at the top. */
  moved(endsAt: number, ms: number, leap: number): void
  /** One that no way holds where it is any longer comes down. */
  settle(): void
}

type LeapHost = {
  system: GameSystem
  rng: Rng
  now(): number
  turns: Turns
  /** Every one of the world's settings for a map, the game system's among them. */
  settings(place: Place): Readonly<Record<string, string>>
  /** The verbs selected for a fighter, which may hurry it. */
  selectedOf(fighter: Fighter): readonly string[]
  /** How many of a cell's places those standing in it take, leaving one out; and how many one takes, exploring. */
  others(place: Place, at: Vec, except: unknown): number
  placesOf(state: unknown, place: Place): number
  log(fighter: Fighter, line: Logged): void
  send(playerId: string, message: ServerMessage): void
  /** After anything that may have changed a fighter: its bars, its lying down (fights.ts). */
  settle(): void
  /** A fighter moved on a map: what it held, and in an encounter the reactions it draws (fights.ts). */
  stepped(id: string, place: Place, from: Vec): void
  /** A creature as one that leaps, by its id; null for none. */
  moverOf(id: string): Mover | null
}

export class Leaps {
  readonly #host: LeapHost

  constructor(host: LeapHost) {
    this.#host = host
  }

  /** How far one may jump now; null for not at all, or on a map nobody leaps on. */
  reach(fighter: Fighter, place: Place): JumpReach | null {
    if (!leapsOn(place.map)) return null
    return this.#host.system.movement.jumps(fighter.state)
  }

  /**
   * How a creature going its own way may leap on its way (behavior.ts): across a gap only, a square a leap passes over and a step
   * cannot enter, as far as its jump goes; null for one that cannot jump.
   */
  plan(fighter: Fighter, place: Place): Leaping | null {
    const { movement, grid } = this.#host.system
    const feet = cellFeet(place.map.grid)
    const farthest = leapsOn(place.map) ? movement.jumps(fighter.state) : null
    if (!farthest) return null
    const size = movement.space(fighter.state)
    const gap = (at: Vec): boolean => gapAt(place.map, at)
    return {
      reach: Math.floor(farthest.long / feet),
      edge: at => cellsOf({ at, size }).some(cell => [-1, 0, 1].some(dx => [-1, 0, 1].some(dy => gap({ x: cell.x + dx, y: cell.y + dy })))),
      leaps: (from, to) => cellsApart(place.map.grid, from, to) * feet <= farthest.long && (leapOver(place.map, grid, from, to, size)?.some(gap) ?? false),
    }
  }

  /** A creature going its own way leaps to a square on its way (behavior.ts). Returns whether it leapt. */
  leapFor(id: string, to: Vec): boolean {
    const mover = this.#host.moverOf(id)
    return mover !== null && this.leap(mover, to)
  }

  /** It leaps to a square, or straight up on its own: as its game system prices it. Returns whether it leapt. */
  leap(mover: Mover, to: Vec): boolean {
    const { fighter, place, body, driver } = mover
    const { movement } = this.#host.system
    const refuse = (text: string): boolean => {
      if (driver) this.#host.send(driver, { t: 'notice', text })
      return false
    }
    const now = this.#host.now()
    if (!leapsOn(place.map)) return refuse('Nobody leaps on a map travelers cross.')
    if (body.elevation !== 0 || body.action !== 'walk') return refuse('Jump from the floor, on foot.')
    if (now < mover.stepEndsAt - EARLY_MS) return false
    const reach = movement.jumps(fighter.state)
    if (!reach) return refuse('You cannot jump now.')
    const turn = this.#host.turns.movement.leapTurn(fighter)
    if (turn && 'refused' in turn) return refuse(turn.refused)
    return same(body.at, to) ? this.#up(mover, reach, turn, refuse) : this.#across(mover, to, turn, refuse)
  }

  /** A leap straight up, as high as it goes in the map's height steps: it holds on where something to climb is, else it lands again. */
  #up(mover: Mover, reach: JumpReach, turn: { left: number; unspent: string[] } | null, refuse: (text: string) => boolean): boolean {
    const { fighter, place, body } = mover
    const step = heightStep(place.map)
    const rise = Math.min(ceilingOf(place.map), Math.floor(reach.high / step) * step)
    if (rise <= 0) return refuse(`Your High Jump is ${reach.high} feet: too low to reach anything here.`)
    const priced = this.#host.system.movement.jump(fighter.state, rise, true, turn)
    if ('refused' in priced) return refuse(priced.refused)
    const caught = mover.paces.climb !== undefined && holds(place.map, body.at, rise, 'climb')
    if (caught) Object.assign(body, { elevation: rise, action: 'climb' })
    const said = caught ? `leaps ${rise} feet up, and catches hold.` : `leaps ${rise} feet straight up.`
    this.#land(mover, priced, turn !== null, caught ? 0 : rise, [{ text: said }])
    return true
  }

  /** A leap across to a square, in a straight line, over what it passes; short of a low obstacle it does not clear. */
  #across(mover: Mover, to: Vec, turn: { left: number; unspent: string[] } | null, refuse: (text: string) => boolean): boolean {
    const { fighter, place, body } = mover
    const { movement, grid } = this.#host.system
    const size = movement.space(fighter.state)
    const over = leapOver(place.map, grid, body.at, to, size)
    if (!over) return refuse('You cannot leap there.')
    // On its turn, others' spaces are passed as moving through them is.
    const crossed = [...over, ...cellsOf({ at: to, size })]
    const { turns } = this.#host
    if (turn && crossed.some(cell => turns.movement.occupantsAt(place, cell, fighter).some(other => movement.passing(fighter.state, other) === 'closed'))) {
      return refuse('Someone is in the way.')
    }
    const distance = cellsApart(place.map.grid, body.at, to) * cellFeet(place.map.grid)
    const priced = movement.jump(fighter.state, distance, false, turn)
    if ('refused' in priced) return refuse(priced.refused)
    const lines: Logged[] = [{ text: `leaps ${distance} feet.` }]
    let landing = to
    const line = leapOver(place.map, grid, body.at, to) ?? []
    const obstacle = firstObstacle(place.map, line)
    if (obstacle >= 0) {
      const { cleared, logged } = movement.clears(fighter.state, this.#host.rng, this.#host.settings(place))
      lines.push(...logged)
      if (!cleared) landing = obstacle === 0 ? body.at : line[obstacle - 1]!
    }
    const from = body.at
    const toward = { x: from.x + Math.sign(to.x - from.x), y: from.y + Math.sign(to.y - from.y) }
    body.facing = facingOfCellStep(place.map.grid, from, toward) ?? body.facing
    body.at = { ...landing }
    body.action = wayInto(place.map, landing, 0, mover.paces) ?? 'walk'
    const own = this.#host.placesOf(fighter.state, place)
    const difficult = entryCost(place.map, grid, landing, this.#host.others(place, landing, mover.self), own) > 1
    if (difficult) lines.push(...movement.landed(fighter.state, this.#host.rng))
    this.#land(mover, priced, turn !== null, Math.max(2, Math.round(distance / 4)), lines, cellsApart(place.map.grid, from, landing))
    if (!same(from, landing)) this.#host.stepped(fighter.id, place, from)
    mover.settle()
    return true
  }

  /** It comes down from its leap: charged for it, its step clock set, everyone told, and the game log says how it went. */
  #land(mover: Mover, priced: { cost: number; spends?: string }, onTurns: boolean, arc: number, lines: readonly Logged[], squares = 1): void {
    const { fighter } = mover
    const { movement } = this.#host.system
    if (onTurns) this.#host.turns.movement.chargeLeap(fighter, priced.cost, priced.spends)
    // In real time a leap takes as long as walking as far as it costs, hurried as the one leaping is.
    const pace = movement.pace(fighter.state, this.#host.selectedOf(fighter), 'walk')
    const squareMs = ((pace.hurried ?? pace.walk) ?? 0) * 1000
    const ms = onTurns ? Math.max(1, squares) * TURN_STEP_MS : (priced.cost / movement.stepCost(fighter.state, 'walk', 1)) * squareMs
    mover.moved(Math.max(this.#host.now(), mover.stepEndsAt) + ms, ms, arc)
    for (const line of lines) this.#host.log(fighter, line)
    this.#host.settle()
  }
}
