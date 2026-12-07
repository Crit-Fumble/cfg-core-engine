/**
 * How a fight starts and stops, for the fights (fights.ts): a hostile verb chosen out of a fight at a target in sight, or
 * taken, starts one on that map, and a hostile creature fighting by itself starts one on seeing one of the party's near; a
 * neutral creature the party attacks turns hostile, as does one that attacks the party. A fight one who directs the scene
 * ends, or that ends as its level goes, stands its creatures down until they are attacked again; once a fight is over, those
 * that fought by themselves stop. Who fights, and on which side, is the roster's (roster.ts); nothing here knows a rule.
 */
import type { Creatures } from './creatures/creatures.ts'
import { allies, foes, type Encounter, type Encounters } from './encounters.ts'
import type { Place } from './places.ts'
import type { Roster } from './roster.ts'
import { seer } from './tactics.ts'
import type { Turns } from './turns/turns.ts'
import type { Fighter, Verbs } from './verbs.ts'
import { chosenVerb } from '../utils/verbs.ts'

type HostilityHost = Pick<Roster, 'fighters' | 'where' | 'sideOf' | 'aimOf' | 'notices' | 'present'> & {
  creatures: Creatures
  encounters: Encounters
  turns: Turns
  verbs: Verbs
  /** Whether a fighter is hiding (hiding.ts), by its id. */
  hidden(id: string): boolean
}

export class Hostility {
  readonly #host: HostilityHost
  /** The creatures a Game Master's ending of a fight stood down, until attacked again. */
  readonly #stoodDown = new Set<string>()

  constructor(host: HostilityHost) {
    this.#host = host
  }

  /**
   * Ends the encounter on a map, as one who directs the scene does or as its level goes: the creatures
   * fighting there stop, and do not start another by themselves until they are attacked.
   */
  endEncounter(place: Place): void {
    for (const one of this.#host.encounters.view(place)?.order ?? []) this.#stoodDown.add(one.id)
    this.#host.turns.stop(place)
  }

  /**
   * Selects a verb for one of the system's costs for what a fighter's driver chose, or none: out of a
   * fight, to be taken at each round's end; on turns, taken at once on its turn (turns.ts). A hostile
   * verb chosen out of a fight starts one instead, as the SRD's combat does: everyone rolls Initiative,
   * and the one who chose it takes what it will on its turn; one chosen at an ally is taken as any other. Returns whether what is selected changed.
   */
  select(fighter: Fighter, cost: string, verb: string | null): boolean {
    if (this.#host.turns.holds(fighter)) {
      this.#host.turns.take(fighter, cost, verb)
      return false
    }
    const chosen = verb === null ? undefined : chosenVerb(this.#host.verbs.offered(fighter), verb, cost)
    const aim = this.#host.aimOf(fighter)
    // One taken on an ally starts no fight: it is taken at the round's end, as any other.
    if (!chosen?.hostile || (aim && allies(this.#host.sideOf(fighter), aim.side))) return this.#host.verbs.select(fighter, cost, verb)
    // A hostile verb is never otherwise taken in real time: chosen at a target in sight, it starts a fight.
    const where = this.#host.where(fighter)
    const refused = chosen.unavailable
      ?? (!where || !aim || !this.#host.notices(where.place, { id: fighter.id, at: where.body.at }, aim) ? 'Choose a target in sight to start a fight.' : null)
    if (refused || !where || !aim) {
      this.#host.verbs.notify(fighter, refused ?? '')
      return false
    }
    this.#provoke(fighter, aim.id)
    // One who starts a fight hidden surprises the foes it is hidden from.
    const surprised = this.#host.hidden(fighter.id) ? this.#host.present(where.place).filter(other => foes(this.#host.sideOf(fighter), other.side)) : []
    this.#fight(where.place, [fighter.id, aim.id], new Set(surprised.map(other => other.fighter.id)))
    return false
  }

  /** A fight starts with a hostile verb: a neutral creature the party attacks turns hostile, as does one that attacks the party. */
  #provoke(fighter: Fighter, target: string): void {
    const struck = this.#host.fighters().find(each => each.id === target)
    if (!struck) return
    const by = this.#host.sideOf(fighter)
    const on = this.#host.sideOf(struck)
    if (by === 'party' && on === 'neutral') this.#host.creatures.turn(target, 'hostile')
    if (by === 'neutral' && on === 'party') this.#host.creatures.turn(fighter.id, 'hostile')
    this.#stoodDown.delete(target)
  }

  /** Whether a creature fights by itself: nobody drives or commands it, and it is no follower. */
  #free(fighter: Fighter): boolean {
    const creature = this.#host.creatures.fighting(fighter.id)
    return creature !== null && !creature.driver && !creature.commander && !creature.leader
  }

  /** A hostile verb was taken: the fight starts, or its two join it, and a neutral creature the party attacks turns hostile. */
  struck(fighter: Fighter): void {
    const where = this.#host.where(fighter)
    const target = fighter.target
    const struck = this.#host.fighters().find(each => each.id === target)
    if (!where || !target || !struck || allies(this.#host.sideOf(fighter), this.#host.sideOf(struck))) return
    this.#provoke(fighter, target)
    this.#fight(where.place, [fighter.id, target])
  }

  /** Starts a fight on a map with these fighters, or they join the one there (encounters.ts); one started takes its first turn. */
  #fight(place: Place, ids: readonly string[], surprised?: ReadonlySet<string>): Encounter | null {
    const started = this.#host.encounters.fight(place, ids, surprised)
    if (started) this.#host.turns.begin(started)
    return started
  }

  /** Each hostile creature fighting by itself and not yet in a fight looks about: seeing one of the party's near, it starts one. */
  look(): void {
    const places = new Set(this.#host.fighters().flatMap(fighter => this.#host.where(fighter)?.place ?? []))
    for (const place of places) {
      const present = this.#host.present(place)
      for (const one of present) {
        if (one.side !== 'hostile' || !one.up || !this.#free(one.fighter) || this.#stoodDown.has(one.fighter.id)) continue
        if (this.#host.encounters.fighting(place, one.fighter.id)) continue
        const seen = present.filter(other => other.up && !other.hidden && other.side === 'party' && this.#host.notices(place, seer(one), seer(other)))
        // Hidden, it surprises the foes it is hidden from, as a character starting a fight hidden does.
        const surprised = one.hidden ? new Set(present.filter(other => foes(one.side, other.side)).map(other => other.fighter.id)) : undefined
        if (seen.length) this.#fight(place, [one.fighter.id, ...seen.map(other => other.fighter.id)], surprised)
      }
    }
  }

  /** The creatures that fought by themselves in an encounter now over stop: their target none, their rules back. */
  calm(ids: readonly string[]): void {
    for (const id of ids) {
      const fighter = this.#host.creatures.fighters().find(each => each.id === id)
      const creature = this.#host.creatures.fighting(id)
      if (fighter && creature && !creature.driver) this.#host.verbs.aim(fighter, null)
    }
  }
}
