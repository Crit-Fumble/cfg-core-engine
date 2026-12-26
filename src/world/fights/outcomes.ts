/**
 * What a verb meets on the map and does there, for the fights (fights.ts): how things stand for the fighter taking it, what it did
 * carried out (types/system/actions.ts `Outcome`), and a thing beside it used.
 */
import type { Vec } from '../../types/grid.ts'
import type { Verb } from '../../types/actions.ts'
import type { Logged, Outcome, Situation, Urged } from '../../types/system/actions.ts'
import type { GameSystem } from '../../types/system/system.ts'
import { coverOf } from '../../utils/cover.ts'
import { awayFrom, covers, squaresApart } from '../../utils/footprint.ts'
import { foes, type Present } from '../encounters.ts'
import type { Hiding } from '../hiding.ts'
import type { Place } from '../places.ts'
import type { Roster } from '../roster.ts'
import { seer } from '../tactics.ts'
import type { Things } from '../things.ts'
import type { Turns } from '../turns/turns.ts'
import type { Aim, Fighter } from '../verbs.ts'
import type { Seer } from '../vision.ts'

type OutcomesHost = {
  system: GameSystem
  roster: Roster
  hidden: Hiding
  things: Things
  turns(): Turns
  present(place: Place): Present[]
  selectedOf(fighter: Fighter): string[]
  log(fighter: Fighter, line: Logged): void
  settle(): void
  sees(place: Place, viewer: Seer, target: Seer): number
  time(world: string): number
  forGm(playerId: string, text: string): void
  influenced(fighter: Fighter, urged: Urged): void
  shift(place: Place, id: string, to: Vec): boolean
  used(place: Place, thing: string, interaction: string, by: Fighter): boolean
}

export class Outcomes {
  readonly #host: OutcomesHost

  constructor(host: OutcomesHost) {
    this.#host = host
  }

  /**
   * How things stand for a fighter taking a verb: what it has selected, whether it is hidden, whether a foe up on its map
   * sees it (a hidden one too), and its foes hiding there that it sees, so might find: one in Darkness to it, or out of its
   * line of sight, it cannot.
   */
  situationOf(fighter: Fighter): Situation {
    const where = this.#host.roster.where(fighter)
    const present = where ? this.#host.present(where.place) : []
    const me = present.find(each => each.fighter.id === fighter.id)
    const sight = (from: Present, to: Present): number => (where ? this.#host.sees(where.place, seer(from), seer(to)) : 0)
    const seesMe = (other: Present): boolean => Boolean(me && other.up && foes(me.side, other.side) && sight(other, me) > 0)
    const closeFoe = me && present.find(other => other.able && squaresApart(other, me) <= 1 && seesMe(other))
    return {
      id: fighter.id, selected: this.#host.selectedOf(fighter), hidden: this.#host.hidden.has(fighter.id),
      seen: present.some(seesMe),
      hiding: me ? present.filter(other => other.hidden && foes(me.side, other.side) && sight(me, other) > 0).map(other => ({
        id: other.fighter.id, name: other.name, dc: this.#host.hidden.dc(other.fighter.id)!, dimly: sight(me, other) < 2,
      })) : [],
      side: me?.side ?? 'neutral',
      closeFoe: Boolean(closeFoe), ...(closeFoe ? { closeFoeName: closeFoe.name } : {}),
      moved: this.#host.turns().isTurnOf(fighter) ? this.#host.turns().movement.moved(fighter) : null, time: where ? this.#host.time(where.place.map.world) : 0,
    }
  }

  /** Those standing on some squares of a fighter's map, each as a verb's target is: those in an area of effect. One is in it when any square of its space is (owner, 2026-11-28). */
  standingOn(fighter: Fighter, squaresOn: readonly Vec[], origin: Vec): (Omit<Aim, 'at'> & { squares: number })[] {
    const { roster } = this.#host
    const where = roster.where(fighter)
    if (!where) return []
    return this.#host.present(where.place).flatMap(each => (squaresOn.some(at => covers(each, at)) ? [{
      id: each.fighter.id, name: each.name, state: each.fighter.state, selected: this.#host.selectedOf(each.fighter), hidden: each.hidden,
      side: each.side, squares: squaresApart(roster.takes(fighter, where), each),
      cover: coverOf(where.place.map, origin, each, roster.bodies(where.place, [each.fighter.id])),
    }] : []))
  }

  /** What a fighter up may do with the things beside it, as verbs. */
  thingVerbs(fighter: Fighter): Verb[] {
    const { roster, system, things } = this.#host
    const where = roster.where(fighter)
    return where && system.actions.status(fighter.state) === 'up' ? things.verbs(where.place, roster.takes(fighter, where)) : []
  }

  /** Carries out what a verb a fighter took did on the map (see above). */
  carryOut(fighter: Fighter, target: string | null, outcomes: readonly Outcome[]): void {
    const where = this.#host.roster.where(fighter)
    for (const outcome of outcomes) {
      if ('hidden' in outcome) this.#host.hidden.set(fighter.id, outcome.hidden)
      if ('revealed' in outcome) this.#host.hidden.set(fighter.id, null)
      if ('found' in outcome) for (const id of outcome.found) this.#host.hidden.set(id, null)
      // A push on one named, else on the target.
      const pushedId = 'pushed' in outcome ? outcome.id ?? target : null
      const pushed = pushedId ? this.#host.roster.fighters().find(each => each.id === pushedId) : undefined
      // What the game system leaves to the Game Master (a spell's effect it cannot carry out) waits for one as an improvised action does.
      if ('forGm' in outcome) this.#host.forGm(fighter.id, outcome.forGm)
      if ('influenced' in outcome) this.#host.influenced(fighter, outcome.influenced)
      const from = pushed && this.#host.roster.where(pushed)
      if (pushed && from && where && 'pushed' in outcome) {
        // So many squares straight on, away from the middle of the shover's space, as far as there is room.
        const [dx, dy] = awayFrom(this.#host.roster.takes(pushed, from), this.#host.roster.takes(fighter, where))
        let moved = 0
        for (; moved < outcome.pushed; moved++) {
          const now = this.#host.roster.where(pushed)?.body.at
          if (!now || !this.#host.shift(from.place, pushed.id, { x: now.x + dx, y: now.y + dy })) break
        }
        if (!moved) this.#host.log(pushed, { text: 'has nowhere to be pushed to.' })
      }
    }
    this.#host.settle()
  }

  /**
   * A fighter does something with a thing beside it: the game log says so, and the thing's events for it say what comes of it
   * (owner, 2026-11-27: events do the work); with none, it waits for a Game Master, as an improvised action does. Opened by
   * them, what it holds is shown (loot.ts).
   */
  useThing(fighter: Fighter, verb: string): void {
    const where = this.#host.roster.where(fighter)
    if (where && this.#host.things.loot?.take(where.place, verb, fighter)) return
    const found = where && this.#host.things.find(where.place, verb)
    if (!where || !found) return
    const { thing, interaction } = found
    const tries = `tries to ${interaction.name.toLowerCase()} the ${this.#host.things.nameOf(where.place, thing).toLowerCase()}`
    this.#host.log(fighter, { text: `${tries}.` })
    if (this.#host.used(where.place, thing.id, interaction.id, fighter)) return this.#host.things.loot?.opened(where.place, thing, fighter)
    this.#host.forGm(fighter.id, `${this.#host.roster.nameOf(fighter)} ${tries}: what comes of it is yours to say.`)
  }
}
