/**
 * Reactions, in an encounter: one stepping out of the reach of a foe in the fight, or into it, may
 * draw what the game system lets that foe do (5e: an Opportunity Attack, a readied attack). Whoever
 * drives the foe is asked, for as long as the world's settings give, and what happens when nobody
 * answers in time the settings say too; a character whose player says so takes it by itself, whether
 * they are there or away, and one whose player is away lets it pass otherwise. A creature nobody
 * drives takes it by itself, unless the settings say a Game Master directing the scene is asked; a controlled mount being ridden
 * takes none (owner, 2026-11-30). Meanwhile the one who stepped waits. Those taken are taken in
 * the encounter's order, as though just before the step: one
 * an Opportunity Attack drops is back in the square it left.
 */
import type { Vec } from '../types/grid.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { shapeOf, squaresApart, takenOn } from '../utils/footprint.ts'
import type { Aimed, Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Rng } from '../types/dice.ts'
import { foes, type Present } from './encounters.ts'
import { seer } from './tactics.ts'
import type { Place } from './places.ts'
import type { Fighter } from './verbs.ts'
import type { Seer } from './vision.ts'

/** How a character's player takes their reactions: asked each time, or taking them by themselves. */
export type ReactionMode = 'ask' | 'auto'

type Trigger = 'leaves' | 'enters'

/** A reaction a fighter may take: why, on whom, what it is called, and whether it is taken (null while its driver is asked). */
type Reaction = { id: string; watcher: Fighter; trigger: Trigger; other: Aimed<unknown> & { squares: number }; label: string; take: boolean | null }

/** The reactions one step drew: who stepped, from where on what map, and when the asking runs out. */
type Batch = { mover: Fighter; place: Place; from: Vec; endsAt: number; reactions: Reaction[] }

type ReactionHost = {
  system: GameSystem
  rng: Rng
  now(): number
  send(playerId: string, message: ServerMessage): void
  log(fighter: Fighter, line: Logged): void
  present(place: Place): Present[]
  /** Whether a fighter is in the encounter on a map, and not only waiting to join it. */
  inEncounter(place: Place, id: string): boolean
  /** Whether a fighter is a controlled mount being ridden, which takes no Reactions (owner, 2026-11-30). */
  ridden(fighter: Fighter): boolean
  /** Where a fighter stands in its encounter's order, from 0. */
  rank(id: string): number
  /** Who is asked about a fighter's reactions; null for nobody. */
  askerOf(fighter: Fighter): string | null
  /** Whether one nobody is asked about takes its reactions by itself. */
  unasked(fighter: Fighter): boolean
  /** How a player takes reactions, by their id. */
  modeOf(playerId: string): ReactionMode
  /** How long a player is given to answer, in milliseconds, and what happens when they do not, by the settings of a map's world. */
  timeOf(place: Place): number
  unanswered(place: Place): 'pass' | 'take'
  selectedOf(fighter: Fighter): string[]
  hidden(id: string): boolean
  /** How well one on a map sees another, by light and its own senses (vision.ts): 0 not at all. */
  sees(place: Place, viewer: Seer, target: Seer): number
  /** Puts one an Opportunity Attack dropped back in the square it left. */
  putBack(place: Place, id: string, to: Vec): void
  /** After reactions are taken: the bars that changed are sent, and one down on its turn ends it. */
  settled(mover: Fighter): void
}

export class Reactions {
  readonly #host: ReactionHost
  readonly #batches: Batch[] = []
  #count = 0

  constructor(host: ReactionHost) {
    this.#host = host
  }

  /** Whether a fighter waits on reactions its step drew, and may do nothing meanwhile. */
  waiting(fighter: Fighter): boolean {
    return this.#batches.some(batch => batch.mover === fighter)
  }

  /**
   * A fighter in an encounter took a step from one square: each foe in the fight, up, not hidden from,
   * whose reach it left or came into, and who sees it, may react, as the game system says.
   */
  stepped(mover: Fighter, place: Place, from: Vec): void {
    if (!this.#host.inEncounter(place, mover.id)) return
    const present = this.#host.present(place)
    const moving = present.find(each => each.fighter === mover)
    if (!moving || this.#host.hidden(mover.id)) return
    const { actions, movement, grid } = this.#host.system
    const was = takenOn(place.map, { at: from, size: movement.space(mover.state) }, grid.squeezes)
    const reactions: Reaction[] = []
    for (const watcher of present) {
      if (!watcher.up || !foes(watcher.side, moving.side) || !this.#host.inEncounter(place, watcher.fighter.id)) continue
      if (this.#host.ridden(watcher.fighter)) continue
      const reach = actions.threatens(watcher.fighter.state)
      // Reach as the grid counts it, space to space (SRD 5.2.1, Playing on a Grid: Ranges), from the squares the mover took up.
      const before = squaresApart(watcher, was)
      const after = squaresApart(watcher, moving)
      const trigger: Trigger | null = before <= reach && after > reach ? 'leaves' : before > reach && after <= reach ? 'enters' : null
      // Opportunity Attacks: on one it sees leave its reach, so a creature unseen in the dark, or invisible to it, draws none.
      const there = trigger === 'leaves' ? was : moving
      const [eye, it] = [seer(watcher), { id: mover.id, ...shapeOf(there) }]
      if (!reach || !trigger || this.#host.sees(place, eye, it) === 0) continue
      const other = {
        id: mover.id, name: moving.name, state: mover.state, selected: this.#host.selectedOf(mover), hidden: false, side: moving.side,
        squares: trigger === 'leaves' ? before : after, blind: this.#host.sees(place, it, eye) === 0,
      }
      const label = actions.reaction(watcher.fighter.state, trigger, other, this.#host.selectedOf(watcher.fighter))
      if (!label) continue
      const asker = this.#host.askerOf(watcher.fighter)
      const take = asker === null ? this.#host.unasked(watcher.fighter) : this.#host.modeOf(asker) === 'auto' ? true : null
      reactions.push({ id: `reaction-${++this.#count}`, watcher: watcher.fighter, trigger, other, label, take })
    }
    if (!reactions.length) return
    const time = this.#host.timeOf(place)
    const batch: Batch = { mover, place, from: { ...from }, endsAt: this.#host.now() + time, reactions }
    this.#batches.push(batch)
    for (const reaction of reactions) {
      const asker = this.#host.askerOf(reaction.watcher)
      if (reaction.take !== null || !asker) continue
      this.#host.send(asker, {
        t: 'reaction.ask', id: reaction.id, actor: reaction.watcher.id, label: reaction.label, by: mover.id, byName: reaction.other.name, msLeft: time,
      })
    }
    this.#settleIfAnswered(batch)
  }

  /** A driver says whether to take a reaction they were asked about. */
  answer(playerId: string, id: string, take: boolean): void {
    const batch = this.#batches.find(each => each.reactions.some(reaction => reaction.id === id))
    const reaction = batch?.reactions.find(each => each.id === id)
    if (!batch || !reaction || reaction.take !== null || this.#host.askerOf(reaction.watcher) !== playerId) return
    reaction.take = take
    this.#host.send(playerId, { t: 'reaction.gone', id })
    this.#settleIfAnswered(batch)
  }

  /** What nobody answered in time is let go, or taken, as the world's settings say. */
  tick(now: number): void {
    for (const batch of [...this.#batches]) {
      if (now < batch.endsAt) continue
      const take = this.#host.unanswered(batch.place) === 'take'
      for (const reaction of batch.reactions) {
        if (reaction.take !== null) continue
        reaction.take = take
        const asker = this.#host.askerOf(reaction.watcher)
        if (asker) this.#host.send(asker, { t: 'reaction.gone', id: reaction.id })
      }
      this.#settleIfAnswered(batch)
    }
  }

  /** Everyone has answered: those taken are taken in the encounter's order, and one an Opportunity Attack dropped is back where it was. */
  #settleIfAnswered(batch: Batch): void {
    if (batch.reactions.some(reaction => reaction.take === null)) return
    this.#batches.splice(this.#batches.indexOf(batch), 1)
    const { actions } = this.#host.system
    let left = false
    for (const reaction of [...batch.reactions].sort((a, b) => this.#host.rank(a.watcher.id) - this.#host.rank(b.watcher.id))) {
      if (!reaction.take || actions.status(batch.mover.state) !== 'up') continue
      const { watcher } = reaction
      const lines = actions.react(watcher.state, reaction.trigger, reaction.other, this.#host.rng, this.#host.selectedOf(watcher), watcher.id)
      for (const line of lines) this.#host.log(reaction.watcher, line)
      left ||= reaction.trigger === 'leaves' && lines.length > 0
    }
    if (left && actions.status(batch.mover.state) !== 'up') this.#host.putBack(batch.place, batch.mover.id, batch.from)
    this.#host.settled(batch.mover)
  }
}
