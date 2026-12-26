/**
 * Turns, in an encounter: classic turn-based play, the SRD's way, while everyone else in the world
 * goes on in real time. Those in an encounter (encounters.ts) take turns in its order. A turn starts
 * with the game system's start of a turn (5e: the Reaction back, what lasts running down, a death
 * save for one down); one down does nothing more, and its turn passes at once.
 *
 * On its turn a fighter moves as far as its game system says its turn's movement goes, judged a step
 * at a time, with what it has moved already off it; another creature's space is open to it, Difficult
 * Terrain or closed, as the system says. Each verb it takes is taken as it is chosen, one for each of
 * the system's costs, and what it took is what it has selected until its next turn starts, or to the
 * end of this one for a verb that says so (5e: Disengage). Its turn ends when its driver or one who
 * directs the scene ends it, though never by choice in another creature's space, or when the world's
 * turn timer runs out: then it takes the system's verb for doing nothing (5e: Dodge) if it can, and
 * ending in another's space, the system says what that does (5e: Prone).
 *
 * A creature nobody drives plays its own turn (tactics.ts), a beat at a time so everyone sees it,
 * unless the world's settings give its turn to someone (fights.ts): a follower's to its leader's
 * player or a Game Master, a commanded creature's to its commander. Steps on a turn are quick:
 * movement, not the clock, limits them. Nothing here knows a rule of any game system.
 *
 * An encounter its table kept is held as it comes back (encounters.ts): nobody in it moves or acts and
 * its timer waits, until it goes on from where it stopped, its turn's time and movement as they were.
 *
 * A mount its rider controls (mounts.ts) takes no turn of its own: it moves and acts on its rider's, its movement and the verbs
 * the game system lets a controlled mount take its rider's to spend, with its own ledger, started afresh as its rider's turn
 * starts and as its rider mounts it (5e: "A controlled mount can move and act even on the turn that you mount it").
 */
import type { Verb } from '../../types/actions.ts'
import type { Rng } from '../../types/dice.ts'
import type { Logged } from '../../types/system/actions.ts'
import type { Encounter } from '../encounters.ts'
import type { Leaps } from '../leaps.ts'
import type { Place } from '../places.ts'
import type { Fighter } from '../verbs.ts'
import { chosenVerb } from '../../utils/verbs.ts'
import { Beats, type BeatsHost } from './beats.ts'
import { TurnMovement, type MovementHost, type Riding } from './movement.ts'

const WAIT_FOR_REACTIONS = 'Wait while the others react.'
const HELD = 'The fight waits for everyone in it to come back, or for a Game Master to go on with it.'

type TurnHost = MovementHost & BeatsHost & {
  rng: Rng
  now(): number
  /** Whether a player, by id, may end a fighter's turn: its driver, or one who directs the scene. */
  mayEnd(playerId: string, fighter: Fighter): boolean
  /** Whether a fighter plays its own turn: a creature nobody drives. */
  free(fighter: Fighter): boolean
  /** A creature nobody drives whose turn the world's settings give to someone: they drive it for its turn. Returns how to give it back, or null. */
  lend(fighter: Fighter): (() => void) | null
  log(fighter: Fighter, line: Logged): void
  /** Takes a verb at once, on the fighter's target when it needs one. Returns whether it was taken. */
  takeNow(fighter: Fighter, verb: Verb): boolean
  /** The turn timer the world's settings give a map, in seconds, or null for none. */
  turnSeconds(place: Place): number | null
  sendPace(fighter: Fighter): void
  sendVerbs(fighter: Fighter): void
  /** After anything that may have changed a fighter (fights.ts). */
  settle(): void
  /** An encounter has ended: those in it are let go. */
  finished(place: Place, ids: readonly string[]): void
  /** A fighter's turn has started, its game system's start of a turn done: what the world does then follows (areas.ts, creatures' events). */
  started(fighter: Fighter): void
}

export class Turns {
  readonly #host: TurnHost
  /** The movement each fighter spends on its turn. */
  readonly movement: TurnMovement
  readonly #beats: Beats
  /** Followers driven for their turn by their leader's player, with how to give each back. */
  readonly #lent = new Map<string, () => void>()
  /** How creatures fighting by themselves leap on their way, once the world has made it (leaps.ts). */
  leaps: Leaps | null = null
  /** Who rides what, once the world has made its mounts (mounts.ts). */
  riding: Riding | null = null

  constructor(host: TurnHost) {
    this.#host = host
    this.movement = new TurnMovement(host, {
      holds: fighter => this.holds(fighter), isTurnOf: fighter => this.isTurnOf(fighter), mayMove: fighter => this.#mayMove(fighter),
      riding: () => this.riding,
    })
    this.#beats = new Beats(host, {
      take: (fighter, verb) => this.#takeOnTurn(fighter, verb), end: fighter => this.end(fighter, null), isTurnOf: fighter => this.isTurnOf(fighter),
      gate: (fighter, way, to, entry) => this.movement.gate(fighter, way, to, entry), leaps: () => this.leaps,
    })
  }

  /** An encounter has started: a controlled mount takes its rider's Initiative, and the first in its order takes its turn. */
  begin(encounter: Encounter): void {
    for (const member of [...encounter.members]) {
      const fighter = this.#host.fighter(member.id)
      const rider = fighter ? this.riding?.riderOf(fighter) : null
      if (rider) this.#host.encounters.match(encounter, member.id, rider.id)
    }
    this.#host.encounters.send(encounter.place)
    this.#start(encounter)
  }

  /** Whose turn a fighter moves and acts on: a controlled mount's rider's, anyone else's own. */
  #turnOf(fighter: Fighter): Fighter {
    return this.riding?.riderOf(fighter) ?? fighter
  }

  /** Whether a fighter is on turns: in an encounter, or waiting to join one; a controlled mount, as its rider is. */
  holds(fighter: Fighter): boolean {
    const owner = this.#turnOf(fighter)
    const where = this.#host.where(owner)
    return Boolean(this.#host.encounters.of(owner.id) || (where && this.#host.encounters.on(where.place)?.waiting.has(owner.id)))
  }

  /** Whether it is a fighter's turn now; a controlled mount's, as it is its rider's. */
  isTurnOf(fighter: Fighter): boolean {
    const owner = this.#turnOf(fighter)
    const encounter = this.#host.encounters.of(owner.id)
    return Boolean(encounter && this.#host.encounters.current(encounter) === owner.id)
  }

  /** Why a fighter out of its turn may not move or act: it waits for its turn, or to join the fight. */
  #notYet(fighter: Fighter): string {
    return this.#host.encounters.of(this.#turnOf(fighter).id) ? 'Wait for your turn.' : 'You join the fight as the next round begins.'
  }

  /** Why a fighter on turns may not move now, or null: it is held, not its turn, or it waits on reactions. */
  #mayMove(fighter: Fighter): string | null {
    if (this.#held(fighter)) return HELD
    if (!this.isTurnOf(fighter)) return this.#notYet(fighter)
    return this.#host.waiting(fighter) ? WAIT_FOR_REACTIONS : null
  }

  /**
   * A fighter on turns chooses a verb for a cost: on its turn it is taken at once, if it is offered
   * now and that cost is not spent this turn. Out of its turn nothing is taken, and it is told why.
   */
  take(fighter: Fighter, cost: string, id: string | null): void {
    if (id === null) return
    if (this.#held(fighter)) return this.#tell(fighter, HELD)
    if (!this.isTurnOf(fighter)) return this.#tell(fighter, this.#notYet(fighter))
    if (this.#host.waiting(fighter)) return this.#tell(fighter, WAIT_FOR_REACTIONS)
    const label = this.#host.system.actions.costs.find(each => each.id === cost)?.label ?? 'that'
    if (fighter.selected[cost]) return this.#tell(fighter, `Your ${label} is spent this turn.`)
    const verb = chosenVerb(this.#host.offered(fighter), id, cost)
    if (!verb || verb.unavailable) return this.#tell(fighter, verb?.unavailable ?? 'That is nothing your character can do now.')
    this.#takeOnTurn(fighter, verb)
  }

  /** On its rider's turn, takes a verb for a controlled mount: one the game system lets a controlled mount take. */
  steer(steed: Fighter, id: string): void {
    const verb = this.#host.system.actions.mountActions.includes(id) ? this.#host.offered(steed).find(each => each.id === id) : undefined
    if (!verb) return this.#tell(steed, 'Your mount cannot do that now.')
    this.take(steed, verb.cost, id)
  }

  /**
   * Ends a fighter's turn, by a player who may (its driver, or one who directs the scene), or with null
   * by the game: the turn passes to the next in the order. Nobody ends a turn by choice in another
   * creature's space; one that ends there all the same, the system says what that does.
   */
  end(fighter: Fighter, by: string | null): void {
    const encounter = this.#host.encounters.of(fighter.id)
    if (!encounter || this.#host.encounters.current(encounter) !== fighter.id) return
    if (by !== null && !this.#host.mayEnd(by, fighter)) return
    if (encounter.held) return void (by !== null && this.#host.send(by, { t: 'notice', text: HELD }))
    const where = this.#host.where(fighter)
    const sharing = where ? this.#host.occupants(where.place, where.body.at, fighter) : []
    if (sharing.length && by !== null) {
      return this.#host.send(by, { t: 'notice', text: 'A turn cannot end in another creature\'s space: move out of it first.' })
    }
    if (sharing.length) for (const line of this.#host.system.movement.sharing(fighter.state, sharing.map(other => other.state))) this.#host.log(fighter, line)
    const steed = this.riding?.steedOf(fighter)
    for (const each of steed ? [fighter, steed] : [fighter]) {
      // What works only to the end of the turn it was taken in stops working.
      const offered = this.#host.offered(each)
      for (const [cost, id] of Object.entries(each.selected)) {
        if (chosenVerb(offered, id, cost)?.lasts === 'turn') delete each.selected[cost]
      }
      for (const line of this.#host.system.actions.endTurn(each.state, this.#host.rng, { id: each.id, others: this.#others(encounter.place, each) })) {
        this.#host.log(each, line)
      }
    }
    this.#close(fighter)
    this.#next(encounter)
  }

  /** The scene's timer and the creatures fighting by themselves, as the clock passes. */
  tick(now: number): void {
    for (const encounter of this.#host.encounters.all()) {
      if (encounter.held) continue
      const id = this.#host.encounters.current(encounter)
      const fighter = id === null ? undefined : this.#host.fighter(id)
      if (!fighter || this.#host.where(fighter)?.place !== encounter.place) {
        this.#host.encounters.prune(encounter)
        this.#next(encounter)
        continue
      }
      if (encounter.endsAt !== null && now >= encounter.endsAt) {
        this.#idle(fighter)
        this.end(fighter, null)
        continue
      }
      if (this.#host.free(fighter)) this.#beats.play(encounter, fighter, now)
    }
  }

  /** Tells a fighter's driver its turn again, if it is its turn: as they come in or take it over. */
  resend(fighter: Fighter): void {
    this.movement.send(fighter)
  }

  /**
   * A held encounter goes on from where its table kept it: the turn it was on, with the time it had
   * left and the movement it had spent, and nothing started again.
   */
  resume(encounter: Encounter): void {
    if (!encounter.held) return
    const { msLeft } = encounter.held
    encounter.held = null
    const id = this.#host.encounters.current(encounter)
    const fighter = id === null ? undefined : this.#host.fighter(id)
    if (!fighter || this.#host.where(fighter)?.place !== encounter.place) return this.#next(encounter)
    const seconds = this.#host.turnSeconds(encounter.place)
    const now = this.#host.now()
    encounter.endsAt = seconds === null ? null : now + (msLeft ?? seconds * 1000)
    this.#beats.wait(encounter, now)
    const giveBack = this.#host.lend(fighter)
    if (giveBack) this.#lent.set(fighter.id, giveBack)
    this.#host.encounters.send(encounter.place)
    this.movement.send(fighter)
    this.#host.sendVerbs(fighter)
    this.#host.sendPace(fighter)
  }

  /** One who directs the scene, or the scene saved again, ends an encounter: everyone in it moves in real time again. */
  stop(place: Place): void {
    const encounter = this.#host.encounters.on(place)
    if (encounter) this.#finish(encounter)
  }

  /** Starts the turn of the one whose turn it is now in an encounter. */
  #start(encounter: Encounter): void {
    const id = this.#host.encounters.current(encounter)
    const fighter = id === null ? undefined : this.#host.fighter(id)
    if (!fighter) return this.#finish(encounter)
    if (this.riding?.riderOf(fighter)) return this.#next(encounter)
    const { actions } = this.#host.system
    this.#beats.start(fighter)
    // A controlled mount's turn starts with its rider's.
    const steed = this.riding?.steedOf(fighter)
    fighter.selected = {}
    this.movement.start(fighter, steed)
    for (const each of steed ? [fighter, steed] : [fighter]) {
      for (const line of actions.startTurn(each.state, this.#host.rng, { id: each.id, others: this.#others(encounter.place, each) })) this.#host.log(each, line)
    }
    this.#host.started(fighter)
    const seconds = this.#host.turnSeconds(encounter.place)
    const now = this.#host.now()
    encounter.endsAt = seconds === null ? null : now + seconds * 1000
    this.#beats.wait(encounter, now)
    const giveBack = this.#host.lend(fighter)
    if (giveBack) this.#lent.set(fighter.id, giveBack)
    this.#host.settle()
    this.#host.encounters.send(encounter.place)
    if (actions.status(fighter.state) !== 'up') {
      this.#close(fighter)
      return this.#next(encounter)
    }
    this.movement.send(fighter)
    this.#host.sendVerbs(fighter)
    this.#host.sendPace(fighter)
  }

  /** The turn passes on, or the fight is over: those gone from the map leave it, and newcomers in sight wait to join. */
  #next(encounter: Encounter): void {
    const { encounters } = this.#host
    if (!encounters.all().includes(encounter)) return
    encounters.prune(encounter)
    if (!encounters.goesOn(encounter)) return this.#finish(encounter)
    encounters.notice(encounter)
    for (let tries = 0; tries <= encounter.members.length; tries++) {
      const id = encounters.next(encounter)
      const fighter = id === null ? undefined : this.#host.fighter(id)
      if (id === null) break
      if (fighter && this.#host.where(fighter)?.place === encounter.place && !this.riding?.riderOf(fighter)) return this.#start(encounter)
    }
    this.#finish(encounter)
  }

  /** The encounter is over: those in it are told, and go back to real time. */
  #finish(encounter: Encounter): void {
    const ids = [...encounter.members.map(member => member.id), ...encounter.waiting.keys()]
    this.#beats.forget(encounter)
    this.#host.encounters.end(encounter.place)
    for (const id of ids) {
      const fighter = this.#host.fighter(id)
      if (!fighter) continue
      const steed = this.riding?.steedOf(fighter)
      if (steed) steed.selected = {}
      this.#close(fighter)
      fighter.selected = {}
      this.#host.sendVerbs(fighter)
      this.#host.sendPace(fighter)
    }
    this.#host.finished(encounter.place, ids)
  }

  /** A fighter's turn is over: what it meant to do on it with it, its leader's player gives a follower back, and its driver is told. */
  #close(fighter: Fighter): void {
    this.#host.dropPlan(fighter)
    this.movement.close(fighter)
    const driver = this.#host.driverOf(fighter)
    this.#lent.get(fighter.id)?.()
    this.#lent.delete(fighter.id)
    if (driver) this.#host.send(driver, { t: 'turn', turn: null })
    this.#host.sendPace(fighter)
  }

  /** Takes a verb on a fighter's turn, and charges its cost; the fight may be over once it is. Returns whether it was taken. */
  #takeOnTurn(fighter: Fighter, verb: Verb): boolean {
    // A verb that costs movement (5e's Stand Up) wants that much left.
    const { movement } = this.#host.system
    const moved = this.movement.moved(fighter)
    const after = movement.turnMovement(fighter.state, [...Object.values(fighter.selected), verb.id], 'walk')
    const before = movement.turnMovement(fighter.state, Object.values(fighter.selected), 'walk')
    if (after !== null && before !== null && after < before && after - moved < 0) {
      this.#tell(fighter, 'You have not enough movement left for that.')
      return false
    }
    if (!this.#host.takeNow(fighter, verb)) return false
    fighter.selected[verb.cost] = verb.id
    this.#host.settle()
    this.#host.sendVerbs(fighter)
    this.#host.sendPace(fighter)
    this.movement.send(fighter)
    const encounter = this.#host.encounters.of(fighter.id)
    if (encounter && !this.#host.encounters.goesOn(encounter)) this.#finish(encounter)
    return true
  }

  /** A fighter whose turn ran out takes the game system's verb for doing nothing, if it may still, and the game log says so. */
  #idle(fighter: Fighter): void {
    const id = this.#host.system.actions.idleVerb
    const verb = id === null ? undefined : this.#host.offered(fighter).find(each => each.id === id && !each.unavailable)
    const took = verb !== undefined && !fighter.selected[verb.cost] && this.#takeOnTurn(fighter, verb)
    this.#host.log(fighter, { text: took ? `runs out of time, and takes ${verb.label}.` : 'runs out of time.' })
  }

  /** The others in a fight on a map, as a fighter's turn starting or ending names them. */
  #others(place: Place, fighter: Fighter): { id: string; state: unknown }[] {
    return this.#host.present(place).flatMap(each => (each.fighter === fighter ? [] : [{ id: each.fighter.id, state: each.fighter.state }]))
  }

  /** Whether the encounter a fighter is in, or waits to join, is held. */
  #held(fighter: Fighter): boolean {
    const owner = this.#turnOf(fighter)
    const where = this.#host.where(owner)
    const encounter = this.#host.encounters.of(owner.id) ?? (where ? this.#host.encounters.on(where.place) : null)
    return Boolean(encounter?.held)
  }

  #tell(fighter: Fighter, text: string): void {
    const driver = this.#host.driverOf(this.#turnOf(fighter))
    if (driver) this.#host.send(driver, { t: 'notice', text })
  }
}
