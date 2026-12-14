/**
 * A party's token on a map travelers cross (owner, 2026-11-29): its members ride in its Group actor's token, each as they
 * come onto the map, the token where the first of them came in. Those who may change the group (its owners, or one who
 * directs the world) lead it: a step of theirs takes everyone riding with it, the rest asked to step off to walk alone.
 * Any member may step off and walk its own token, and stepping onto a token of its party boards it again. Any member may
 * split off with a Group actor and roster of its own (groups.ts `split`), which others board by stepping onto it; a token
 * of the party stepping onto another rejoins them, the split merged into the other and gone. A rider's mount goes inside the
 * token with it, listed on the group's sheet (owner, 2026-11-30).
 */
import type { ServerMessage } from '../types/protocol/server.ts'
import { same } from '../utils/grid.ts'
import type { Groups } from './groups.ts'
import { heightView, playerView, type Player } from './places.ts'
import { TURN_STEP_MS } from './turns/movement.ts'

type RidingHost = {
  groups(): Groups
  /** Everyone in play, connected or away. */
  players(): Iterable<Player>
  /** Whether a player's character is on a map travelers cross (journeys.ts). */
  traveling(player: Player): boolean
  send(playerId: string, message: ServerMessage): void
  tellOthers(player: Player, message: ServerMessage): void
  /** A rider carried with its token: the mount it rides goes with it (mounts.ts). */
  followed(player: Player): void
  /** A creature is shown again, as the mount of one who boards a token or steps off it goes inside the token or out. */
  reshow(id: string): void
}

export class Riding {
  readonly #host: RidingHost

  constructor(host: RidingHost) {
    this.#host = host
  }

  /**
   * A player's character is on a map, as it comes onto one or comes back: on a map travelers cross, it rides its group's token
   * unless it chose to walk alone, joining the token where its group rides already; on any other, it walks.
   */
  arrive(player: Player): void {
    if (!this.#host.traveling(player)) return void Object.assign(player, { riding: null, alone: false })
    if (player.alone || !player.body || !player.party) return this.#set(player, null)
    const group = this.#host.groups().groupOf(player)
    if (!group) return
    const token = this.#riders(player.place, group._id).find(each => each !== player)
    this.#set(player, { id: group._id, name: group.name })
    if (token?.body && !same(token.body.at, player.body.at)) this.#carry(player, token)
  }

  /** Why a rider may not step on its own: the token goes where its leaders take it; null for one who may. */
  refusal(player: Player): string | null {
    if (!player.riding) return null
    const group = this.#host.groups().byId(player.place.map.world, player.riding.id)
    return group && !this.#host.groups().leads(player, group) ? 'The party\'s token goes where its leaders take it: step off to walk alone.' : null
  }

  /**
   * A player's character took a step on a map travelers cross: everyone riding with it comes along; walking alone onto a
   * token of its party, it boards it; leading its token onto another of its party, the two rejoin.
   */
  stepped(player: Player): void {
    if (!this.#host.traveling(player) || !player.body || !player.party) return
    const here = [...this.#host.players()].filter(each => each !== player && each.place === player.place && each.body && same(each.body.at, player.body!.at))
    if (player.riding) {
      for (const each of this.#riders(player.place, player.riding.id)) if (each !== player) this.#carry(each, player)
      const other = here.find(each => each.riding && each.riding.id !== player.riding!.id && each.party?.id === player.party!.id)
      if (other?.riding) this.#rejoin(player, other)
      return
    }
    const token = here.find(each => each.riding && each.party?.id === player.party!.id)
    const group = token?.riding ? this.#host.groups().byId(player.place.map.world, token.riding.id) : undefined
    if (!group) return
    player.alone = false
    this.#host.groups().board(player, group)
    this.#set(player, { id: group._id, name: group.name })
  }

  /** Those riding a player's token with it, it not among them; none for one walking its own. */
  aboard(player: Player): Player[] {
    return player.riding ? this.#riders(player.place, player.riding.id).filter(each => each !== player) : []
  }

  /** A rider steps off, to walk its own token on the map until it boards again or leaves it. */
  stepOff(player: Player): void {
    if (!player.riding) return
    player.alone = true
    this.#set(player, null)
  }

  /** A rider splits off with a group of its own, which others of its party board by stepping onto it. */
  split(player: Player): void {
    if (!player.riding) return
    const group = this.#host.groups().split(player)
    if (group) this.#set(player, { id: group._id, name: group.name })
  }

  /** Two tokens of a party meet: the split among them merges into the other, and everyone in it rides that one. */
  #rejoin(mover: Player, met: Player): void {
    const world = mover.place.map.world
    const [a, b] = [this.#host.groups().byId(world, mover.riding!.id), this.#host.groups().byId(world, met.riding!.id)]
    if (!a || !b || !this.#host.groups().sameParty(a, b)) return
    const splitOf = (doc: typeof a): boolean => (doc.flags as { playtable?: { split?: boolean } }).playtable?.split === true
    const [from, into] = splitOf(a) ? [a, b] : [b, a]
    const riders = [...this.#riders(mover.place, a._id), ...this.#riders(mover.place, b._id)]
    this.#host.groups().merge(world, from, into)
    const merged = this.#host.groups().byId(world, into._id)
    for (const each of riders) this.#set(each, { id: into._id, name: merged?.name ?? into.name })
  }

  /** Those riding a group's token on a place. */
  #riders(place: Player['place'], group: string): Player[] {
    return [...this.#host.players()].filter(each => each.place === place && each.body && each.riding?.id === group)
  }

  /** Puts a rider where its token is, its step the token's, and tells it and everyone there. */
  #carry(rider: Player, token: Player): void {
    const body = rider.body!
    body.at = { ...token.body!.at }
    body.facing = token.body!.facing
    rider.step = { ...token.step }
    this.#host.send(rider.id, { t: 'position', ...body.at, facing: body.facing, ...heightView(body) })
    this.#host.tellOthers(rider, { t: 'actor.move', id: rider.id, ...body.at, facing: body.facing, ms: TURN_STEP_MS, ...heightView(body) })
    this.#host.followed(rider)
  }

  /** Sets whose token a player rides, and shows everyone, the player too, as it now stands. */
  #set(player: Player, riding: Player['riding']): void {
    if (JSON.stringify(player.riding) === JSON.stringify(riding)) return
    player.riding = riding
    if (!player.body) return
    const actor = playerView(player, player.body)
    this.#host.send(player.id, { t: 'actor.add', actor })
    this.#host.tellOthers(player, { t: 'actor.add', actor })
    if (player.mount) this.#host.reshow(player.mount)
    this.#host.groups().show(player)
  }
}
