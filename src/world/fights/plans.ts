/**
 * What commanded creatures mean to do, for the fights (fights.ts): a verb their commander, a bot or a person, chose for one with an
 * intent, and who it is to be taken on. In a fight the creature takes it on its next turn, before what it would do by itself, walking
 * up to its target first (turns/beats.ts); a hostile one starts a fight, as anyone's does, and any other is taken at the round's end.
 *
 * A plan is for one turn, or one round: taken or not, it is over with it. It goes once the creature is taken over, no longer
 * commanded, sent somewhere by its commander, or gone, or its target is. Everyone who directs the scene is told it while it lasts,
 * so that they may take the creature over first; players are told nothing of it.
 */
import type { Verb } from '../../types/actions.ts'
import type { Intent } from '../../types/protocol/protocol.ts'
import type { Meaning, ServerMessage } from '../../types/protocol/server.ts'
import type { Situation } from '../../types/system/actions.ts'
import type { GameSystem } from '../../types/system/system.ts'
import { squaresApart } from '../../utils/footprint.ts'
import { directs } from '../../utils/roles.ts'
import { chosenVerb } from '../../utils/verbs.ts'
import type { Creatures } from '../creatures/creatures.ts'
import type { Place, Player } from '../places.ts'
import type { Roster } from '../roster.ts'
import { aimedAt, spaceOf, type Fighter, type Verbs } from '../verbs.ts'

/** A verb a creature is to take, for one of the system's costs, and who on, by their id; `by` its commander. */
export type Plan = { cost: string; verb: string; target: string | null; by: string; meaning: Meaning }

type PlanHost = {
  system: GameSystem
  creatures: Creatures
  roster: Roster
  verbs: Verbs
  players(): Iterable<Player>
  send(playerId: string, message: ServerMessage): void
  situationOf(fighter: Fighter): Situation
  /** Whether a fighter is in a fight, or waits to join one (turns.ts). */
  holds(fighter: Fighter): boolean
  /** Selects a verb out of a fight: a hostile one starts a fight, any other is taken at the round's end (hostility.ts). Returns whether it is selected. */
  select(fighter: Fighter, cost: string, verb: string): boolean
}

export class Plans {
  readonly #host: PlanHost
  readonly #plans = new Map<string, Plan>()

  constructor(host: PlanHost) {
    this.#host = host
  }

  /** What a commanded creature does next, as its commander says: a verb it takes, or the deeds its rules can do (creatures/followers.ts). */
  intent(by: Player, id: string, intent: Intent): void {
    const creature = this.#host.creatures.fighting(id)
    if (!creature || creature.commander !== by.id || creature.driver) return
    if (intent.do === 'take') return this.#mean(by, id, intent)
    if (intent.do !== 'say' && intent.do !== 'emote') this.drop(id)
    this.#host.creatures.followers.intent(by, id, intent)
  }

  /** Tells one who has just taken command of a creature what it may do, which they are told again as it changes (Verbs.send). */
  offer(by: Player, id: string): void {
    const fighter = this.#fighter(id)
    if (!fighter || this.#host.creatures.fighting(id)?.commander !== by.id) return
    fighter.verbsSent = ''
    this.#host.verbs.send(fighter)
  }

  #mean(by: Player, id: string, { cost, verb, target }: Extract<Intent, { do: 'take' }>): void {
    const { roster, verbs } = this.#host
    const fighter = this.#fighter(id)
    if (!fighter) return
    const refuse = (text: string): void => this.#host.send(by.id, { t: 'notice', text })
    const chosen = chosenVerb(verbs.offered(fighter), verb, cost)
    if (!chosen || chosen.unavailable) return refuse(chosen?.unavailable ?? `That is nothing ${roster.nameOf(fighter)} can do now.`)
    if (chosen.target === 'other' && !(target && roster.aimOf(fighter, target))) return refuse(`${chosen.label} needs a target on its map.`)
    const on = chosen.target === 'none' ? null : target
    const before = this.#undo(id)
    this.#plans.set(id, { cost, verb, target: on, by: by.id, meaning: this.#meaning(fighter, chosen, on) })
    if (!this.#host.holds(fighter)) {
      verbs.aim(fighter, on)
      const selected = this.#host.select(fighter, cost, verb)
      // Refused, its commander is told why (Verbs.notify); a hostile one has started a fight, and waits for its turn there.
      if (!selected && !this.#host.holds(fighter)) {
        this.#plans.delete(id)
        if (before) this.#tell(id)
        return
      }
    }
    this.#tell(id)
  }

  /** A plan as those who direct the scene read it: what it is taken with, and who on. */
  #meaning(fighter: Fighter, verb: Verb, target: string | null): Meaning {
    const { roster, system } = this.#host
    const [aim, where] = [target === null ? null : roster.aimOf(fighter, target), roster.where(fighter)]
    const name = roster.nameOf(fighter)
    if (!aim || !where) return { name, text: verb.label, target: null }
    // Out of reach, as it will be once it has walked up.
    const squares = Math.min(squaresApart(roster.takes(fighter, where), spaceOf(aim)), verb.reach ?? Infinity)
    const foreseen = aim.state === null ? null : system.actions.foresee(fighter.state, verb.id, aimedAt(aim, squares), this.#host.situationOf(fighter))
    return { name, text: `${foreseen?.with ?? verb.label} ${verb.hostile ? 'at' : 'on'} ${aim.name}`, target: aim.id }
  }

  /** What a creature means to do on its turn, or null for nothing its commander chose. */
  of(fighter: Fighter): Plan | null {
    const plan = this.#plans.get(fighter.id)
    return plan && this.#stands(fighter.id, plan) ? plan : null
  }

  /** What a creature meant to do is done, or is no longer to be. */
  drop(id: string): void {
    if (this.#undo(id)) this.#tell(id)
  }

  /** Forgets a plan, and out of a fight, where it is selected for the round's end, selects it no longer. Returns whether there was one. */
  #undo(id: string): boolean {
    const [plan, fighter] = [this.#plans.get(id), this.#fighter(id)]
    if (plan && fighter && !this.#host.holds(fighter)) this.#host.verbs.select(fighter, plan.cost, null)
    return this.#plans.delete(id)
  }

  /** A round has ended for these out of a fight, and with it what they meant to do in it. */
  roundEnded(fighters: readonly Fighter[]): void {
    for (const fighter of fighters) this.drop(fighter.id)
  }

  /** As the clock passes: a plan that no longer stands is over. */
  tick(): void {
    for (const [id, plan] of [...this.#plans]) if (!this.#stands(id, plan)) this.drop(id)
  }

  /** Whether a creature is still its commander's to command, nobody driving it, and its target on its map. */
  #stands(id: string, plan: Plan): boolean {
    const [creature, fighter] = [this.#host.creatures.fighting(id), this.#fighter(id)]
    return Boolean(creature && fighter && creature.commander === plan.by && !creature.driver
      && (plan.target === null || this.#host.roster.aimOf(fighter, plan.target)))
  }

  /** Tells one who directs the scene, as they come onto a map, what each creature there means to do. */
  show(player: Player): void {
    if (!directs(player.role)) return
    for (const [id, { meaning }] of this.#plans) {
      if (this.#placeOf(id) === player.place) this.#host.send(player.id, { t: 'means', id, means: meaning })
    }
  }

  #tell(id: string): void {
    const place = this.#placeOf(id)
    for (const player of this.#host.players()) {
      if (player.place === place && directs(player.role)) this.#host.send(player.id, { t: 'means', id, means: this.#plans.get(id)?.meaning ?? null })
    }
  }

  #placeOf(id: string): Place | null {
    return this.#host.creatures.fighting(id)?.place ?? null
  }

  #fighter(id: string): Fighter | undefined {
    return this.#host.creatures.fighters().find(each => each.id === id)
  }
}
