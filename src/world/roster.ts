/**
 * The fighters, for the fights (fights.ts): every player's character on a map and every creature, where each stands and the
 * squares it takes up, its side, its name and who drives it, who is asked about its reactions, and whose bars a player may
 * see. A fight asks it who is present on a map, whether one there notices another, and what a fighter's target is now, as
 * the fighter finds it. What a fighter's state means is the game system's; nothing here knows a rule.
 */
import { cellFeet } from '../utils/scale.ts'
import { SETTING } from '../config/settings.ts'
import type { Side } from '../types/encounter.ts'
import type { Vec } from '../types/grid.ts'
import { coverFrom } from '../utils/cover.ts'
import { entryCost } from '../utils/map.ts'
import type { Space } from '../types/footprint.ts'
import { shapeOf, spaceCost, squaresApart, takenOn } from '../utils/footprint.ts'
import { directs } from '../utils/roles.ts'
import type { FightHost } from './fights/fights.ts'
import { allies, type Present } from './encounters.ts'
import type { Body, Place, Player } from './places.ts'
import type { Seer } from './vision.ts'
import type { Aim, Fighter } from './verbs.ts'

type RosterHost = Pick<FightHost, 'system' | 'players' | 'player' | 'creatures' | 'setting' | 'sees'> & {
  /** Whether a fighter is hiding (hiding.ts), by its id. */
  hidden(id: string): boolean
  /** The verbs a fighter has selected (verbs.ts). */
  selectedOf(fighter: Fighter): string[]
}

export class Roster {
  readonly #host: RosterHost

  constructor(host: RosterHost) {
    this.#host = host
  }

  /** A Game Master directing the scene on a map, if one is there: one who came in as a Game Master before one playing a character. */
  directorOn(place: Place): Player | undefined {
    const here = [...this.#host.players()].filter(player => player.place === place && directs(player.role))
    return here.find(player => player.mode === 'gm') ?? here[0]
  }

  /** Who is asked about a fighter's reactions: its driver; for a creature nobody drives, a Game Master directing the scene if the world's settings say so. */
  askerOf(fighter: Fighter): string | null {
    const driver = this.driverOf(fighter)
    if (driver || this.#host.player(fighter.id)) return driver
    const where = this.where(fighter)
    if (!where || this.#host.setting(where.place, SETTING.creatureReactions) !== 'director') return null
    return this.directorOn(where.place)?.id ?? null
  }

  /** Whether one on a map notices another, for a fight: it sees it, lit or by its senses, within the world's How far a fight is noticed. */
  notices(place: Place, viewer: Seer, target: Seer): boolean {
    const feet = Number(this.#host.setting(place, SETTING.noticeFeet))
    const apart = squaresApart({ size: 1, ...viewer }, { size: 1, ...target })
    return apart <= Math.floor(feet / cellFeet(place.map.grid)) && this.#host.sees(place, viewer, target) > 0
  }

  /** A fighter's space standing on a square; and what it costs to enter there, the dearest of its squares or squeezed, crowds aside. */
  spaceOf = (fighter: Fighter, at: Vec): Space => ({ at, size: this.#host.system.movement.space(fighter.state) })
  /** The squares a fighter takes up where it stands: its space, or squeezed into an opening, only those it is squeezed into. */
  takes = (fighter: Fighter, { place, body }: { place: Place; body: Body }): Space =>
    takenOn(place.map, this.spaceOf(fighter, body.at), this.#host.system.grid.squeezes)
  entryAt = (place: Place, at: Vec, fighter: Fighter): number =>
    spaceCost(place.map, this.#host.system.grid, this.spaceOf(fighter, at), cell => entryCost(place.map, this.#host.system.grid, cell, 0))

  /** Every fighter: each player's character on a map, and every creature. */
  fighters(): Fighter[] {
    return [...[...this.#host.players()].filter(player => player.body), ...this.#host.creatures.fighters()]
  }

  /** Every fighter on a map, as an encounter needs it, and who may be put in one by hand (muster.ts). */
  present(place: Place): Present[] {
    const { actions } = this.#host.system
    return this.fighters().flatMap(fighter => {
      const where = this.where(fighter)
      if (!where || where.place !== place) return []
      const [name, taken] = [this.nameOf(fighter), this.takes(fighter, where)]
      const [up, able] = [actions.status(fighter.state) === 'up', actions.able(fighter.state)]
      return [{ fighter, ...shapeOf(taken), name, side: this.sideOf(fighter), up, able, hidden: this.#host.hidden(fighter.id) }]
    })
  }

  nameOf(fighter: Fighter): string {
    return this.#host.player(fighter.id)?.character?.name ?? this.#host.creatures.fighting(fighter.id)?.name ?? 'someone'
  }

  /** A player's character, and a creature that follows one or is friendly, are the party's; a hostile creature is hostile; the rest neither. */
  sideOf(fighter: Fighter): Side {
    if (this.#host.player(fighter.id)) return 'party'
    const creature = this.#host.creatures.fighting(fighter.id)
    if (!creature) return 'neutral'
    if (creature.leader || creature.disposition === 'friendly') return 'party'
    return creature.disposition === 'hostile' ? 'hostile' : 'neutral'
  }

  /**
   * Who is told what a fighter may do: a character's player, unless they drive a creature, or while they
   * are away whoever directing the scene plays it for them; a creature's driver.
   */
  driverOf(fighter: Fighter): string | null {
    const player = this.#host.player(fighter.id)
    if (player?.away) return player.driver
    if (player) return player.body && !player.controlling ? player.id : null
    return this.#host.creatures.fighting(fighter.id)?.driver ?? null
  }

  /** Who commands a creature nobody drives, by their player id; null for nobody. */
  commanderOf(fighter: Fighter): string | null {
    const creature = this.#host.creatures.fighting(fighter.id)
    return creature && !creature.driver ? creature.commander : null
  }

  /** Where a fighter is: its place, and its body there. */
  where(fighter: Fighter): { place: Place; body: Body } | null {
    const player = this.#host.player(fighter.id)
    if (player) return player.body ? { place: player.place, body: player.body } : null
    return this.#host.creatures.fighting(fighter.id)
  }

  /** Whether a player may see a fighter's bars: their own character's, a creature following them or driven by them, and any on their map if they direct it. */
  sees(player: Player, fighter: Fighter): boolean {
    if (fighter.id === player.id) return true
    const where = this.where(fighter)
    if (!where || where.place !== player.place) return false
    if (directs(player.role)) return true
    const creature = this.#host.creatures.fighting(fighter.id)
    return creature !== null && (creature.leader === player.id || creature.driver === player.id)
  }

  /** What a fighter's target is now, on its map: a character, or a creature, each with its state; null for none there. */
  aimOf(fighter: Fighter, id = fighter.target): Aim | null {
    const where = this.where(fighter)
    if (!id || !where) return null
    const aimed = this.fighters().find(each => each.id === id)
    const side: Side = aimed ? this.sideOf(aimed) : 'neutral'
    const seen = { id, selected: aimed ? this.#host.selectedOf(aimed) : [], hidden: this.#host.hidden(id), side }
    const other = this.#host.player(id)
    const found = other?.body && other.place === where.place
      ? { ...seen, name: other.character?.name ?? 'someone', at: { ...other.body.at }, state: other.state }
      : this.#host.creatures.onPlace(id, where.place)
    if (!found) return null
    // Whether an ally of the fighter's, up, stands beside its target.
    const mine = this.sideOf(fighter)
    const there = aimed && this.where(aimed)
    const its = aimed && there ? this.takes(aimed, there) : { at: found.at, size: 1 }
    const allyBeside = this.present(where.place).some(each =>
      each.fighter !== fighter && each.fighter.id !== id && each.able && allies(mine, each.side) && squaresApart(each, its) <= 1)
    // Unseen Attackers and Targets: whether the fighter sees its target, and its target the fighter, by light and their senses.
    const [me, it] = [{ id: fighter.id, ...this.takes(fighter, where) }, { id, ...shapeOf(its) }]
    const sight = { unseen: this.#host.sees(where.place, me, it) === 0, blind: this.#host.sees(where.place, it, me) === 0 }
    const cover = coverFrom(where.place.map, this.takes(fighter, where), its, this.bodies(where.place, [fighter.id, id]))
    return { ...seen, ...found, ...shapeOf(its), allyBeside, ...sight, cover }
  }

  /**
   * The squares the characters and creatures on a map take up, but those named: what may stand between one and another
   * (utils/cover.ts).
   */
  bodies(place: Place, except: readonly string[]): Space[] {
    return this.present(place).flatMap(each => (except.includes(each.fighter.id) ? [] : [shapeOf(each)]))
  }
}
