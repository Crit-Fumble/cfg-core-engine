/**
 * Each world's game time, in seconds, as Foundry's world time (owner, 2026-11-29: play is shared, so each world keeps its
 * own clock). It moves on a round's seconds each round while anyone connected plays in the world. A rest under way is told
 * the time each round, with how long its character walked, and gives its benefits when it is done (the game system's
 * `restTick`). As Minecraft's sleep: once every connected character in a world rests, asleep or on watch, its clock skips
 * ahead to when the last of those rests is done, so all wake together (owner, 2026-11-29), what lasts on everyone there
 * running down meanwhile; every character there whose player is away rests too and gets the same rest's benefit, as it
 * cannot lie down itself. A character on the road (journeys.ts) counts as resting does, and arrives when the clock skips.
 */
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Rng } from '../types/dice.ts'
import type { Fighter } from './verbs.ts'
import type { Player } from './places.ts'

type ClockHost = {
  system: GameSystem
  rng: Rng
  /** Everyone in play, connected or away. */
  players(): Iterable<Player>
  /** Every character and creature in a world. */
  fightersIn(world: string): Fighter[]
  /** What befell one in play, in the game log and on the map. */
  befall(fighter: Fighter, lines: readonly Logged[]): void
  /** A character rested through the skip: the mount it rides rests with it (owner, 2026-11-30). */
  rested(player: Player): void
  /** So many rounds pass at once in a world for those on its hazards. */
  hazards(world: string, rounds: number): void
  /** Whatever a skip ahead changed is settled: who is down, who fights. */
  settle(): void
  /** The seconds until a character on the road arrives (journeys.ts); null for one not on the road. */
  roadLeft(player: Player): number | null
  /** So many seconds pass at once in a world for those on the road: their arrivals come that much sooner. */
  hasten(world: string, seconds: number): void
}

export class Clocks {
  readonly #host: ClockHost
  readonly #times = new Map<string, number>()
  /** Where each character stood as the last round ended, by its player's id, to tell whether it walked. */
  readonly #stood = new Map<string, string>()

  constructor(host: ClockHost, kept: Readonly<Record<string, number>> = {}) {
    this.#host = host
    for (const [world, time] of Object.entries(kept)) this.#times.set(world, time)
  }

  /** A world's game time now, in seconds. */
  time(world: string): number {
    return this.#times.get(world) ?? 0
  }

  /**
   * A round ends: each world someone connected plays in moves on a round; rests under way are told, and a world all of
   * whose connected characters rest or are on the road skips ahead.
   */
  endRound(): void {
    const { system } = this.#host
    const players = [...this.#host.players()]
    const worlds = new Set(players.filter(each => !each.away).map(each => each.place.map.world))
    for (const world of worlds) this.#times.set(world, this.time(world) + system.roundSeconds)
    for (const player of players) {
      if (!player.body) continue
      const stood = `${player.place.map.id}@${player.place.map.level}:${player.body.at.x},${player.body.at.y}`
      const walked = this.#stood.has(player.id) && this.#stood.get(player.id) !== stood ? system.roundSeconds : 0
      this.#stood.set(player.id, stood)
      const lines = system.actions.restTick(player.state, this.time(player.place.map.world), walked)
      if (lines.length) this.#host.befall(player, lines)
    }
    for (const world of worlds) this.#skip(world)
  }

  /** What is kept of the clocks: each world's time. */
  keep(): Record<string, number> {
    return Object.fromEntries(this.#times)
  }

  /** Skips a world ahead once every connected character there rests (see above). */
  #skip(world: string): void {
    const { system, rng } = this.#host
    const { actions } = system
    const players = [...this.#host.players()].filter(each => each.body && each.place.map.world === world)
    const here = players.filter(each => !each.away)
    const road = (each: Player): number => this.#host.roadLeft(each) ?? 0
    if (!here.length || !here.every(each => actions.restKind(each.state) !== null || road(each) > 0)) return
    const before = this.time(world)
    // Everyone lying down wakes together, as at Minecraft's morning: the clock skips to the end of the last rest to finish, or
    // the last journey's arrival (owner, 2026-11-29: a journey passes as a rest does).
    const leftOf = (each: Player): number => Math.max(actions.restLeft(each.state, before) ?? 0, road(each))
    const left = Math.max(...here.map(leftOf))
    if (left <= 0) return
    const due = here.find(each => leftOf(each) === left)!
    const kind = actions.restKind(due.state)
    // Those away rest the same rest, all of it, and are done with it when the others are.
    for (const each of players.filter(one => one.away && actions.restKind(one.state) === null && kind)) {
      const started = actions.rest(each.state, kind!, before)
      if (started.logged.length) this.#host.befall(each, started.logged)
    }
    const now = before + left
    this.#times.set(world, now)
    for (const fighter of this.#host.fightersIn(world)) this.#host.befall(fighter, actions.passTime(fighter.state, left, rng))
    this.#host.hazards(world, Math.floor(left / system.roundSeconds))
    this.#host.hasten(world, left)
    for (const each of players) {
      this.#host.rested(each)
      // One away rested all of its rest while the others rested what they had left.
      const time = each.away ? Math.max(now, before + (actions.restLeft(each.state, before) ?? 0)) : now
      const lines = actions.restTick(each.state, time, 0)
      if (lines.length) this.#host.befall(each, lines)
    }
    this.#host.settle()
  }
}
