/**
 * Encounters on the way (owner, 2026-12-12): a map travelers cross names the Rollable Tables its hexes roll on, a country's own
 * or else the map's, and they roll by themselves as each full hour of a token's journey passes; one who directs the scene may
 * start one at any time. A result naming a Scene is the encounter: everyone riding the token goes into that scene, each as its
 * own token where the scene's arrival is, and each goes back on the road, to the hex it left, once no fight holds it there,
 * where the first back is the party's token again and the rest board it (riding.ts). A copy of an instanced scene nobody is in
 * any more goes from play as they leave it. The game rolls the tables (`roller`); with none, nothing comes upon a traveler.
 */
import type { GameMap } from '../types/map/map.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import type { Logged } from '../types/system/actions.ts'
import { baseScene, copyOfScene, travelAt } from '../utils/map.ts'
import type { Landing } from '../utils/ways.ts'
import type { Player } from './places.ts'

/** How long a token travels between rolls on its tables, in game milliseconds. */
const HOUR_MS = 3_600_000

/** Rolls tables for a token's encounter on the way, its traveler given: the id of the Scene a result names, or null for none. */
export type RoadRoller = (player: Player, tables: readonly string[]) => string | null

type RoadsHost = {
  now(): number
  players(): Iterable<Player>
  player(id: string): Player | undefined
  scene(world: string, scene: string): GameMap | undefined
  /** Whether a player's character is on a map travelers cross (journeys.ts). */
  traveling(player: Player): boolean
  /** Those riding a player's token with it (riding.ts). */
  aboard(player: Player): Player[]
  /** Moves a character to another place, alone (travel.ts). */
  transfer(player: Player, landing: Landing): void
  /** Whether a character is in a fight on its map now. */
  fighting(player: Player): boolean
  /** Shows a player how their character travels again (groups.ts). */
  show(player: Player): void
  /** Puts a scene, or a copy of one, back as built: a copy nobody is in goes from play (resets.ts). */
  reset(world: string, scene: string): void
  send(playerId: string, message: ServerMessage): void
  log(player: Player, line: Logged): void
}

export class Roads {
  readonly #host: RoadsHost
  /** How far each token is into the hour before its tables next roll, by its Group actor's id, or a character's own walking alone. */
  readonly #hours = new Map<string, number>()
  /** What rolls the tables; with none, nothing comes upon a traveler. */
  roller: RoadRoller | null = null

  constructor(host: RoadsHost) {
    this.#host = host
  }

  /** The tables the hex a character stands on rolls on: those for its country, or else the map's. */
  tablesAt(player: Player): readonly string[] {
    const { map } = player.place
    if (!map.encounters || !player.body) return []
    const country = travelAt(map, player.body.at).terrain
    const own = country ? map.encounters.countries?.[country] : undefined
    return own?.length ? own : (map.encounters.tables ?? [])
  }

  /** A token's step on a map travelers cross took its journey's time: its tables roll for each full hour passed, until one draws an encounter. */
  journeyed(player: Player, ms: number): void {
    const tables = this.tablesAt(player)
    if (!tables.length || !this.roller) return
    const key = player.riding?.id ?? player.id
    let into = (this.#hours.get(key) ?? 0) + ms
    for (; into >= HOUR_MS; into -= HOUR_MS) {
      const scene = this.roller(player, tables)
      if (scene && this.#into(player, scene)) {
        into = 0
        break
      }
    }
    this.#hours.set(key, into)
  }

  /** One who directs the scene starts an encounter on the way for the token a character rides or walks, by the character's id. */
  start(by: Player, id: string): void {
    const notice = (text: string): void => this.#host.send(by.id, { t: 'notice', text })
    const player = this.#host.player(id)
    if (!player?.body || !this.#host.traveling(player)) return notice('Only a token on a map travelers cross comes upon an encounter on the way.')
    const tables = this.tablesAt(player)
    if (!tables.length || !this.roller) return notice('No tables roll for encounters on this hex: name them in the scene\'s Encounters.')
    const scene = this.roller(player, tables)
    if (!scene || !this.#into(player, scene)) notice('The tables drew no encounter scene.')
  }

  /** Back on the road from an encounter on the way: to the hex left, once no fight holds the character where it is. */
  back(player: Player): void {
    const { road, body } = player
    if (!road || !body) return
    if (this.#host.fighting(player)) return this.#host.send(player.id, { t: 'notice', text: 'Not while the fight goes on.' })
    const left = player.place.map
    this.#host.log(player, { text: 'goes back on the road.' })
    player.road = null
    this.#host.transfer(player, road)
    this.#host.show(player)
    const empty = ![...this.#host.players()].some(each => each.place.map.world === left.world && each.place.map.id === left.id)
    if (copyOfScene(left.id) !== null && empty) this.#host.reset(left.world, left.id)
  }

  /** Takes everyone riding a token into the scene of its encounter, at its arrival; false where there is no such scene. */
  #into(player: Player, sceneId: string): boolean {
    const { map } = player.place
    const scene = this.#host.scene(map.world, sceneId)
    if (!scene || copyOfScene(sceneId) !== null) return false
    const party = [player, ...this.#host.aboard(player)].filter(each => each.body)
    const now = this.#host.now()
    this.#host.log(player, { text: 'comes upon an encounter on the way.' })
    for (const each of party) {
      each.road = { world: map.world, scene: baseScene(map.id), level: map.level, at: { ...each.body!.at } }
      // The step it was on ends here: the encounter comes as the hour passes.
      each.step = { ...each.step, endsAt: Math.min(each.step.endsAt, now) }
      this.#host.transfer(each, { world: map.world, scene: sceneId, level: scene.arrival.level, at: null })
      this.#host.show(each)
    }
    return true
  }
}
