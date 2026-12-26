/**
 * What moves a creature no player plays (creatures.ts): its events, set off by a player's character coming near, words
 * heard, the end of a round or its turn starting, and the deeds they command; and the goal they give it (approach, flee,
 * follow, go home), walked a step at a time as its pace and the crowd allow (behavior.ts), or leapt. A creature in an
 * encounter walks only on its turns (turns.ts), toward where its events send it. Nothing here knows a rule of any game system.
 */
import type { Space } from '../types/footprint.ts'
import { cellsOf, centerOf, shapeOf, spaceCost, squaresApart, terrainFor } from '../utils/footprint.ts'
import { HEARING_SQUARES, KEEP_AWAY_SQUARES } from '../config/creatures.ts'
import type { Disposition } from '../types/disposition.ts'
import type { Vec } from '../types/grid.ts'
import { facingNear } from '../utils/facing.ts'
import { facingOfCellStep } from '../utils/cells.ts'
import { same } from '../utils/grid.ts'
import { avoidingChasms, entryCost, isCrowded } from '../utils/map.ts'
import type { Logged } from '../types/system/actions.ts'
import { arrived, nextMove, type Heading } from './behavior.ts'
import type { CreatureHost } from './creatures/creatures.ts'
import type { Driving } from './driving.ts'
import type { Deed, Holder } from './events/events.ts'
import type { Place, Player } from './places.ts'
import type { Creature } from './live-creature.ts'

type MindHost = CreatureHost & {
  all(): Iterable<Creature>
  creature(id: string): Creature | undefined
  holderOf(creature: Creature): Holder
  spaceOf(creature: Creature): Space
  takes(creature: Creature): Space
  log(creature: Creature, line: Logged): void
  says(creature: Creature, text: string): void
  turn(id: string, disposition: Disposition): void
  driving: Driving
}

export class Minds {
  readonly #host: MindHost

  constructor(host: MindHost) {
    this.#host = host
  }

  /** A creature's turn in an encounter starts: unless a player plays it, it runs its events set off each round. */
  turnStarts(id: string): void {
    const creature = this.#host.creature(id)
    if (creature && !creature.controller) this.#host.events().fire(this.#host.holderOf(creature), 'round', this.nearestPlayer(creature))
  }

  /** Where a creature's events send it (approach, flee, go home), which its turns in an encounter follow; there already, it is done going: null. */
  headingOf(id: string): Heading | null {
    const creature = this.#host.creature(id)
    const heading = creature && creature.goal?.kind !== 'follow' ? this.#headingOf(creature) : null
    if (creature && heading && arrived(creature.body.at, heading, this.#host.spaceOf(creature).size)) creature.goal = null
    return creature?.goal ? heading : null
  }

  /** A round ended: each creature no player plays, and in no encounter, runs its events set off each round. */
  endRound(): void {
    for (const creature of this.#host.all()) {
      if (creature.controller || this.#host.onTurns(creature.fighter)) continue
      this.#host.events().fire(this.#host.holderOf(creature), 'round', this.nearestPlayer(creature))
    }
  }

  /**
   * Each creature no player plays runs a page that has come into force and notices who has come near; one in no encounter
   * takes its next step if one is due.
   */
  tick(now: number): void {
    for (const creature of this.#host.all()) {
      if (creature.controller) continue
      this.#host.events().autorun(this.#host.holderOf(creature))
      this.#notice(creature)
      if (creature.goal && now >= creature.stepEndsAt && !this.#host.onTurns(creature.fighter)) this.#pursue(creature, now)
    }
  }

  /** Creatures within earshot of a player's character hear what they say, and run their events listening for words it holds, whatever their case. */
  hear(player: Player, text: string): void {
    if (!player.body) return
    const words = text.toLowerCase()
    for (const creature of this.#host.all()) {
      if (creature.controller || creature.place !== player.place || this.#apart(creature, player.body.at) > HEARING_SQUARES) continue
      this.#host.events().fire(this.#host.holderOf(creature), 'hears', player, trigger => trigger.on === 'hears' && words.includes(trigger.words.toLowerCase()))
    }
  }

  /** Does a deed its events command, toward the player whose character set them off, if one did; a fight is the world's to start. */
  deed(holder: Holder, deed: Deed, by: Player | null): void {
    const creature = this.#host.creature(holder.id)
    if (!creature) return
    if (deed.do === 'say') return this.#host.says(creature, deed.text)
    if (deed.do === 'emote') return this.#host.log(creature, { text: deed.text })
    // A step that asks wakes its commander; with none, it does nothing.
    if (deed.do === 'ask') {
      if (creature.commander) this.#host.send(creature.commander, { t: 'cue', actor: creature.id, why: deed.text, by: by?.id ?? null })
      return
    }
    if (deed.do === 'disposition') return this.#host.turn(creature.id, deed.to)
    if (deed.do === 'face') {
      if (!by?.body || by.place !== creature.place || same(by.body.at, creature.body.at)) return
      const [{ at }, middle, theirs] = [creature.body, centerOf(this.#host.takes(creature)), centerOf({ at: by.body.at, size: 1 })]
      creature.body.facing = facingNear(Math.atan2(theirs.x - middle.x, middle.y - theirs.y))
      return this.#host.tellPlace(creature.place, { t: 'actor.move', id: creature.id, ...at, facing: creature.body.facing, ms: 0 })
    }
    // A follower's events still speak, but where it walks is its leader's.
    if (creature.leader || deed.do === 'fight') return
    if (deed.do === 'go-home') creature.goal = { kind: 'go-home' }
    else if (by) creature.goal = { kind: deed.do, target: by.id }
  }

  /** Where a player's character or a creature stands, by its id: its map, its square and how many squares across its space is; null for neither. */
  #whereIs(id: string): { place: Place; at: Vec; size: number } | null {
    const player = this.#host.player(id)
    if (player) return player.body ? { place: player.place, at: player.body.at, size: 1 } : null
    const creature = this.#host.creature(id)
    return creature ? { place: creature.place, ...this.#host.takes(creature) } : null
  }

  /** How far a creature's space is from a character's square, as the grid counts squares between them (SRD 5.2.1, Playing on a Grid: Ranges). */
  #apart = (creature: Creature, at: Vec): number => squaresApart(this.#host.takes(creature), { at, size: 1 })

  /** The player whose character stands nearest a creature on its map, if any is there. */
  nearestPlayer(creature: Creature): Player | null {
    let nearest: Player | null = null
    for (const player of this.#host.players()) {
      if (player.place !== creature.place || !player.body) continue
      if (!nearest?.body || this.#apart(creature, player.body.at) < this.#apart(creature, nearest.body.at)) nearest = player
    }
    return nearest
  }

  /** Sets off each event whose page in force is set off by coming near, for every player whose character has come within its reach since it last looked. */
  #notice(creature: Creature): void {
    const events = this.#host.events()
    const holder = this.#host.holderOf(creature)
    for (const event of creature.def.events) {
      const page = events.pageOf(holder, event)
      if (page?.trigger.on !== 'near') {
        creature.noticed.delete(event.id)
        continue
      }
      const within = page.trigger.within
      const near = new Set<string>()
      for (const player of this.#host.players()) {
        if (player.place === creature.place && player.body && this.#apart(creature, player.body.at) <= within) near.add(player.id)
      }
      const before = creature.noticed.get(event.id) ?? new Set()
      creature.noticed.set(event.id, near)
      for (const id of near) if (!before.has(id)) events.run(holder, event, page, this.#host.player(id) ?? null)
    }
  }

  /** Where a creature's goal takes it now: null for none, or none it can go toward. */
  #headingOf({ goal, place, def }: Creature): Heading | null {
    if (!goal) return null
    if (goal.kind === 'go-home' || goal.kind === 'go-to') return { toward: goal.kind === 'go-to' ? goal.at : { x: def.x, y: def.y }, within: 0 }
    const target = this.#whereIs(goal.target)
    if (target?.place !== place) return null
    const around = shapeOf(target)
    return goal.kind === 'flee' ? { awayFrom: around.at, farEnough: KEEP_AWAY_SQUARES, around } : { toward: around.at, within: goal.within ?? 1, around }
  }

  /** Takes a creature's next step toward what it is doing, or stops it once it is done or has nobody to do it to. */
  #pursue(creature: Creature, now: number): void {
    const { goal, body, place, def } = creature
    const heading = this.#headingOf(creature)
    // A follower whose leader is elsewhere waits for them.
    if (!heading) return void (goal?.kind === 'follow' || (creature.goal = null))
    const { grid } = this.#host.system
    const [own, { size }] = [this.#host.places(creature.fighter.state, place), this.#host.spaceOf(creature)]
    const crowded = (cell: Vec): boolean => isCrowded(place.map, grid, cell, this.#host.occupants(place, cell, creature), own)
    const leaping = this.#host.leaps().plan(creature.fighter, place)
    const terrain = avoidingChasms(terrainFor(place.terrain, place.map, size, grid.squeezes), place.map)
    const move = nextMove(terrain, body.at, heading, at => !cellsOf({ at, size }).some(crowded), size, leaping)
    if (move && 'leap' in move) return void this.#host.leaps().leap(this.#host.driving.moverOf(creature), move.leap)
    const to = move?.step
    const squareMs = this.#host.driving.squareMs(creature)
    if (to && squareMs !== null) {
      const cost = (cell: Vec): number => entryCost(place.map, grid, cell, this.#host.occupants(place, cell, creature), own)
      const ms = spaceCost(place.map, grid, { at: to, size }, cost) * squareMs
      const from = body.at
      body.facing = facingOfCellStep(creature.place.map.grid, body.at, to) ?? body.facing
      body.at = to
      creature.stepEndsAt = Math.max(now, creature.stepEndsAt) + ms
      this.#host.tellPlace(place, { t: 'actor.move', id: creature.id, ...body.at, facing: body.facing, ms: Math.round(ms) })
      this.#host.stepped(creature.id, place, from)
    }
    if (!arrived(body.at, heading, size) || goal?.kind === 'follow') return
    creature.goal = null
    // Home again, it faces the way it was set to.
    if (goal?.kind === 'go-home' && body.facing !== def.facing) {
      body.facing = def.facing
      this.#host.tellPlace(place, { t: 'actor.move', id: creature.id, ...body.at, facing: body.facing, ms: 0 })
    }
  }}
