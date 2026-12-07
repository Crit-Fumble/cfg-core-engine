/**
 * Journeys across maps of hexes a mile across or more (owner, 2026-11-29): a step there takes the time the game system's
 * travel pace gives its miles (5e's Travel Pace: a mile in 30, 20 or 15 minutes at Slow, Normal or Fast), shown quickly on
 * the map, and the traveler is on the road until the world's clock reaches its arrival, as a rest lasts. Everyone connected
 * in a world resting or on the road skips its clock ahead (clocks.ts).
 *
 * The world's journeys (Journeys) tell a player how their character moves now, a rider as its mount does, and on a map
 * travelers cross, a step's time at its group's pace (groups.ts), ridden hard or not; and they carry out what a step's
 * journey does to the character and those riding with it, and to their mounts (mounts.ts).
 */
import type { Vec } from '../types/grid.ts'
import type { GameMap } from '../types/map/map.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { travelMiles } from '../utils/scale.ts'
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Rng } from '../types/dice.ts'
import type { Creatures } from './creatures/creatures.ts'
import type { Fights } from './fights/fights.ts'
import type { Groups } from './groups.ts'
import type { Heights } from './heights.ts'
import type { Mounts } from './mounts.ts'
import type { Player } from './places.ts'
import { TURN_STEP_MS } from './turns/movement.ts'
import type { Fighter } from './verbs.ts'

/** The milliseconds of game time a step takes on a map travelers cross, at a pace (the system's first one unless named); null on any other map. */
export function journeyMs(system: GameSystem, map: GameMap, pace?: string): number | null {
  const miles = travelMiles(map.grid)
  const rules = system.travel
  return miles === null || !rules ? null : rules.journeySeconds(pace ?? rules.initial, miles) * 1000
}

/** A move as it is shown on a map travelers cross: quickly, however long the journey takes. */
export const shownMove = (map: GameMap, message: ServerMessage): ServerMessage =>
  (message.t === 'actor.move' && travelMiles(map.grid) !== null ? { ...message, ms: Math.min(message.ms, TURN_STEP_MS) } : message)

/** How long until a journey's arrival, in game minutes, as a player reads it. */
export const arrivalText = (ms: number): string => {
  const minutes = Math.max(1, Math.ceil(ms / 60_000))
  return minutes < 120 ? `${minutes} minutes` : `${Math.round(minutes / 6) / 10} hours`
}

type JourneyHost = {
  system: GameSystem
  rng: Rng
  players(): Iterable<Player>
  groups(): Groups
  creatures(): Creatures
  heights(): Heights
  fights(): Fights
  mounts(): Mounts
  /** What the world did to a character or a creature, told in the game log, and what follows from it. */
  befall(fighter: Fighter | null, lines: readonly Logged[]): void
}

export class Journeys {
  readonly #host: JourneyHost

  constructor(host: JourneyHost) {
    this.#host = host
  }

  /** Everyone is told again how they travel, and how they move where a journey's pace changed with it. */
  travelChanged(): void {
    this.#host.groups().refresh()
    for (const each of this.#host.players()) if (each.body && !each.away && this.journeyMs(each) !== null) this.sendPace(each)
  }

  /** The milliseconds of game time a step takes a player's character on a map travelers cross, at its group's pace; null on any other. */
  journeyMs(player: Player, into?: Vec): number | null {
    const cell = into ?? player.body?.at
    const pace = (cell ? this.#host.groups().movingAt(player, cell) : null) ?? this.#host.groups().viewOf(player)?.moving
    const ms = journeyMs(this.#host.system, player.place.map, pace)
    // Ridden hard, as far again in the time (5e: twice the distance).
    const hard = this.#host.system.travel?.hardRide
    return ms !== null && hard && this.#host.groups().ridesHard(player) ? ms / hard.factor : ms
  }

  /** A player's character's journey on a map travelers cross: a step's game time, and the line saying so; null on any other map. */
  journey(player: Player): { ms: number; line: string } | null {
    const ms = this.journeyMs(player)
    if (ms === null) return null
    const rules = this.#host.system.travel!
    const moving = this.#host.groups().viewOf(player)?.moving ?? rules.initial
    const pace = rules.paces.find(each => each.id === moving)?.label ?? moving
    const hard = this.#host.groups().ridesHard(player) ? ', ridden hard' : ''
    return { ms, line: `A hex takes ${arrivalText(ms)} at a${/^[AEIOU]/.test(pace) ? 'n' : ''} ${pace} pace${hard}.` }
  }

  sendPace(player: Player): void {
    // A rider moves as its mount does, and is told its mount's pace; on a map travelers cross, it travels as its party does.
    const mount = player.mount ? this.#host.creatures().get(player.mount) : undefined
    if (mount && this.journeyMs(player) === null) return this.#host.creatures().driving.sendPace(player, mount)
    this.#host.heights().sendPace(player, this.#host.fights().verbs.selectedOf(player))
  }

  journeyed(each: Player, ms: number): void {
    const riders = [...this.#host.players()].filter(one => one === each || (each.riding && one.place === each.place && one.riding?.id === each.riding.id))
    const hard = this.#host.groups().ridesHard(each)
    let tired = false
    for (const one of riders) {
      this.#host.befall(one, this.#host.system.travel?.traveled(one.state, ms / 1000, this.#host.rng) ?? [])
      tired = this.#host.mounts().traveled(one, ms, hard) || tired
    }
    // Ridden hard as long as they may be, the mounts need a rest before they are again.
    if (!hard || !tired) return
    this.#host.groups().stopHard(each)
    for (const one of riders) this.sendPace(one)
  }
}
