/**
 * What a player is told of the map they are on, for the world (world.ts). Arriving, they are sent everything on it as their
 * character sees it (vision.ts): the characters and creatures there, its exits and the things changed in play, named by its
 * copy's name in a copy of an instanced scene; then how their character moves, and what each service shows them there.
 * Those who direct a scene are also told the calls waiting for them, the events on their level, and the table's flags and
 * variables, each again only when it changed.
 */
import { baseScene, copyOfScene } from '../utils/map.ts'
import { directs } from '../utils/roles.ts'
import type { Areas } from './areas.ts'
import type { Away } from './away.ts'
import type { Creatures } from './creatures/creatures.ts'
import type { Events } from './events/events.ts'
import type { Fights } from './fights/fights.ts'
import type { Groups } from './groups.ts'
import type { ImprovisedActions } from './improvised.ts'
import type { Muster } from './muster.ts'
import { playerView, type Place, type Player } from './places.ts'
import type { Riding } from './riding.ts'
import type { Scenes } from './scenes.ts'
import type { Seats } from './seats.ts'
import type { Templates } from './templates.ts'
import type { Vision } from './vision.ts'

type ZoneHost = {
  seats(): Seats
  creatures(): Creatures
  fights(): Fights
  scenes(): Scenes
  vision(): Vision
  away(): Away
  muster(): Muster
  events(): Events
  areas(): Areas
  improvised(): ImprovisedActions
  templates(): Templates
  /** What else a player is shown with their zone. */
  shown(player: Player): void
  groups(): Groups
  riding(): Riding
  /** How many of a square's places one takes while exploring. */
  placesOf(state: unknown, place: Place): number
  sendPace(player: Player): void
}

export class Zones {
  readonly #host: ZoneHost
  /** Whether what those who direct a scene watch of the events changed since they were last told; and what each was last told, by player id. */
  eventsChanged = false
  readonly #eventsSent = new Map<string, string>()

  constructor(host: ZoneHost) {
    this.#host = host
  }

  /** Sends a player everything on the map they are on, and how their character moves if they have one. */
  sendZone(playerId: string): void {
    const player = this.#host.seats().player(playerId)
    if (!player) return
    // Their role is the world's they are in, worked out again whenever they arrive somewhere.
    this.#host.seats().settleRole(player)
    const { place } = player
    const characters = [...this.#host.seats().players()].filter(other => other.place === place && other.body)
    const actors = [...characters.map(other => playerView(other, other.body!, this.#host.placesOf(other.state, place))), ...this.#host.creatures().views(place)]
    const exits = [...place.exits.keys()].map(cell => {
      const [x, y] = cell.split(',').map(Number)
      return { x: x!, y: y! }
    })
    const { world, id, level, rev } = place.map
    const things = this.#host.fights().things.changes(place)
    // A copy of an instanced scene is the scene to the player, named by its copy's name.
    const copy = copyOfScene(id)
    const named = copy === null ? {} : { copy: { id, name: this.#host.scenes().copyName(copy) } }
    const shown = { t: 'zone' as const, world, scene: baseScene(id), level, rev, actors, exits, ...named }
    const zone = this.#host.vision().pass(player.id, { ...shown, ...(things.length ? { things } : {}) })
    if (zone) this.#host.away().deliver(player.id, zone)
    player.paceSent = ''
    if (player.body) this.#host.sendPace(player)
    this.#host.fights().show(player)
    this.#host.seats().sendChoices(player)
    this.#host.muster().show(player)
    if (directs(player.role)) {
      this.sendFlags(player)
      this.#eventsSent.delete(player.id)
      this.sendEvents(player)
    }
    if (player.body) this.#host.away().deliver(player.id, { t: 'followers', followers: this.#host.creatures().followers.followersOf(player) })
    this.#host.improvised().show(player)
    this.#host.templates().show(player)
    this.#host.shown(player)
    this.#host.groups().enter(player)
    this.#host.riding().arrive(player)
  }

  /** Those here who direct a scene. */
  directors(): Player[] {
    return [...this.#host.seats().players()].filter(each => !each.away && directs(each.role))
  }

  /** Tells one who directs a scene the calls waiting for them, and the events on the level they are on, if either changed since they were last told. */
  sendEvents(player: Player): void {
    const creatures = this.#host.creatures().views(player.place).flatMap(view => this.#host.creatures().holder(view.id) ?? [])
    const calls = this.#host.events().calls(player.place.map.world)
    const holders = this.#host.events().view([...creatures, ...this.#host.areas().holdersOn(player.place)])
    const told = JSON.stringify([calls, holders])
    if (this.#eventsSent.get(player.id) === told) return
    this.#eventsSent.set(player.id, told)
    this.#host.away().deliver(player.id, { t: 'calls', calls })
    this.#host.away().deliver(player.id, { t: 'events', holders })
  }

  /** Tells one who directs a scene the table's flags and variables. */
  sendFlags(player: Player): void {
    const { flags, variables } = this.#host.events().flags.flagsOf(player.place.map.world)
    this.#host.away().deliver(player.id, { t: 'flags', flags, variables })
  }
}
