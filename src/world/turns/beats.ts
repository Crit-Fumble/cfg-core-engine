/**
 * A creature nobody drives playing its own turn (turns.ts, tactics.ts), a beat at a time so everyone sees it: it gets up, takes
 * what its commander means it to (fights/plans.ts), strikes, steps, leaps or Dashes, or goes where its events send it and ends its
 * turn there.
 */
import { MOVEMENT_ACTIONS } from '../../config/movement.ts'
import type { Verb } from '../../types/actions.ts'
import type { Vec } from '../../types/grid.ts'
import { overlaps, terrainFor } from '../../utils/footprint.ts'
import { avoidingChasms } from '../../utils/map.ts'
import { arrived, nextMove, type Heading } from '../behavior.ts'
import type { Encounter, Present } from '../encounters.ts'
import type { Leaps } from '../leaps.ts'
import type { Body, Place } from '../places.ts'
import { beat, moreMovement, planned, type Notices, type Planned } from '../tactics.ts'
import type { Fighter } from '../verbs.ts'
import type { MovementHost, TurnMovement } from './movement.ts'

/** How long apart a creature fighting by itself does each thing on its turn, so everyone sees it. */
export const BEAT_MS = 400

export type BeatsHost = Pick<MovementHost, 'system' | 'where' | 'offered'> & {
  present(place: Place): Present[]
  /** Whether one on a map notices another, as the world's settings say how near. */
  notices: Notices
  aim(fighter: Fighter, id: string | null): void
  /** The squares of movement entering a square costs by the map alone (its terrain and its things), as the system's grid prices it. */
  entryAt(place: Place, at: Vec, fighter: Fighter): number
  /** Moves a creature playing its own turn a square, its step taking so long. */
  stepCreature(fighter: Fighter, to: Vec, ms: number): void
  /** Where a creature's events send it (creatures.ts), which its turn follows before it fights by its tactic; null for none. */
  headingOf(fighter: Fighter): Heading | null
  /** What its commander means a creature to take on its turn, before anything else; null for nothing. */
  planOf(fighter: Fighter): Planned | null
  /** What a creature was meant to take is taken, or cannot be. */
  dropPlan(fighter: Fighter): void
  /** Whether a fighter waits on reactions its step drew (reactions.ts). */
  waiting(fighter: Fighter): boolean
}

/** What a beat asks of the turns it is played on. */
type OnTurns = {
  /** Takes a verb on a fighter's turn; returns whether it was taken. */
  take(fighter: Fighter, verb: Verb): boolean
  /** Ends a fighter's turn, by the game. */
  end(fighter: Fighter): void
  isTurnOf(fighter: Fighter): boolean
  gate: TurnMovement['gate']
  leaps(): Leaps | null
}

export class Beats {
  readonly #host: BeatsHost
  readonly #turns: OnTurns
  /** When a creature fighting by itself does its next thing, by encounter. */
  readonly #beatAt = new Map<Encounter, number>()
  /** Creatures their events sent somewhere this turn: their turn is the events', and ends there, their tactic waiting. */
  readonly #sent = new Set<string>()

  constructor(host: BeatsHost, turns: OnTurns) {
    this.#host = host
    this.#turns = turns
  }

  /** A creature playing its own turn does its next thing, once a beat has passed since its last. */
  play(encounter: Encounter, fighter: Fighter, now: number): void {
    if (now < (this.#beatAt.get(encounter) ?? 0)) return
    this.#beatAt.set(encounter, now + BEAT_MS)
    this.#beat(fighter)
  }

  /** A turn starts, or goes on: the first beat of it comes a beat from now. */
  wait(encounter: Encounter, now: number): void {
    this.#beatAt.set(encounter, now + BEAT_MS)
  }

  /** A creature's turn starts: where its events sent it on its last is forgotten. */
  start(fighter: Fighter): void {
    this.#sent.delete(fighter.id)
  }

  /** An encounter is over. */
  forget(encounter: Encounter): void {
    this.#beatAt.delete(encounter)
  }

  /** One beat of a creature playing its own turn: it strikes, steps, Dashes, or ends its turn (tactics.ts). */
  #beat(fighter: Fighter): void {
    const where = this.#host.where(fighter)
    if (!where || this.#host.waiting(fighter)) return
    const present = this.#host.present(where.place)
    const me = present.find(each => each.fighter.id === fighter.id)
    const verbs = this.#host.offered(fighter)
    const spent = new Set(Object.keys(fighter.selected))
    // Lying down, it gets up first.
    const rise = verbs.find(verb => verb.rises && !verb.unavailable && !spent.has(verb.cost))
    if (rise && this.#turns.take(fighter, rise)) return
    // A square is free for its space where no one else's space shares a square with it there.
    const size = this.#host.system.movement.space(fighter.state)
    const free = (at: Vec): boolean => !present.some(each => each.fighter !== fighter && overlaps({ at, size }, each))
    const plan = this.#host.planOf(fighter)
    const meant = plan && me ? planned(me, present, verbs, spent, plan) : null
    // What it was meant to take and cannot, it does not: it does the next thing it would by itself.
    if (plan && !meant) this.#host.dropPlan(fighter)
    // Where its events send it (owner, 2026-11-27: creatures' events run in fights), it goes, in place of its tactic; there, its turn ends.
    const sent = meant ? null : this.#host.headingOf(fighter)
    if (sent) this.#sent.add(fighter.id)
    else if (this.#sent.has(fighter.id)) return this.#turns.end(fighter)
    const next = meant ?? (!sent && me ? beat(where.place, me, present, verbs, spent, this.#host.notices) : null)
    const heading: Heading | null = sent ?? (next && 'toward' in next ? { toward: next.around.at, within: next.within, around: next.around } : null)
    if (next && 'take' in next) {
      this.#host.aim(fighter, next.target)
      const took = this.#turns.take(fighter, next.take)
      if (meant) this.#host.dropPlan(fighter)
      if (took || meant) return
    } else if (heading && !arrived(where.body.at, heading, size)) {
      const leaping = this.#turns.leaps()?.plan(fighter, where.place) ?? null
      const terrain = avoidingChasms(terrainFor(where.place.terrain, where.place.map, size, this.#host.system.grid.squeezes), where.place.map)
      const move = nextMove(terrain, where.body.at, heading, free, size, leaping)
      if (move && 'leap' in move && this.#turns.leaps()?.leapFor(fighter.id, move.leap)) return
      if (move && 'step' in move && this.#stepCreature(fighter, where, move.step)) return
      const dash = moreMovement(verbs, spent, meant ? plan!.cost : undefined)
      if (dash && this.#turns.take(fighter, dash)) return
    }
    if (this.#turns.isTurnOf(fighter)) this.#turns.end(fighter)
  }

  /** A creature playing its own turn steps a square, if its movement lets it. Returns whether it did. */
  #stepCreature(fighter: Fighter, where: { place: Place; body: Body }, to: Vec): boolean {
    const way = MOVEMENT_ACTIONS.includes(where.body.action) ? where.body.action : 'walk'
    const judged = this.#turns.gate(fighter, way, to, this.#host.entryAt(where.place, to, fighter))
    if (!judged || 'refused' in judged) return false
    this.#host.stepCreature(fighter, to, judged.ms)
    return true
  }
}
