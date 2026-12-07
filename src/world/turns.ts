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
import { overlaps, terrainFor } from '../utils/footprint.ts'
import { avoidingChasms } from '../utils/map.ts'
import type { Verb } from '../types/actions.ts'
import type { Vec } from '../types/grid.ts'
import { JUMP, MOVEMENT_ACTIONS } from '../config/movement.ts'
import type { Rng } from '../types/dice.ts'
import { type MovementAction } from '../types/movement.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import type { TurnView } from '../types/protocol/protocol.ts'
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import { arrived, nextMove, type Heading } from './behavior.ts'
import type { Encounter, Encounters, Present } from './encounters.ts'
import type { Leaps } from './leaps.ts'
import type { Body, Place } from './places.ts'
import { beat, moreMovement, type Notices } from './tactics.ts'
import type { Fighter } from './verbs.ts'
import { chosenVerb } from '../utils/verbs.ts'

/** How long a square of movement takes to show on a turn, in milliseconds: quick, since movement limits it, not time. */
export const TURN_STEP_MS = 200
/** How long apart a creature fighting by itself does each thing on its turn, so everyone sees it. */
export const BEAT_MS = 400
const WAIT_FOR_REACTIONS = 'Wait while the others react.'
const HELD = 'The fight waits for everyone in it to come back, or for a Game Master to go on with it.'

/** Who rides a controlled mount, and what controlled mount a rider rides, as the world's mounts say (mounts.ts). */
export type Riding = { riderOf(fighter: Fighter): Fighter | null; steedOf(fighter: Fighter): Fighter | null }

/** Another creature in a square, as one moving into it sees it: its state, and whether it is an ally. */
type Occupant = { state: unknown; ally: boolean }

type TurnHost = {
  system: GameSystem
  rng: Rng
  now(): number
  send(playerId: string, message: ServerMessage): void
  encounters: Encounters
  present(place: Place): Present[]
  /** Whether one on a map notices another, as the world's settings say how near. */
  notices: Notices
  fighter(id: string): Fighter | undefined
  where(fighter: Fighter): { place: Place; body: Body } | null
  /** Who drives a fighter now, by their player id; null for nobody. */
  driverOf(fighter: Fighter): string | null
  /** Whether a player, by id, may end a fighter's turn: its driver, or one who directs the scene. */
  mayEnd(playerId: string, fighter: Fighter): boolean
  /** Whether a fighter plays its own turn: a creature nobody drives. */
  free(fighter: Fighter): boolean
  /** A creature nobody drives whose turn the world's settings give to someone: they drive it for its turn. Returns how to give it back, or null. */
  lend(fighter: Fighter): (() => void) | null
  log(fighter: Fighter, line: Logged): void
  /** What a fighter may do now, its game system's verbs and what it may do with things beside it. */
  offered(fighter: Fighter): Verb[]
  /** Takes a verb at once, on the fighter's target when it needs one. Returns whether it was taken. */
  takeNow(fighter: Fighter, verb: Verb): boolean
  aim(fighter: Fighter, id: string | null): void
  /** The creatures and characters standing in a square of a map, but one. */
  occupants(place: Place, at: Vec, except: Fighter): Occupant[]
  /** The squares of movement entering a square costs by the map alone (its terrain and its things), as the system's grid prices it. */
  entryAt(place: Place, at: Vec, fighter: Fighter): number
  /** Moves a creature playing its own turn a square, its step taking so long. */
  stepCreature(fighter: Fighter, to: Vec, ms: number): void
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
  /** Where a creature's events send it (creatures.ts), which its turn follows before it fights by its tactic; null for none. */
  headingOf(fighter: Fighter): Heading | null
  /** Whether a fighter waits on reactions its step drew (reactions.ts). */
  waiting(fighter: Fighter): boolean
}

export class Turns {
  readonly #host: TurnHost
  /** What each fighter on its turn has moved, in the game system's own measure, by its id. */
  readonly #moved = new Map<string, number>()
  /** When a creature fighting by itself does its next thing, by encounter. */
  readonly #beatAt = new Map<Encounter, number>()
  /** Followers driven for their turn by their leader's player, with how to give each back. */
  readonly #lent = new Map<string, () => void>()
  /** Creatures their events sent somewhere this turn: their turn is the events', and ends there, their tactic waiting. */
  readonly #sent = new Set<string>()
  /** Controlled mounts ridden on a turn, by their ids, with whose turn: what each spent holds to that turn's end, got down from or not. */
  readonly #ridden = new Map<string, string>()
  /** How creatures fighting by themselves leap on their way, once the world has made it (leaps.ts). */
  leaps: Leaps | null = null
  /** Who rides what, once the world has made its mounts (mounts.ts). */
  riding: Riding | null = null

  constructor(host: TurnHost) {
    this.#host = host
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

  /**
   * Judges a step a fighter on turns takes the way it moves, into a square of the map `entry` squares
   * of movement dear, and charges it: null for one not on turns, who moves in real time; else the
   * milliseconds it takes to show, or why it may not.
   */
  gate(fighter: Fighter, way: MovementAction, to: Vec, entry: number): { ms: number } | { refused: string } | null {
    if (!this.holds(fighter)) return null
    const refused = this.#mayMove(fighter)
    if (refused) return { refused }
    const where = this.#host.where(fighter)!
    const { movement, grid } = this.#host.system
    let dear = entry
    for (const other of this.#host.occupants(where.place, to, fighter)) {
      const passing = movement.passing(fighter.state, other)
      if (passing === 'closed') return { refused: 'Someone is in the way.' }
      if (passing === 'difficult') dear = Math.max(dear, grid.difficultCost)
    }
    const cost = movement.stepCost(fighter.state, way, dear)
    const left = this.left(fighter, way)
    if (left === null || cost > left) return { refused: 'You have no movement left this turn.' }
    this.#moved.set(fighter.id, (this.#moved.get(fighter.id) ?? 0) + cost)
    this.#sendTurn(fighter)
    return { ms: dear * TURN_STEP_MS }
  }

  /** Why a fighter on turns may not move now, or null: it is held, not its turn, or it waits on reactions. */
  #mayMove(fighter: Fighter): string | null {
    if (this.#held(fighter)) return HELD
    if (!this.isTurnOf(fighter)) return this.#notYet(fighter)
    return this.#host.waiting(fighter) ? WAIT_FOR_REACTIONS : null
  }

  /**
   * A fighter on turns about to leap (leaps.ts): the movement it has left walking and the costs it has not spent this turn; null for
   * one not on turns, who leaps in real time; or why it may not move now.
   */
  leapTurn(fighter: Fighter): { left: number; unspent: string[] } | { refused: string } | null {
    if (!this.holds(fighter)) return null
    const refused = this.#mayMove(fighter)
    if (refused) return { refused }
    const unspent = this.#host.system.actions.costs.flatMap(cost => (fighter.selected[cost.id] ? [] : [cost.id]))
    return { left: this.left(fighter, 'walk') ?? 0, unspent }
  }

  /** The others standing in a square of a map, as a fighter moving into it sees them. */
  occupantsAt(place: Place, at: Vec, fighter: Fighter): Occupant[] {
    return this.#host.occupants(place, at, fighter)
  }

  /** Charges a fighter on its turn for a leap its game system priced: `cost` of its movement, and a cost it spends as well. */
  chargeLeap(fighter: Fighter, cost: number, spends: string | undefined): void {
    this.#moved.set(fighter.id, (this.#moved.get(fighter.id) ?? 0) + cost)
    if (spends) fighter.selected[spends] = JUMP
    this.#sendTurn(fighter)
  }

  /**
   * A fighter on turns mounts or dismounts (mounts.ts), at `cost` of its movement walking: null for one not on turns, who does it
   * in real time; else why it may not, or the milliseconds it takes to show, charged.
   */
  mounting(fighter: Fighter, cost: number): { ms: number } | { refused: string } | null {
    if (!this.holds(fighter)) return null
    const refused = this.#mayMove(fighter)
    if (refused) return { refused }
    const { movement } = this.#host.system
    if (cost > (this.left(fighter, 'walk') ?? 0)) return { refused: 'You have not enough movement left this turn.' }
    this.#moved.set(fighter.id, this.moved(fighter) + cost)
    this.#sendTurn(fighter)
    return { ms: (cost / movement.stepCost(fighter.state, 'walk', 1)) * TURN_STEP_MS }
  }

  /**
   * A rider on turns has mounted a creature it controls: the mount moves and acts on its rider's turn from now, its Initiative its
   * rider's; afresh, unless it was ridden already this turn, when it has what it had left.
   */
  steered(rider: Fighter, steed: Fighter): void {
    if (!this.holds(rider)) return
    if (this.#ridden.get(steed.id) !== rider.id) this.#ride(rider, steed)
    const encounter = this.#host.encounters.of(rider.id)
    if (encounter && this.#host.encounters.of(steed.id) === encounter) this.#host.encounters.match(encounter, steed.id, rider.id)
    this.#sendTurn(rider)
  }

  /**
   * A rider has got down from a creature it controlled: its turn is told it moves on its own feet again, and the creature goes
   * back to the Initiative it rolled (owner, 2026-11-30).
   */
  unsteered(rider: Fighter, steed: Fighter): void {
    const encounter = this.#host.encounters.of(steed.id)
    if (encounter) this.#host.encounters.unmatch(encounter, steed.id)
    this.#sendTurn(rider)
  }

  /** A controlled mount starts its part of its rider's turn: nothing taken, nothing moved. */
  #ride(rider: Fighter, steed: Fighter): void {
    steed.selected = {}
    this.#moved.set(steed.id, 0)
    this.#ridden.set(steed.id, rider.id)
  }

  /** The movement a fighter has spent on its turn, in its game system's unit. */
  moved(fighter: Fighter): number {
    return this.#moved.get(fighter.id) ?? 0
  }

  /** The movement a fighter has left on its turn moving a way; null when it is not its turn, or it cannot move so. */
  left(fighter: Fighter, way: MovementAction): number | null {
    if (!this.isTurnOf(fighter)) return null
    const total = this.#host.system.movement.turnMovement(fighter.state, Object.values(fighter.selected), way)
    return total === null ? null : total - (this.#moved.get(fighter.id) ?? 0)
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
      if (this.#host.free(fighter) && now >= (this.#beatAt.get(encounter) ?? 0)) {
        this.#beatAt.set(encounter, now + BEAT_MS)
        this.#beat(fighter)
      }
    }
  }

  /** Tells a fighter's driver its turn again, if it is its turn: as they come in or take it over. */
  resend(fighter: Fighter): void {
    this.#sendTurn(fighter)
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
    this.#beatAt.set(encounter, now + BEAT_MS)
    const giveBack = this.#host.lend(fighter)
    if (giveBack) this.#lent.set(fighter.id, giveBack)
    this.#host.encounters.send(encounter.place)
    this.#sendTurn(fighter)
    this.#host.sendVerbs(fighter)
    this.#host.sendPace(fighter)
  }

  /** What a fighter on its turn had moved, as its table kept it. */
  restoreMoved(id: string, moved: number): void {
    this.#moved.set(id, moved)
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
    this.#sent.delete(fighter.id)
    // A controlled mount's turn starts with its rider's.
    const steed = this.riding?.steedOf(fighter)
    fighter.selected = {}
    this.#moved.set(fighter.id, 0)
    if (steed) this.#ride(fighter, steed)
    for (const each of steed ? [fighter, steed] : [fighter]) {
      for (const line of actions.startTurn(each.state, this.#host.rng, { id: each.id, others: this.#others(encounter.place, each) })) this.#host.log(each, line)
    }
    this.#host.started(fighter)
    const seconds = this.#host.turnSeconds(encounter.place)
    const now = this.#host.now()
    encounter.endsAt = seconds === null ? null : now + seconds * 1000
    this.#beatAt.set(encounter, now + BEAT_MS)
    const giveBack = this.#host.lend(fighter)
    if (giveBack) this.#lent.set(fighter.id, giveBack)
    this.#host.settle()
    this.#host.encounters.send(encounter.place)
    if (actions.status(fighter.state) !== 'up') {
      this.#close(fighter)
      return this.#next(encounter)
    }
    this.#sendTurn(fighter)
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
    this.#beatAt.delete(encounter)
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

  /** A fighter's turn is over: its leader's player gives a follower back, and its driver is told. */
  #close(fighter: Fighter): void {
    this.#moved.delete(fighter.id)
    // A mount ridden on the turn is done with it; one in no fight is done with what it took, too.
    for (const [id, rider] of this.#ridden) {
      if (rider !== fighter.id) continue
      this.#ridden.delete(id)
      this.#moved.delete(id)
      const steed = this.#host.fighter(id)
      if (steed && !this.holds(steed)) steed.selected = {}
    }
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
    const moved = this.#moved.get(fighter.id) ?? 0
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
    this.#sendTurn(fighter)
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
    if (rise && this.#takeOnTurn(fighter, rise)) return
    // A square is free for its space where no one else's space shares a square with it there.
    const size = this.#host.system.movement.space(fighter.state)
    const free = (at: Vec): boolean => !present.some(each => each.fighter !== fighter && overlaps({ at, size }, each))
    // Where its events send it (owner, 2026-11-27: creatures' events run in fights), it goes, in place of its tactic; there, its turn ends.
    const sent = this.#host.headingOf(fighter)
    if (sent) this.#sent.add(fighter.id)
    else if (this.#sent.has(fighter.id)) return this.end(fighter, null)
    const next = !sent && me ? beat(where.place, me, present, verbs, spent, this.#host.notices) : null
    const heading: Heading | null = sent ?? (next && 'toward' in next ? { toward: next.around.at, within: next.within, around: next.around } : null)
    if (next && 'take' in next) {
      this.#host.aim(fighter, next.target)
      if (this.#takeOnTurn(fighter, next.take)) return
    } else if (heading && !arrived(where.body.at, heading, size)) {
      const leaping = this.leaps?.plan(fighter, where.place) ?? null
      const terrain = avoidingChasms(terrainFor(where.place.terrain, where.place.map, size, this.#host.system.grid.squeezes), where.place.map)
      const move = nextMove(terrain, where.body.at, heading, free, size, leaping)
      if (move && 'leap' in move && this.leaps?.leapFor(fighter.id, move.leap)) return
      if (move && 'step' in move && this.#stepCreature(fighter, where, move.step)) return
      const dash = moreMovement(verbs, spent)
      if (dash && this.#takeOnTurn(fighter, dash)) return
    }
    if (this.isTurnOf(fighter)) this.end(fighter, null)
  }

  /** A creature playing its own turn steps a square, if its movement lets it. Returns whether it did. */
  #stepCreature(fighter: Fighter, where: { place: Place; body: Body }, to: Vec): boolean {
    const way = MOVEMENT_ACTIONS.includes(where.body.action) ? where.body.action : 'walk'
    const judged = this.gate(fighter, way, to, this.#host.entryAt(where.place, to, fighter))
    if (!judged || 'refused' in judged) return false
    this.#host.stepCreature(fighter, to, judged.ms)
    return true
  }

  /**
   * Tells a fighter's driver, on its turn, the movement it has left each way it can move and what a square costs each way; a
   * rider's, its controlled mount's, with the verbs the mount may take and what it took.
   */
  #sendTurn(fighter: Fighter): void {
    const rider = this.riding?.riderOf(fighter)
    if (rider) return this.#sendTurn(rider)
    const driver = this.#host.driverOf(fighter)
    if (!driver || !this.isTurnOf(fighter)) return
    const { movement, actions } = this.#host.system
    const steed = this.riding?.steedOf(fighter) ?? null
    const mover = steed ?? fighter
    const ways: TurnView['ways'] = {}
    for (const way of movement.actions(mover.state)) {
      const left = this.left(mover, way)
      if (left !== null) ways[way] = { left, square: movement.stepCost(mover.state, way, 1) }
    }
    const verbs = steed ? this.#host.offered(steed).filter(verb => actions.mountActions.includes(verb.id)) : []
    const ridden = steed ? { steed: { id: steed.id, verbs, selected: { ...steed.selected } } } : {}
    this.#host.send(driver, { t: 'turn', turn: { actor: fighter.id, ways, unit: movement.unit, ...ridden } })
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
