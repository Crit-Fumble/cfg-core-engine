/**
 * Mounts (owner, 2026-11-30; SRD 5.2.1 Mounted Combat): a character rides a creature beside it, one that follows it or that a
 * Game Master marked rideable and that its game system lets it ride (5e: at least a size larger). Mounting and dismounting
 * cost the movement the system says (5e: half its Speed): in real time the time walking that far takes. A mount trained to
 * accept a rider, as its kind is (the system's) or as a Game Master set, is controlled: it moves as its rider steps, at its own
 * Speeds; an untrained one goes where it likes, carrying its rider. A rider stands where its mount does, on its back, taking no
 * room of its own, and dismounting puts it on an open square beside it. A rider is shaken, as its game system says what comes
 * of it (5e: a DC 10 Dexterity save or it falls off, Prone, beside its mount), when an effect is about to move its mount against
 * its will, or it or its mount is knocked Prone (or down); one that keeps its seat lying there is not shaken again until it is
 * up. An effect that moves a rider pushes it off, onto its feet (owner, 2026-11-30). On a map travelers cross a mount goes with
 * its rider, as its rider goes with its party's token (riding.ts). A mount ridden hard (groups.ts) tires after so long, as the
 * game system says, and rests when its rider rests, or when it carries nobody anywhere for a rest's length of its world's
 * time, left behind (owner, 2026-11-30). In an encounter, mounting and dismounting take the
 * rider's movement on its turn, and a controlled mount moves and acts on its rider's turn, taking only the verbs the system
 * lets it, as its rider chooses them (turns.ts). Nothing here knows a rule.
 */
import type { Facing, Vec } from '../types/grid.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { squaresApart } from '../utils/footprint.ts'
import { same } from '../utils/grid.ts'
import { floorAt } from '../utils/height.ts'
import { isCrowded, isOpen } from '../utils/map.ts'
import type { Logged } from '../types/system/actions.ts'
import type { Unseating } from '../types/system/movement.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Rng } from '../types/dice.ts'
import type { Creatures } from './creatures/creatures.ts'
import type { Creature } from './live-creature.ts'
import { heightView, playerView, type Place, type Player } from './places.ts'
import type { Riding } from './turns/movement.ts'
import type { Turns } from './turns/turns.ts'
import type { Fighter } from './verbs.ts'

type MountHost = {
  system: GameSystem
  rng: Rng
  now(): number
  creatures: Creatures
  turns: Turns
  player(id: string): Player | undefined
  players(): Iterable<Player>
  send(playerId: string, message: ServerMessage): void
  /** Sends a message to everyone on a player's map but the player, and one more if named. */
  tellOthers(player: Player, message: ServerMessage, also?: string | null): void
  /** Puts a character down on the floor where it stands, the way that works there (heights.ts). */
  land(player: Player): void
  /** A world's game time now, in seconds (clocks.ts). */
  time(world: string): number
  /** Whether a player's character is on a map travelers cross (journeys.ts). */
  crossing(player: Player): boolean
  /** Who rides what changed: each group's members are told how it travels (groups.ts). */
  ridden(): void
  /** How many of a cell's places those in it take, leaving one out; and how many one takes while exploring. */
  others(place: Place, at: Vec, except: unknown): number
  placesOf(state: unknown, place: Place): number
  sendPace(player: Player): void
  log(player: Player, line: Logged): void
  /** The verbs selected for a player's character, which may hurry it. */
  selectedOf(player: Player): readonly string[]
}

export class Mounts implements Riding {
  readonly #host: MountHost
  /** The rider steering its mount now, whose screen moved it already. */
  #steering: Player | null = null
  /** Riders shaken that kept their seats, by id, while they or their mounts still lie there. */
  readonly #shaken = new Set<string>()

  constructor(host: MountHost) {
    this.#host = host
  }

  /** Whether a creature is trained to accept a rider: as a Game Master set, else as its kind is. */
  controlled(creature: Creature): boolean {
    return creature.def.trained ?? this.#host.system.movement.trainedMount(creature.def.statBlock ?? null)
  }

  /** Who rides a creature, by its fighter, where it is controlled; null for one ridden by nobody, or going where it likes. */
  riderOf(fighter: Fighter): Player | null {
    const creature = this.#host.creatures.get(fighter.id)
    return creature?.rider && this.controlled(creature) ? (this.#host.player(creature.rider) ?? null) : null
  }

  /** The controlled mount a player's character rides, by its fighter; null for none. */
  steedOf(fighter: Fighter): Fighter | null {
    const mount = this.#host.player(fighter.id)?.mount
    const creature = mount ? this.#host.creatures.get(mount) : undefined
    return creature && this.controlled(creature) ? creature.fighter : null
  }

  /** Why a player's character may not mount a creature now; null where it may. */
  #refusal(player: Player, creature: Creature): string | null {
    const { movement, actions } = this.#host.system
    const body = player.body
    if (!body || creature.place !== player.place) return 'It is not here.'
    if (creature.rider || creature.controller) return `${creature.def.name} is taken.`
    if (creature.leader !== player.id && !creature.def.rideable) return `${creature.def.name} is not yours to ride.`
    if (actions.status(creature.fighter.state) !== 'up') return `${creature.def.name} cannot carry you now.`
    const space = { at: creature.body.at, size: movement.space(creature.fighter.state) }
    if (squaresApart({ at: body.at, size: 1 }, space) > 1 || body.elevation !== creature.body.elevation) return `Stand beside ${creature.def.name} first.`
    return movement.rides(player.state, creature.fighter.state)
  }

  /** A player's character mounts a creature beside it, at the cost of its movement. */
  mount(player: Player, id: string): void {
    const creature = this.#host.creatures.get(id)
    const refuse = (text: string): void => this.#host.send(player.id, { t: 'notice', text })
    if (!creature || !player.body || player.mount) return
    const refused = this.#refusal(player, creature)
    if (refused) return refuse(refused)
    if (!this.#spend(player)) return
    const body = player.body
    player.mount = creature.id
    creature.rider = player.id
    creature.goal = null
    creature.stepEndsAt = Math.max(creature.stepEndsAt, player.step.endsAt)
    Object.assign(body, { at: { ...creature.body.at }, elevation: creature.body.elevation, facing: creature.body.facing })
    this.#host.creatures.reshow(creature.id)
    this.#show(player)
    this.#host.log(player, { text: `mounts ${creature.def.name}${this.controlled(creature) ? '.' : ', which goes where it likes.'}` })
    player.paceSent = ''
    this.#host.sendPace(player)
    if (this.controlled(creature)) this.#host.turns.movement.steered(player, creature.fighter)
    this.#host.ridden()
  }

  /** A player's character gets down from what it rides, onto an open square beside it, at the cost of its movement. */
  dismount(player: Player): void {
    const creature = player.mount ? this.#host.creatures.get(player.mount) : undefined
    if (!creature || !player.body) return
    const to = this.#landing(player, creature)
    if (!to) return this.#host.send(player.id, { t: 'notice', text: 'There is no room to get down here.' })
    if (!this.#spend(player)) return
    this.#letGo(player, creature, to)
    this.#host.log(player, { text: `dismounts ${creature.def.name}.` })
  }

  /** A rider's step: its mount takes it, if it is controlled. Returns false for one who rides nothing. */
  step(player: Player, to: Vec, facing: Facing, elevation?: number): boolean {
    const creature = player.mount ? this.#host.creatures.get(player.mount) : undefined
    if (!player.mount) return false
    const body = player.body
    if (!creature || !body) {
      player.mount = null
      return false
    }
    const back = (text: string): true => {
      this.#host.send(player.id, { t: 'notice', text })
      this.#host.send(player.id, { t: 'position', ...body.at, facing: body.facing, ...heightView(body) })
      return true
    }
    // On a map travelers cross, a rider travels as its party does, its mount going with it.
    if (this.#host.crossing(player)) return false
    if (!this.controlled(creature)) return back(`${creature.def.name} goes where it likes.`)
    this.#steering = player
    try {
      this.#host.creatures.driving.stepAs(creature, player, to, facing, elevation)
    } finally {
      this.#steering = null
    }
    return true
  }

  /** A rider moved on a map travelers cross, by a step or with its party's token: its mount goes with it. */
  follow(player: Player): void {
    const creature = player.mount ? this.#host.creatures.get(player.mount) : undefined
    if (!creature || !player.body || creature.place !== player.place || same(creature.body.at, player.body.at)) return
    this.#steering = player
    try {
      this.#host.creatures.put(creature.id, creature.place, player.body.at)
    } finally {
      this.#steering = null
    }
  }

  /** How a player's character rides there: on a mount ready to ride hard, on one too tired to, or on none. */
  readiness(player: Player): 'ready' | 'tired' | null {
    const creature = player.mount ? this.#host.creatures.get(player.mount) : undefined
    if (!creature || creature.place !== player.place) return null
    return this.#tired(creature) ? 'tired' : 'ready'
  }

  /**
   * A rider's journey across a map travelers cross took so many milliseconds of game time, ridden hard or not: its mount goes with
   * it, and ridden hard, tires as its game system says. Returns whether its mount is too tired to ride hard now.
   */
  traveled(player: Player, ms: number, hard: boolean): boolean {
    const creature = player.mount ? this.#host.creatures.get(player.mount) : undefined
    if (!creature) return false
    this.follow(player)
    if (hard) creature.riddenHard += ms / 1000
    return this.#tired(creature)
  }

  /** A rider rests, and the mount it rides rests with it, as though the rider got down for it (owner, 2026-11-30). */
  rested(player: Player): void {
    const creature = player.mount ? this.#host.creatures.get(player.mount) : undefined
    if (creature) creature.riddenHard = 0
  }

  /** Whether a mount ridden hard is too tired to be again: rested, after its rest's length carrying nobody, it is not. */
  #tired(creature: Creature): boolean {
    const rules = this.#host.system.travel?.hardRide
    if (!rules || creature.riddenHard === 0) return false
    const time = this.#host.time(creature.place.map.world)
    if (creature.workedAt !== null && time - creature.workedAt >= rules.rest) creature.riddenHard = 0
    return creature.riddenHard >= rules.seconds
  }

  /** On its turn, a rider takes a verb for the controlled mount it rides (5e: Dash, Disengage or Dodge). */
  steed(player: Player, verb: string): void {
    const creature = player.mount ? this.#host.creatures.get(player.mount) : undefined
    const refuse = (text: string): void => this.#host.send(player.id, { t: 'notice', text })
    if (!creature) return refuse('You ride nothing.')
    if (!this.controlled(creature)) return refuse(`${creature.def.name} goes where it likes.`)
    if (!this.#host.turns.holds(player)) return refuse(`${creature.def.name} takes its actions in a fight, on your turn.`)
    this.#host.turns.steer(creature.fighter, verb)
  }

  /**
   * An effect is about to move someone against its will (fights.ts): a mount's rider is shaken first, and may come off beside it
   * before it goes; a rider moved is pushed off its mount, onto its feet. Returns whether it moved.
   */
  shoved(id: string, move: () => boolean): boolean {
    const creature = this.#host.creatures.get(id)
    const rider = creature?.rider ? this.#host.player(creature.rider) : undefined
    if (creature && rider) this.#shake(rider, creature, 'moved')
    const moved = move()
    const pushed = this.#host.player(id)
    const ridden = pushed?.mount ? this.#host.creatures.get(pushed.mount) : undefined
    if (moved && pushed?.body && ridden) {
      this.#host.log(pushed, { text: `is pushed off ${ridden.def.name}.` })
      this.#letGo(pushed, ridden, pushed.body.at)
    }
    return moved
  }

  /** After anything that may have changed someone (fights.ts): a rider knocked Prone, or whose mount was, is shaken, once while it lies. */
  settle(): void {
    const { actions } = this.#host.system
    for (const player of this.#host.players()) {
      const creature = player.mount ? this.#host.creatures.get(player.mount) : undefined
      if (!creature) continue
      const how: Unseating | null = actions.lying(creature.fighter.state) ? 'mount-prone' : actions.lying(player.state) ? 'prone' : null
      if (!how) this.#shaken.delete(player.id)
      else if (!this.#shaken.has(player.id)) this.#shake(player, creature, how)
    }
  }

  /** A rider is shaken: whether it comes off is its game system's to say, and one that does lands beside its mount. */
  #shake(player: Player, creature: Creature, how: Unseating): void {
    const { off, logged } = this.#host.system.movement.unseated(player.state, this.#host.rng, how)
    for (const line of logged) this.#host.log(player, line)
    this.#shaken.add(player.id)
    if (off) this.#letGo(player, creature, this.#landing(player, creature) ?? creature.body.at)
  }

  /**
   * A creature moved, as everyone on its map was told (`moved`): its rider goes with it, everyone told but the one who steered
   * it, who saw it already. A creature gone from its map leaves its rider where it stood.
   */
  carried(moved: ServerMessage, steeredBy: Player | null | undefined): void {
    if (moved.t !== 'actor.move' && moved.t !== 'actor.remove') return
    const creature = this.#host.creatures.get(moved.id)
    if (!creature) {
      // Gone from the world: whoever rode it is left standing where it was.
      if (moved.t === 'actor.remove') for (const each of this.#host.players()) if (each.mount === moved.id && each.body) this.#letGo(each, null, each.body.at)
      return
    }
    const rider = creature.rider ? this.#host.player(creature.rider) : undefined
    if (!rider?.body) return
    if (rider.place !== creature.place) return this.#letGo(rider, creature, rider.body.at)
    if (moved.t === 'actor.remove') return
    creature.workedAt = this.#host.time(creature.place.map.world)
    const body = rider.body
    Object.assign(body, { at: { ...creature.body.at }, elevation: creature.body.elevation, facing: creature.body.facing })
    rider.step = { ...rider.step, endsAt: Math.max(rider.step.endsAt, creature.stepEndsAt) }
    const where = { ...body.at, facing: body.facing, ...heightView(body) }
    this.#host.tellOthers(rider, { t: 'actor.move', id: rider.id, ...where, ms: moved.ms })
    if (steeredBy !== rider && this.#steering !== rider) this.#host.send(rider.id, { t: 'position', ...where, ms: moved.ms })
  }

  /** Where a rider gets down: the open square beside its mount, round it from the way it faces, that is not crowded. */
  #landing(player: Player, creature: Creature): Vec | null {
    const { movement, grid } = this.#host.system
    const { place } = creature
    const space = { at: creature.body.at, size: movement.space(creature.fighter.state) }
    const own = this.#host.placesOf(player.state, place)
    const ring: Vec[] = []
    for (let y = space.at.y - 1; y <= space.at.y + space.size; y++) {
      for (let x = space.at.x - 1; x <= space.at.x + space.size; x++) if (squaresApart({ at: { x, y }, size: 1 }, space) === 1) ring.push({ x, y })
    }
    return ring.find(at => isOpen(place.map, at) && floorAt(place.map, at) === 0 && !isCrowded(place.map, grid, at, this.#host.others(place, at, player), own))
      ?? null
  }

  /** It is no longer ridden: its rider stands on a square, on its floor, and the creature, if it is still there, goes back to what it did. */
  #letGo(player: Player, creature: Creature | null, to: Vec): void {
    const steered = creature && this.controlled(creature)
    this.#shaken.delete(player.id)
    player.mount = null
    if (creature) creature.rider = null
    if (creature) this.#host.creatures.reshow(creature.id)
    if (steered) this.#host.turns.movement.unsteered(player, creature.fighter)
    if (creature?.leader && !creature.controller) creature.goal = { kind: 'follow', target: creature.leader }
    this.#host.ridden()
    if (!player.body) return
    player.body.at = { ...to }
    this.#host.land(player)
    this.#show(player)
    player.paceSent = ''
    this.#host.sendPace(player)
  }

  /**
   * Mounting or dismounting takes its movement: on turns, that much of its turn's; in real time, as long as walking that far.
   * Returns whether it may now.
   */
  #spend(player: Player): boolean {
    const { movement } = this.#host.system
    const now = this.#host.now()
    if (now < player.step.endsAt) return false
    const cost = movement.mountCost(player.state)
    const turn = this.#host.turns.movement.mounting(player, cost)
    if (turn && 'refused' in turn) {
      this.#host.send(player.id, { t: 'notice', text: turn.refused })
      return false
    }
    const pace = movement.pace(player.state, this.#host.selectedOf(player), 'walk')
    const squareMs = ((pace.hurried ?? pace.walk) ?? 0) * 1000
    const ms = turn ? turn.ms : (cost / movement.stepCost(player.state, 'walk', 1)) * squareMs
    player.step = { endsAt: now + ms, cost: 1, dashable: false, dashed: false }
    return true
  }

  /**
   * Everyone on its map, and its player, sees a character where it is now, on its mount's back or not; its player's screen waits
   * out the movement that took, as a step's.
   */
  #show(player: Player): void {
    const body = player.body!
    const view = playerView(player, body, player.mount ? 1 : this.#host.placesOf(player.state, player.place))
    this.#host.tellOthers(player, { t: 'actor.add', actor: view })
    this.#host.send(player.id, { t: 'actor.add', actor: view })
    const ms = Math.max(0, Math.round(player.step.endsAt - this.#host.now()))
    this.#host.send(player.id, { t: 'position', ...body.at, facing: body.facing, ...heightView(body), ...(ms ? { ms } : {}) })
  }
}
