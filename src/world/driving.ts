/**
 * Driving a creature (creatures.ts): the steps and leaps of the creature a player plays, judged as a character's are, the way it
 * prefers to move, how it moves told to its player, and what a square takes it each way, as a creature going its own way walks
 * too. Nothing here knows a rule of any game system.
 */
import { CREATURE_KIND_LABEL } from '../config/creatures.ts'
import type { Facing, Vec } from '../types/grid.ts'
import { JUMP, MOVEMENT_ACTIONS } from '../config/movement.ts'
import type { Space } from '../types/footprint.ts'
import { type ChosenAction } from '../types/movement.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { cellsApart } from '../utils/cells.ts'
import { spaceCost, terrainFor } from '../utils/footprint.ts'
import { same } from '../utils/grid.ts'
import { floorAt, heightStep, paidWay, reach, wayInto, waysFrom, type Paces } from '../utils/height.ts'
import { entryCost } from '../utils/map.ts'
import { basesAcross } from '../utils/scale.ts'
import type { CreatureHost } from './creatures/creatures.ts'
import { journeyMs } from './journeys.ts'
import type { Mover } from './leaps.ts'
import type { Creature } from './live-creature.ts'
import { heightView, type Player } from './places.ts'
import { TURN_STEP_MS } from './turns/movement.ts'

/** A step may arrive this much before the one before it has ended, for the time a message takes to travel. */
export const EARLY_STEP_MS = 150

type DrivingHost = CreatureHost & {
  creature(id: string): Creature | undefined
  spaceOf(creature: Creature): Space
}

export class Driving {
  readonly #host: DrivingHost

  constructor(host: DrivingHost) {
    this.#host = host
  }

  /**
   * The milliseconds a square of movement takes a creature each way it can move now, as its game system paces it, on its map's
   * scale; on a map travelers cross, a journey's time at the system's first pace (journeys.ts).
   */
  pacesOf({ fighter, place }: Creature): Paces {
    const paces: Paces = {}
    const [scaled, journey] = [basesAcross(place.map.grid), journeyMs(this.#host.system, place.map)]
    for (const way of MOVEMENT_ACTIONS) {
      const seconds = this.#host.system.movement.pace(fighter.state, [], way).walk
      if (seconds !== null) paces[way] = journey ?? seconds * 1000 * scaled
    }
    return paces
  }

  /** The milliseconds a square of movement takes a creature the way it moves now; null while it cannot move. */
  squareMs(creature: Creature): number | null {
    const paces = this.pacesOf(creature)
    return paces[creature.body.action] ?? paces.walk ?? null
  }

  /**
   * How the creature a player drives moves now, the way it prefers, what a square takes it each way it has, and how far it may
   * jump; in words, its Speed and those for the ways it can move from where it stands.
   */
  sendPace(player: Player, creature: Creature): void {
    const { def, body, place } = creature
    // On turns in a fight a square shows quickly, however far its movement takes it.
    const quick = this.#host.onTurns(creature.fighter)
    const ways = Object.fromEntries(
      Object.entries(this.pacesOf(creature)).map(([way, ms]) => [way, { walkMs: quick ? TURN_STEP_MS : Math.round(ms), hurriedMs: null }]),
    )
    const here = waysFrom(place.map, body.at, body.elevation, MOVEMENT_ACTIONS.filter(way => ways[way]))
    // Its rider moves as it does (mounts.ts), and leaps nowhere on its back.
    const rides = creature.rider === player.id
    const who = rides ? `Riding ${def.name}.` : `Playing ${def.name} (${CREATURE_KIND_LABEL[def.kind]}).`
    const lines = [who, ...this.#host.system.movement.describe(creature.fighter.state, here)]
    const message: ServerMessage = {
      t: 'pace', walkMs: ways[body.action]?.walkMs ?? null, hurriedMs: null, lines, action: body.action, prefer: body.prefer, ways,
      jump: rides ? null : this.#host.leaps().reach(creature.fighter, place),
    }
    const sent = JSON.stringify(message)
    if (sent === player.paceSent) return
    player.paceSent = sent
    this.#host.send(player.id, message)
  }

  /** Tells whoever drives a creature how it moves now, if it changed: as its turn in a fight starts or ends. */
  sendPaceOf(id: string): void {
    const creature = this.#host.creature(id)
    const driver = creature?.controller ? this.#host.player(creature.controller) : undefined
    if (creature && driver) this.sendPace(driver, creature)
  }

  /** The way the creature a player drives prefers to move, where it works, or Jump, or with null none: one it has. Returns false when they drive none. */
  preferAs(player: Player, way: ChosenAction | null): boolean {
    const creature = player.controlling ? this.#host.creature(player.controlling) : undefined
    if (!creature) return false
    const { body, place } = creature
    const paces = this.pacesOf(creature)
    const has = way === null || (way === JUMP ? this.#host.system.movement.jumps(creature.fighter.state) !== null : paces[way] !== undefined)
    if (body.prefer === way || !has) return true
    body.prefer = way
    const chosen = wayInto(place.map, body.at, body.elevation, paces, way)
    // No way of its own holds it where it is now: it comes down to the floor, or up to the surface.
    if (!chosen) body.elevation = floorAt(place.map, body.at)
    body.action = chosen ?? wayInto(place.map, body.at, body.elevation, paces, way) ?? 'walk'
    this.#host.send(player.id, { t: 'position', ...body.at, facing: body.facing, ...heightView(body) })
    this.#host.tellPlace(place, { t: 'actor.move', id: creature.id, ...body.at, facing: body.facing, ms: 0, ...heightView(body) }, player)
    this.sendPace(player, creature)
    return true
  }

  /** A step or a turn for the creature a player plays, judged as a character's is. Returns false when they play none. */
  moveAs(player: Player, to: Vec, facing: Facing, elevation?: number): boolean {
    const creature = player.controlling ? this.#host.creature(player.controlling) : undefined
    if (!creature) return false
    this.stepAs(creature, player, to, facing, elevation)
    return true
  }

  /** A step or a turn for a creature, as a player asks: its driver, or its rider (mounts.ts), told how it moves now. */
  stepAs(creature: Creature, player: Player, to: Vec, facing: Facing, elevation?: number): void {
    const { body, place } = creature
    const now = this.#host.now()
    const wanted = elevation ?? body.elevation
    const flat = same(body.at, to)
    const turnOnly = flat && wanted === body.elevation
    // A creature keeps to its level: its height and its way are judged as a character's are (utils/height.ts).
    const { size } = this.#host.spaceOf(creature)
    const sized = terrainFor(place.terrain, place.map, size, this.#host.system.grid.squeezes)
    const across = flat || (cellsApart(place.map.grid, body.at, to) === 1 && sized.canStep(body.at, to))
    const paces = this.pacesOf(creature)
    const rises = Math.abs(wanted - body.elevation) <= heightStep(place.map)
    const reached = !turnOnly && across && rises ? reach(place, body.at, to, wanted, paces, body.prefer, () => undefined) : null
    const timely = reached !== null && now >= creature.stepEndsAt - EARLY_STEP_MS
    const paid = reached ? paidWay(place.map, body.at, body.elevation, body.action, reached.way, paces) : body.action
    // On its turn in an encounter, its turn's movement judges the step, not the clock.
    const turn = timely ? this.#host.turnStep(creature.fighter, paid, to, flat) : null
    if (turn && 'refused' in turn) this.#host.send(player.id, { t: 'notice', text: turn.refused })
    const allowed = timely && !(turn && 'refused' in turn)
    const turned = body.facing !== facing
    body.facing = facing
    let ms = 0
    const from = body.at
    if (allowed) {
      const squareMs = paces[paid]!
      const own = this.#host.places(creature.fighter.state, place)
      const cost = (cell: Vec): number => entryCost(place.map, this.#host.system.grid, cell, this.#host.occupants(place, cell, creature), own)
      ms = turn ? turn.ms : (flat ? 1 : spaceCost(place.map, this.#host.system.grid, { at: to, size }, cost)) * squareMs
      body.at = to
      body.elevation = reached.elevation
      body.action = reached.way
      creature.stepEndsAt = Math.max(now, creature.stepEndsAt) + ms
      this.sendPace(player, creature)
    } else if (!turnOnly) {
      this.#host.send(player.id, { t: 'position', ...body.at, facing, ...heightView(body) })
    }
    const moved = { t: 'actor.move', id: creature.id, ...body.at, facing, ms: Math.round(ms), ...heightView(body) } as const
    // A rider's own screen draws it on its mount's back, so is told how its mount moved; a driver's saw it already.
    if (allowed || turned) this.#host.tellPlace(place, moved, creature.rider === player.id ? null : player)
    if (allowed && !flat) this.#host.stepped(creature.id, place, from)
  }

  /** A leap by the creature a player plays, as a character's (leaps.ts). Returns false when they play none. */
  leapAs(player: Player, to: Vec): boolean {
    const creature = player.controlling ? this.#host.creature(player.controlling) : undefined
    if (!creature) return false
    this.#host.leaps().leap(this.moverOf(creature), to)
    return true
  }

  /** A creature as one that leaps: its driver shown where it lands, everyone else told. */
  moverOf(creature: Creature): Mover {
    const { body, place } = creature
    return {
      fighter: creature.fighter, place, body, self: creature, stepEndsAt: creature.stepEndsAt, driver: creature.controller, paces: this.pacesOf(creature),
      moved: (endsAt, ms, leap) => {
        creature.stepEndsAt = endsAt
        const where = { ...body.at, facing: body.facing, ...heightView(body) }
        const driver = creature.controller ? this.#host.player(creature.controller) : undefined
        if (driver) this.#host.send(driver.id, { t: 'position', ...where, ms: Math.round(ms), leap })
        this.#host.tellPlace(place, { t: 'actor.move', id: creature.id, ...where, ms: Math.round(ms), leap }, driver ?? null)
        if (driver) this.sendPace(driver, creature)
      },
      // A creature keeps to its level: one left where nothing holds it comes down to the floor.
      settle: () => {
        if (wayInto(place.map, body.at, body.elevation, this.pacesOf(creature), body.prefer)) return
        body.elevation = floorAt(place.map, body.at)
        body.action = wayInto(place.map, body.at, body.elevation, this.pacesOf(creature)) ?? 'walk'
      },
    }
  }
}
