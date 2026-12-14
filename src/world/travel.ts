/**
 * A character going from one place to another, for the world: by a way (stairs it walks onto, a
 * door, a teleporter or an elevator it uses), off a level's edge by an exit, or up or down a level
 * as a flyer or a fall goes. It comes out where the way leads, or in the nearest square with room
 * to it. Everyone on the place it leaves sees it go, and everyone on the one it comes to sees it
 * arrive; by a way, it goes in both places' logs. On a map travelers cross, a party's token taken by a way takes everyone
 * riding it, each its own token where it comes out (owner, 2026-12-12: a hex linked to a scene).
 */
import type { Vec } from '../types/grid.ts'
import type { GameMap, Way } from '../types/map/map.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import type { GridRules } from '../types/system/info.ts'
import { cellsApart } from '../utils/cells.ts'
import { wayOn } from '../utils/map.ts'
import { landingOf, wayName, type Landing } from '../utils/ways.ts'
import type { Logged } from '../types/system/actions.ts'
import type { Creatures } from './creatures/creatures.ts'
import { landOn, playerView, type Place, type Player } from './places.ts'

type TravelHost = {
  grid: GridRules
  creatures: Creatures
  placeAt(world: string, scene: string, level: number): Place | undefined
  /** The place a player comes to on a level of a scene: their copy's of an instanced one (Scenes.placeFor). */
  placeFor(player: Player, world: string, scene: string, level: number): Place | undefined
  scene(world: string, scene: string): GameMap | undefined
  /** How many of a square's places those standing in it take, leaving one out. */
  others(place: Place, at: Vec, except: unknown): number
  /** How many of a square's places a character takes. */
  placesOf(state: unknown, place: Place): number
  /** Brings a character down to what holds it up where it lands (heights.ts). */
  land(player: Player): void
  /** Those riding a token a player leads with it, who go where it takes them (riding.ts); none for one who does not lead one. */
  riders(player: Player): Player[]
  /** A character came into another world: its Actor is carried there (WorldOptions.carried). */
  carried(player: Player, world: string): void
  send(playerId: string, message: ServerMessage): void
  log(player: Player, line: Logged): void
  tellOthers(player: Player, message: ServerMessage): void
  sendZone(playerId: string): void
}

/**
 * What the game log says a character did, taking a way: stairs and an elevator are taken, and a
 * teleporter stepped into, or used when it has a name.
 */
function tookWay(way: Way): string {
  const name = wayName(way).toLowerCase()
  if (way.kind === 'stairs' || way.kind === 'elevator') return `takes the ${name}`
  if (way.name) return `uses the ${name}`
  return 'steps into the teleporter'
}

export class Travel {
  readonly #host: TravelHost

  constructor(host: TravelHost) {
    this.#host = host
  }

  /** Moves a character up or down to another level of its scene, onto a square at a height, as a flyer or a fall does. */
  moveTo(player: Player, place: Place, at: Vec, elevation: number): void {
    const body = player.body!
    this.#host.tellOthers(player, { t: 'actor.remove', id: player.id })
    player.place = place
    body.at = { ...at }
    body.elevation = elevation
    this.#host.tellOthers(player, { t: 'actor.add', actor: playerView(player, body, this.#host.placesOf(player.state, player.place)) })
    this.#host.sendZone(player.id)
  }

  /** Takes a character by a way: where it leads, or with an elevator to the level asked for. Tells the player when it leads nowhere. */
  takeWay(player: Player, way: Way, level: number | null): void {
    const { map } = player.place
    let landing: Landing | string
    if (way.kind === 'elevator') landing = { world: map.world, scene: map.id, level: level ?? map.level, at: { ...way.at } }
    else landing = landingOf(way.to, { world: map.world, scene: map.id }, (world, scene) => this.#host.scene(world, scene))
    if (typeof landing === 'string') return this.#host.send(player.id, { t: 'notice', text: `The ${wayName(way).toLowerCase()} leads nowhere now.` })
    this.transfer(player, landing, way)
  }

  /**
   * Moves a character to another place: onto the square it lands on, or the nearest one with room when that has none.
   * Into another world only where its player may be (Player.reach: owner, 2026-11-29, a party goes only where its Game
   * Master's grant takes it, a solo player where their own reaches). Those riding a token it leads go with it, each as its own
   * token beside where it lands, unless `carry` says not.
   */
  transfer(player: Player, landing: Landing, by: Way | null, carry = true): void {
    const { body } = player
    const riders = carry ? this.#host.riders(player) : []
    const place = this.#host.placeFor(player, landing.world, landing.scene, landing.level)
    if (!body || !place) return this.#host.send(player.id, { t: 'notice', text: 'That way leads nowhere now.' })
    if (!player.reach.has(landing.world)) return this.#host.send(player.id, { t: 'notice', text: 'That way leads into a world you may not enter.' })
    const wanted = landing.at ?? place.map.spawn
    const own = this.#host.placesOf(player.state, place)
    this.#host.creatures.followers.release(player)
    if (by) this.#host.log(player, { text: `${tookWay(by)}.` })
    this.#host.tellOthers(player, { t: 'actor.remove', id: player.id })
    const from = player.place
    player.place = place
    if (place.map.world !== from.map.world) this.#host.carried(player, place.map.world)
    body.at = landOn(place, wanted, this.#host.grid, at => this.#host.others(place, at, player), own)
    this.#host.land(player)
    this.#host.tellOthers(player, { t: 'actor.add', actor: playerView(player, body, this.#host.placesOf(player.state, player.place)) })
    this.#host.creatures.followers.bring(player, from)
    this.#host.sendZone(player.id)
    if (by) this.#host.tellOthers(player, { t: 'log', id: player.id, text: 'arrives.' })
    for (const each of riders) this.transfer(each, { ...landing, at: { ...body.at } }, null, false)
  }

  /** Uses a door, a teleporter or an elevator the player's character stands on or beside: with an elevator, to go to `level`. */
  use(player: Player, wayId: string, level: number | undefined): void {
    const { body, place } = player
    if (!body) return
    const way = place.map.ways.find(each => each.id === wayId && wayOn(each, place.map.level))
    const notice = (text: string): void => this.#host.send(player.id, { t: 'notice', text })
    if (!way || way.kind === 'edge' || way.kind === 'stairs') return notice('There is nothing like that here to use.')
    if (cellsApart(place.map.grid, body.at, way.at) > 1) return notice(`Stand beside the ${wayName(way).toLowerCase()} to use it.`)
    if (way.kind === 'elevator') {
      if (level === undefined || level === place.map.level || !way.levels.includes(level)) return notice('The elevator does not go there.')
      return this.takeWay(player, way, level)
    }
    this.takeWay(player, way, null)
  }
}
