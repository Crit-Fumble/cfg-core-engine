/**
 * What the verbs of a fighter would come to on its target before they are taken, for the fights (fights.ts), as its game system
 * foresees it (types/system/actions.ts): told, with its verbs, to a driver who directs the scene, while it is in a fight, and
 * again as what stands round it, or how anyone is, changes. A player is not told: what would change a roll may be more than their
 * character knows.
 */
import type { AimView, Verb } from '../../types/actions.ts'
import type { Situation } from '../../types/system/actions.ts'
import type { GameSystem } from '../../types/system/system.ts'
import { squaresApart } from '../../utils/footprint.ts'
import { directs } from '../../utils/roles.ts'
import { lengthText } from '../../utils/scale.ts'
import type { Player } from '../places.ts'
import type { Roster } from '../roster.ts'
import { aimedAt, spaceOf, type Fighter } from '../verbs.ts'

type ForesightHost = {
  system: GameSystem
  roster: Roster
  player(id: string): Player | undefined
  /** Whether a fighter is in a fight (turns.ts). */
  holds(fighter: Fighter): boolean
  situationOf(fighter: Fighter): Situation
  sendVerbs(fighter: Fighter): void
}

export class Foresight {
  readonly #host: ForesightHost

  constructor(host: ForesightHost) {
    this.#host = host
  }

  /** Whether whoever drives a fighter is told: one who directs the scene, of one in a fight. */
  #told(fighter: Fighter): boolean {
    const driver = this.#host.player(this.#host.roster.driverOf(fighter) ?? '')
    return driver !== undefined && directs(driver.role) && this.#host.holds(fighter)
  }

  /** A fighter's target, how far off it is, and what each of its verbs that reaches it would come to; null for one whose driver is not told, or with no target. */
  of(fighter: Fighter, verbs: readonly Verb[]): AimView | null {
    const { roster, system } = this.#host
    const [aim, where] = this.#told(fighter) ? [roster.aimOf(fighter), roster.where(fighter)] : [null, null]
    if (!aim || !where || aim.id === fighter.id) return null
    const squares = squaresApart(roster.takes(fighter, where), spaceOf(aim))
    const situation = this.#host.situationOf(fighter)
    const reaching = aim.state === null ? [] : verbs.filter(verb => verb.target !== 'none' && (verb.reach === undefined || squares <= verb.reach))
    const foreseen = reaching.flatMap(verb => system.actions.foresee(fighter.state, verb.id, aimedAt(aim, squares), situation) ?? [])
    return { id: aim.id, name: aim.name, away: lengthText(squares, where.place.map.grid), foreseen }
  }

  /** Something moved, or changed: every driver who is told what theirs would come to is told again, if it did. */
  again(): void {
    for (const fighter of this.#host.roster.fighters()) if (this.#told(fighter)) this.#host.sendVerbs(fighter)
  }
}
