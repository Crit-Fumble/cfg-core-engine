/**
 * The verbs fighters have selected, and taking them (types/actions.ts). A fighter is a
 * player's character or a creature: whoever drives it (its player, a Game Master or a player
 * driving a creature, a bot) selects a verb the game system offers for each of its costs (5e's
 * Action, Bonus Action and Reaction), or none, and a target, a creature or a character on its map.
 * Out of a fight, at each round's end, every fighter's selected verbs are taken, in the order the
 * world gives (by Initiative bonus and id), so the same round comes out the same way every time: a
 * verb taken every round stays selected, one taken once is let go, and one that needs a target in
 * reach waits a round with none (or a dead one). One down or dead takes nothing: the system offers it
 * no verbs. Each fighter's turn starts before its verbs are taken and ends after, and a selected verb
 * the system no longer offers is let go. A verb's run may stop to ask a player a choice (prompts.ts):
 * what it comes to follows once they answer. On its turn in an encounter a fighter's verb is taken at once instead
 * (turns.ts). A hostile verb taken on a target is told, as it starts a fight. The world asks here
 * for the verbs a character's pace follows.
 */
import type { Cover } from '../types/cover.ts'
import type { Space } from '../types/footprint.ts'
import type { Rng } from '../types/dice.ts'
import { centerOf, shapeOf, squaresApart } from '../utils/footprint.ts'
import type { AimView, Verb } from '../types/actions.ts'
import type { Side } from '../types/encounter.ts'
import type { Vec } from '../types/grid.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import type { Aimed, Logged, Outcome, Situation } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import { chosenVerb, optionVerbs } from '../utils/verbs.ts'

/**
 * A player's character or a creature as it fights, by its actor id: its state as the game system
 * keeps it, the verb selected for each cost, its target, and the last verbs sent to its driver.
 */
export type Fighter = {
  id: string; state: unknown; selected: Record<string, string>; target: string | null; verbsSent: string
  /** Its targets after the first, as Foundry's Shift-click adds them: a verb for several (Verb.targets) is taken on them too. */
  others?: string[]
}

/** A fighter's targets, its first and then the others. */
const targetsOf = (fighter: Fighter): string[] => (fighter.target === null ? [] : [fighter.target, ...(fighter.others ?? [])])

/** The squares an aim takes up. */
export const spaceOf = (aim: Aim): Space => shapeOf({ ...aim, size: aim.size ?? 1 })
/** An aim so many squares away, as the game system is given what a verb is taken on. */
export const aimedAt = ({ at: _at, size: _size, width: _width, height: _height, ...seen }: Aim, squares: number | null) =>
  ({ ...seen, ...(squares === null ? {} : { squares }) })

/**
 * A creature or a character a verb may be taken on: its id, its name, where it stands, its state if
 * the system keeps one, the verbs it has selected, and whether it is hidden.
 */
export type Aim = {
  id: string; name: string; at: Vec; state: unknown; selected: readonly string[]; hidden: boolean; side: Side; allyBeside?: boolean
  /** How many squares across its space is, from `at`, and squeezed, the squares it takes up (utils/footprint.ts); one when not given. */
  size?: number; width?: number; height?: number
  /** Whether the one taking the verb cannot see it, and it cannot see the one taking the verb, by light and senses. */
  unseen?: boolean; blind?: boolean
  /** How much of it what stands between cuts off from the one taking the verb (utils/cover.ts). */
  cover?: Cover
}

type VerbHost = {
  system: GameSystem
  rng: Rng
  send(playerId: string, message: ServerMessage): void
  /** Who drives a fighter now, by their player id, to be told what it may do; null for nobody. */
  driverOf(fighter: Fighter): string | null
  /** Who commands a creature nobody drives, by their player id, to be told what it may be sent to do (fights/plans.ts); null for nobody. */
  commanderOf(fighter: Fighter): string | null
  /** The squares a fighter takes up where it stands (utils/footprint.ts), or null for one not on a map. */
  spaceOf(fighter: Fighter): Space | null
  /** Puts a line about a fighter in the game log, for everyone on its map. */
  log(fighter: Fighter, line: Logged): void
  /** The point an area verb of a fighter's is aimed at, its player's newest template there (templates.ts), or null for none. */
  pointOf(fighter: Fighter): Vec | null
  /** What a fighter's verbs would come to on its target, for a driver who is told (fights/foresight.ts); null for one who is not. */
  foreseen(fighter: Fighter, verbs: readonly Verb[]): AimView | null
  /** What a fighter's target is now, or another of its targets by its id, on its map, or null for none there. */
  aimOf(fighter: Fighter, id?: string): Aim | null
  /** The round changed how a fighter moves: its player is told. */
  sendPace(fighter: Fighter): void
  /** A fighter took a hostile verb on its target, as an attack is: what starts a fight. */
  struck(fighter: Fighter): void
  /** What a fighter may do with things beside it, as verbs, beside the game system's (things.ts). */
  thingVerbs(fighter: Fighter): Verb[]
  /** A fighter does something with a thing, by the verb's id, at a round's end. */
  useThing(fighter: Fighter, verb: string): void
  /** How things stand for a fighter taking a verb (types/system/actions.ts). */
  situationOf(fighter: Fighter): Situation
  /** What a verb a fighter took did on the map, for the world to carry out, on its target if it had one. */
  carryOut(fighter: Fighter, target: string | null, outcomes: readonly Outcome[]): void
  /** Those standing on some squares of a fighter's map, each as a verb's target is: those in an area of effect. */
  standingOn(fighter: Fighter, squares: readonly Vec[], origin: Vec): (Omit<Aim, 'at'> & { squares: number })[]
  /** Runs the game system for a fighter's verb, its players asked their choices as it goes (prompts.ts); `done` follows with what it came to. */
  resolve<T>(fighter: Fighter, run: (rng: Rng) => T, done: (result: T) => void): void
}

export class Verbs {
  readonly #host: VerbHost

  constructor(host: VerbHost) {
    this.#host = host
  }

  /** The verbs a fighter has selected, for the system to read its pace by. */
  selectedOf(fighter: Fighter): string[] {
    return Object.values(fighter.selected)
  }

  /** Selects a verb the system offers for one of its costs, or with null lets that cost's go. Returns whether it changed. */
  select(fighter: Fighter, cost: string, verb: string | null): boolean {
    const { actions } = this.#host.system
    if (!actions.costs.some(each => each.id === cost)) return false
    if (verb !== null && !chosenVerb(this.#offered(fighter), verb, cost)) {
      this.#tell(fighter, { t: 'notice', text: 'That is nothing your character can do now.' })
      return false
    }
    if ((fighter.selected[cost] ?? null) === verb) return false
    if (verb === null) delete fighter.selected[cost]
    else fighter.selected[cost] = verb
    this.send(fighter)
    return true
  }

  /**
   * Makes a creature or a character, by its id, a fighter's one target, or with null leaves it none; with `add`, as Foundry's
   * Shift-click targets, adds it to its targets, or takes it away from them if it is one.
   */
  aim(fighter: Fighter, id: string | null, add = false): void {
    const all = targetsOf(fighter)
    const next = !add ? (id ? [id] : []) : !id ? all : all.includes(id) ? all.filter(each => each !== id) : [...all, id]
    if (next.join() === all.join()) return
    fighter.target = next[0] ?? null
    fighter.others = next.slice(1)
    this.send(fighter)
  }

  /** One gone (dead, or off the map) is no fighter's target any more. */
  forget(fighter: Fighter, id: string): void {
    if (targetsOf(fighter).includes(id)) this.aim(fighter, id, true)
  }

  /**
   * A round's end: in the order given, each fighter's turn starts, its selected verbs are taken, and its turn ends, so what
   * one did to others until its next turn starts (5e's Help) lasts through the next round for those before it in the order.
   */
  endRound(order: readonly Fighter[]): void {
    const { actions } = this.#host.system
    const all = order.map(fighter => ({ id: fighter.id, state: fighter.state }))
    for (const fighter of order) {
      const others = all.filter(each => each.id !== fighter.id)
      for (const line of actions.startTurn(fighter.state, this.#host.rng, { id: fighter.id, others })) this.#host.log(fighter, line)
      const offered = this.#offered(fighter)
      for (const cost of actions.costs) {
        const id = fighter.selected[cost.id]
        const verb = id === undefined ? undefined : chosenVerb(offered, id, cost.id)
        if (verb) this.#take(fighter, verb)
      }
      for (const line of actions.endTurn(fighter.state, this.#host.rng, { id: fighter.id, others })) this.#host.log(fighter, line)
    }
    for (const fighter of order) {
      const offered = this.#offered(fighter)
      for (const [cost, id] of Object.entries(fighter.selected)) {
        if (!chosenVerb(offered, id, cost)) delete fighter.selected[cost]
      }
      this.#host.sendPace(fighter)
      this.send(fighter)
    }
  }

  /** Tells whoever drives a fighter, or commands it, something, as a notice. */
  notify(fighter: Fighter, text: string): void {
    this.#tell(fighter, { t: 'notice', text })
  }

  /**
   * Tells whoever drives a fighter what it may do, what they have selected for it and its target, when any of it has changed; or
   * whoever commands a creature nobody drives, what it may do.
   */
  send(fighter: Fighter): void {
    const driver = this.#host.driverOf(fighter)
    const told = driver ?? this.#host.commanderOf(fighter)
    if (!told) return
    const { actions } = this.#host.system
    const verbs = this.#offered(fighter)
    const aim = this.#host.foreseen(fighter, verbs)
    const message: ServerMessage = !driver ? { t: 'offers', actor: fighter.id, verbs } : {
      t: 'verbs', verbs, selected: { ...fighter.selected }, targets: targetsOf(fighter),
      effects: actions.effects(fighter.state),
      status: actions.status(fighter.state),
      ...(aim ? { aim } : {}),
    }
    const sent = JSON.stringify(message)
    if (sent === fighter.verbsSent) return
    fighter.verbsSent = sent
    this.#host.send(told, message)
  }

  /** What a fighter may do now: its game system's verbs, and what it may do with things beside it. */
  offered(fighter: Fighter): Verb[] {
    return this.#offered(fighter)
  }

  #offered(fighter: Fighter): Verb[] {
    return [...this.#host.system.actions.verbs(fighter.state), ...this.#host.thingVerbs(fighter)]
  }

  #tell(fighter: Fighter, message: ServerMessage): void {
    const told = this.#host.driverOf(fighter) ?? this.#host.commanderOf(fighter)
    if (told) this.#host.send(told, message)
  }

  /** Takes one selected verb at a round's end: on its target when it needs one in reach and alive, skipped for a round with none. */
  #take(fighter: Fighter, verb: Verb): void {
    const done = this.#takeOn(fighter, verb)
    if (done === 'waits') return
    if (done !== 'taken' || !verb.repeats) delete fighter.selected[verb.cost]
  }

  /** Takes a verb at once, as on a fighter's turn: told why not when its target is not there or out of reach. Returns whether it was taken. */
  takeNow(fighter: Fighter, verb: Verb): boolean {
    const done = this.#takeOn(fighter, verb)
    if (done === 'waits') {
      const text = verb.target === 'other' && !this.#host.aimOf(fighter) ? 'Choose a target first.' : 'Your target is out of reach.'
      this.#tell(fighter, { t: 'notice', text })
    }
    return done === 'taken'
  }

  /** Takes a verb on what it needs: 'waits' with no target in reach and alive, 'refused' when the system refuses it, else 'taken'. */
  #takeOn(fighter: Fighter, verb: Verb): 'taken' | 'waits' | 'refused' {
    const { actions } = this.#host.system
    if (verb.target === 'none' && this.#host.thingVerbs(fighter).flatMap(optionVerbs).some(each => each.id === verb.id)) {
      this.#host.useThing(fighter, verb.id)
      return 'taken'
    }
    let target: (Omit<Aim, 'at'> & { squares?: number }) | null = null
    // An area verb is aimed at its player's newest template, as Foundry's 5e places one: no target is needed, but in reach.
    const point = verb.area ? this.#host.pointOf(fighter) : null
    const mine = this.#host.spaceOf(fighter)
    if (point && mine && verb.area?.from === 'target' && verb.reach !== undefined && squaresApart(mine, { at: point, size: 1 }) > verb.reach) return 'waits'
    if (verb.target !== 'none' && !point) {
      const aim = this.#host.aimOf(fighter)
      // As the grid counts it, from a square beside one's space into the other's (SRD 5.2.1, Playing on a Grid: Ranges).
      const away = aim && mine ? squaresApart(mine, spaceOf(aim)) : null
      const inReach = away !== null && (verb.reach === undefined || away <= verb.reach)
      if (aim && (!inReach || (aim.state !== null && actions.status(aim.state) === 'dead'))) return 'waits'
      if (!aim && verb.target === 'other') return 'waits'
      if (aim) target = aimedAt(aim, away)
    }
    // An area of effect: those on the squares the game system lays for it, from the one taking it toward its target's space.
    const aimed = verb.area && !point && (verb.area.from === 'self' || target) ? this.#host.aimOf(fighter) : null
    const toward = point ? { at: point, size: 1 } : aimed ? spaceOf(aimed) : undefined
    // Cover from it is from its point of origin: the one taking it for an area from them (a cone), else the template's point or the target's.
    const origin = !mine || !toward ? null : verb.area?.from === 'self' ? centerOf(mine) : (point ?? centerOf(toward))
    const inArea = verb.area && mine && toward && origin ? this.#host.standingOn(fighter, actions.areaSquares(verb.area, mine.at, toward), origin) : undefined
    const also = verb.targets && verb.targets > 1 ? this.#also(fighter, verb) : []
    const situation = { ...this.#host.situationOf(fighter), ...(also.length ? { also } : {}) }
    // Refused at once, it is not taken; asking a player, it is, what it comes to following their answer.
    let taken: 'taken' | 'refused' = 'taken'
    const run = (rng: Rng) => actions.take(fighter.state, verb.id, target, rng, inArea ? { ...situation, inArea } : situation)
    this.#host.resolve(fighter, run, done => {
      if ('refused' in done) {
        this.#tell(fighter, { t: 'notice', text: done.refused })
        taken = 'refused'
        return
      }
      for (const line of done.logged) this.#host.log(fighter, line)
      if (done.outcomes?.length) this.#host.carryOut(fighter, target?.id ?? null, done.outcomes)
      if (verb.hostile && target?.state && done.logged.length) this.#host.struck(fighter)
    })
    return taken
  }

  /** A verb for several's other targets: the fighter's others in its reach and alive, as many as it takes after its target. */
  #also(fighter: Fighter, verb: Verb): Aimed<unknown>[] {
    const { actions } = this.#host.system
    const mine = this.#host.spaceOf(fighter)
    return (fighter.others ?? []).flatMap(id => {
      const aim = this.#host.aimOf(fighter, id)
      if (!aim || !mine || (aim.state !== null && actions.status(aim.state) === 'dead')) return []
      const away = squaresApart(mine, spaceOf(aim))
      return verb.reach !== undefined && away > verb.reach ? [] : [aimedAt(aim, away)]
    }).slice(0, (verb.targets ?? 1) - 1)
  }
}
