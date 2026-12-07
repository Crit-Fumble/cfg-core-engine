/**
 * The rounds of the world's clock, for the world (world.ts), counted from when the world began. Each tick ends every round the
 * clock has passed for everything in the world, then moves on what goes on between rounds.
 */
import type { Wiring } from './wiring.ts'

export class Rounds {
  readonly #wiring: Wiring
  readonly #startedAt: number
  /** Every round before this one has been ended. */
  #ended = 0

  constructor(wiring: Wiring) {
    this.#wiring = wiring
    this.#startedAt = wiring.options.now()
  }

  round(): number {
    const { options } = this.#wiring
    return Math.floor((options.now() - this.#startedAt) / (options.system.roundSeconds * 1000))
  }

  tick(): void {
    this.#wiring.world.decided(() => this.#tick())
  }

  #tick(): void {
    const { world, options } = this.#wiring
    const zones = this.#wiring.zones()
    const round = this.round()
    const here = !world.empty()
    if (!here) this.#ended = round
    for (; this.#ended < round; this.#ended++) {
      world.clocks.endRound()
      world.fights.endRound()
      this.#wiring.journeys().travelChanged()
      world.events.endRound()
      world.creatures.endRound()
      world.areas.endRound()
    }
    if (!here) return
    world.creatures.tick(options.now())
    world.areas.tick()
    world.fights.tick(options.now())
    world.prompts.tick(options.now())
    world.vision.tick()
    const directors = zones.directors()
    world.events.unattended()
    if (!zones.eventsChanged) return
    zones.eventsChanged = false
    for (const each of directors) zones.sendEvents(each)
  }
}
