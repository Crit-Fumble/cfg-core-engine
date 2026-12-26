/**
 * Steps, for the world: a character's step judged against its scene, the clock and, on its turn in a
 * fight, its turn's movement, and everyone on its map told; a pace changed in the middle of a step;
 * and a character or a creature put on a square at once, by one who directs the scene or a shove.
 * What a step may cross and what it costs are the game system's grid and movement rules; nothing
 * here knows a rule.
 */
import type { Facing, Vec } from '../types/grid.ts'
import type { MovementAction } from '../types/movement.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { cellsApart } from '../utils/cells.ts'
import { key, same } from '../utils/grid.ts'
import { floorAt, heightStep, paidWay } from '../utils/height.ts'
import { entryCost, isCrowded, isOpen, wayOn } from '../utils/map.ts'
import { directs } from '../utils/roles.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Creatures } from './creatures/creatures.ts'
import { EARLY_STEP_MS } from './driving.ts'
import type { Fights } from './fights/fights.ts'
import type { Heights } from './heights.ts'
import { arrivalText } from './journeys.ts'
import { heightView, type Place, type Player } from './places.ts'
import type { Leaps } from './leaps.ts'
import type { Mounts } from './mounts.ts'
import type { Riding } from './riding.ts'
import type { Travel } from './travel.ts'
import { TURN_STEP_MS } from './turns/movement.ts'

type StepHost = {
  system: GameSystem
  now(): number
  send(playerId: string, message: ServerMessage): void
  creatures: Creatures
  fights: Fights
  heights: Heights
  travel: Travel
  /** A player, connected or away, by id. */
  player(id: string): Player | undefined
  /** How many of a cell's places the characters and creatures standing in it take, leaving one out. */
  others(place: Place, at: Vec, except: unknown): number
  /** How many of a square's places one takes while exploring. */
  placesOf(state: unknown, place: Place): number
  sendPace(player: Player): void
  /** The milliseconds of game time a step takes the player's character on a map travelers cross (journeys.ts); null on any other. */
  journeyMs(player: Player, into?: Vec): number | null
  /** A step's journey took so long, for the player's character and those riding with it (5e's Extended Travel). */
  journeyed(player: Player, ms: number): void
  /** A step's journey on a map travelers cross that took no way passed on the road, where encounters come (roads.ts). */
  onRoad(player: Player, ms: number): void
  /** The party's tokens on maps travelers cross (riding.ts). */
  riding: Riding
  leaps: Leaps
  mounts: Mounts
  /** Sends a message to everyone on a player's map but the player, and one more if named. */
  tellOthers(player: Player, message: ServerMessage, also?: string | null): void
}

export class Steps {
  readonly #host: StepHost

  constructor(host: StepHost) {
    this.#host = host
  }

  /**
   * One who directs the scene puts a character or a creature on their map on an open square, at
   * once and through walls. Put on a square nothing can stand on, it stays, and they are told where.
   */
  put(player: Player, id: string, to: Vec): void {
    const { place } = player
    if (!directs(player.role)) return
    const other = this.#host.player(id)
    const body = other?.place === place ? other.body : null
    const stands = body ? { ...body.at, facing: body.facing } : this.#host.creatures.at(id)
    if (!stands) return
    if (this.shift(place, id, to, false)) return this.#host.fights.foresight.again()
    this.#host.send(player.id, { t: 'notice', text: 'Nothing can stand there.' })
    this.#host.send(player.id, { t: 'actor.move', id, ...stands, ms: 0 })
  }

  /**
   * Puts a character or a creature on a map on an open square at once, as a Game Master's hand or a
   * shove does, and tells everyone there; `roomy` asks too that it is not crowded. One a Game Master
   * puts in a chasm stands on its floor; one shoved into it (`falls`) falls there (owner, 2026-11-30).
   * Returns whether it could.
   */
  shift(place: Place, id: string, to: Vec, roomy: boolean, falls = false): boolean {
    const other = this.#host.player(id)
    const body = other?.place === place ? other.body : null
    if ((!body && !this.#host.creatures.onPlace(id, place)) || !isOpen(place.map, to)) return false
    // A shove pushes nobody up out of a chasm.
    if (falls && body && floorAt(place.map, to) > body.elevation) return false
    const own = this.#host.placesOf(other?.state ?? this.#host.creatures.onPlace(id, place)?.state, place)
    // A creature wider than a square, pushed a square, does not crowd itself out of where it goes, nor a rider pushed off its mount.
    const self = (other?.mount ? this.#host.creatures.get(other.mount) : other ?? this.#host.creatures.get(id)) ?? null
    if (roomy && isCrowded(place.map, this.#host.system.grid, to, this.#host.others(place, to, self), own)) return false
    if (!body || !other) return this.#host.creatures.put(id, place, to, falls)
    body.at = { ...to }
    const drops = falls && floorAt(place.map, to) < body.elevation
    if (!drops) this.#host.heights.land(other)
    other.step.endsAt = this.#host.now()
    this.#host.send(other.id, { t: 'position', ...to, facing: body.facing, ...heightView(body) })
    this.#host.tellOthers(other, { t: 'actor.move', id, ...to, facing: body.facing, ms: 0, ...heightView(body) })
    // Over a chasm, nothing holds it up: it falls to the floor, as a fall costs.
    if (drops) this.#host.heights.fall(other)
    return true
  }

  /** The milliseconds a square of movement takes a character moving a way, at a walk or hurried by what it has selected; null for one it cannot do. */
  #perSquareMs(player: Player, hurried: boolean, way: MovementAction): number | null {
    const pace = this.#host.system.movement.pace(player.state, this.#host.fights.verbs.selectedOf(player), way)
    const seconds = hurried ? pace.hurried : pace.walk
    return seconds === null ? null : seconds * 1000
  }

  /**
   * A character steps a square, up or down a square's side, both, or turns on the spot, as its player
   * or the one playing it for them asks; a creature one drives, as creatures.ts judges it.
   */
  move(player: Player, to: Vec, facing: Facing, elevation?: number): void {
    if (this.#host.creatures.driving.moveAs(player, to, facing, elevation)) return
    // A rider's step is its mount's (mounts.ts).
    if (this.#host.mounts.step(player, to, facing, elevation)) return
    const { body, place } = player
    if (!body) return
    const riderRefused = same(body.at, to) ? null : this.#host.riding.refusal(player)
    if (riderRefused) return this.#host.send(player.id, { t: 'notice', text: riderRefused })
    const from = body.at
    const { grid } = this.#host.system
    const now = this.#host.now()
    const wanted = elevation ?? body.elevation
    const rises = wanted - body.elevation
    const flat = same(body.at, to)
    const turnOnly = flat && rises === 0
    // A step is a square across, a square's side up or down, or both, as 5e counts it.
    const across = flat || (cellsApart(place.map.grid, body.at, to) === 1 && place.walkable.canStep(body.at, to))
    const reached = !turnOnly && across && Math.abs(rises) <= heightStep(place.map) ? this.#host.heights.reach(player, to, wanted) : null
    const timely = reached !== null && now >= player.step.endsAt - EARLY_STEP_MS
    const paid = reached ? paidWay(place.map, body.at, body.elevation, body.action, reached.way, this.#host.heights.pacesOf(player)) : body.action
    // On its turn in an encounter, its turn's movement judges the step, not the clock (turns.ts).
    const turn = timely ? this.#host.fights.combat.turnStep(player, paid, to, flat) : null
    if (turn && 'refused' in turn) this.#host.send(player.id, { t: 'notice', text: turn.refused })
    // On a map travelers cross, a step takes its journey's time, and the character is on the road until it arrives (journeys.ts).
    const journey = turn || flat ? null : this.#host.journeyMs(player, to)
    if (reached && !timely && journey !== null) {
      this.#host.send(player.id, { t: 'notice', text: `On the road: you arrive in ${arrivalText(player.step.endsAt - now)}.` })
    }
    const allowed = timely && !(turn && 'refused' in turn)
    const exit = allowed && wanted === 0 ? place.exits.get(key(to)) : undefined
    // A step into a crowd is not dashed where the system's rules forbid it.
    const occupants = allowed && !flat ? this.#host.others(place, to, player) : 0
    const own = this.#host.placesOf(player.state, place)
    const dashable = !turn && (grid.dashesThroughCrowds || !isCrowded(place.map, grid, to, occupants, own))
    const dashed = dashable && this.#perSquareMs(player, true, paid) !== null
    const perSquare = !allowed ? null : turn ? turn.ms : this.#perSquareMs(player, dashed, paid)
    const turned = body.facing !== facing
    body.facing = facing
    let ms = 0
    if (perSquare !== null && reached) {
      const cost = flat || turn ? 1 : entryCost(place.map, grid, to, occupants, own)
      const takes = journey ?? cost * perSquare
      ms = journey === null ? takes : Math.min(takes, TURN_STEP_MS)
      body.at = to
      body.elevation = reached.elevation
      body.action = reached.way
      player.step = { endsAt: Math.max(now, player.step.endsAt) + takes, cost, dashable, dashed }
      if (reached.level !== place) return this.#host.travel.moveTo(player, reached.level, to, reached.elevation)
      this.#host.sendPace(player)
    } else if (!turnOnly) {
      this.#host.send(player.id, { t: 'position', ...body.at, facing, ...heightView(body) })
    }
    if (perSquare !== null || turned) {
      this.#host.tellOthers(player, { t: 'actor.move', id: player.id, ...body.at, facing, ms: Math.round(ms), ...heightView(body) }, player.driver)
    }
    if (perSquare === null) return
    if (!flat) this.#host.fights.stepped(player.id, place, from)
    if (!flat) this.#host.riding.stepped(player)
    if (journey !== null && reached) this.#host.journeyed(player, journey)
    // A step off the level goes on where its exit leads; one onto stairs, where they lead.
    if (exit) return this.#host.travel.transfer(player, exit, null)
    const stairs = body.elevation === 0 && place.map.ways.find(way => way.kind === 'stairs' && wayOn(way, place.map.level) && same(way.at, to))
    if (stairs) return this.#host.travel.takeWay(player, stairs, null)
    if (journey !== null && reached) this.#host.onRoad(player, journey)
  }

  /** A leap by a player's character, across to a square or straight up (leaps.ts): its player is shown where it lands, everyone else told. */
  leap(player: Player, to: Vec): void {
    const { body, place } = player
    const fighter = this.#host.fights.fighterOf(player)
    if (!body || !fighter) return
    this.#host.leaps.leap({
      fighter, place, body, self: player, stepEndsAt: player.step.endsAt, driver: player.id, paces: this.#host.heights.pacesOf(player),
      moved: (endsAt, ms, leap) => {
        player.step = { endsAt, cost: 1, dashable: false, dashed: false }
        const where = { ...body.at, facing: body.facing, ...heightView(body) }
        this.#host.send(player.id, { t: 'position', ...where, ms: Math.round(ms), leap })
        this.#host.tellOthers(player, { t: 'actor.move', id: player.id, ...where, ms: Math.round(ms), leap }, player.driver)
        this.#host.riding.stepped(player)
        this.#host.sendPace(player)
      },
      settle: () => this.#host.heights.settle(player),
    }, to)
  }

  /**
   * Selects a verb for one of the system's costs, or none. A step being taken that could be hurried
   * changes pace at once if its pace changes: what is left of it takes the time it would at the new
   * pace, and everyone on the map sees it.
   */
  select(player: Player, cost: string, verb: string | null): void {
    const driven = this.#host.creatures.drivenBy(player)
    if (driven) return void this.#host.fights.select(driven, cost, verb)
    const { body, step } = player
    if (!body) return
    const way = body?.action ?? 'walk'
    const before = body ? this.#perSquareMs(player, step.dashed, way) : null
    if (!this.#host.fights.select(player, cost, verb)) return
    this.#host.sendPace(player)
    const now = this.#host.now()
    if (!body || now >= step.endsAt || !step.dashable || before === null) return
    const hurried = this.#perSquareMs(player, true, way) !== null
    const after = this.#perSquareMs(player, hurried, way)
    if (after === null || after === before) return
    const left = ((step.endsAt - now) * after) / before
    player.step = { ...step, endsAt: now + left, dashed: hurried }
    this.#host.tellOthers(player, { t: 'actor.move', id: player.id, ...body.at, facing: body.facing, ms: Math.round(left) })
  }
}
