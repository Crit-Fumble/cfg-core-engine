/**
 * Who a creature follows, who plays it and who commands it, for the creatures (creatures.ts): a follower given or hired walks
 * after its leader and comes with it to another place, the player it follows or one who directs the scene may take it over, and
 * one who directs the scene may command a creature that follows nobody, its intents steering it.
 */
import type { Space } from '../../types/footprint.ts'
import type { Vec } from '../../types/grid.ts'
import type { Intent } from '../../types/protocol/protocol.ts'
import type { ActorView, FollowerView } from '../../types/protocol/server.ts'
import type { Logged } from '../../types/system/actions.ts'
import { squaresApart } from '../../utils/footprint.ts'
import { directs } from '../../utils/roles.ts'
import type { Driving } from '../driving.ts'
import type { Creature } from '../live-creature.ts'
import { standing, type Place, type Player } from '../places.ts'
import type { CreatureHost } from './creatures.ts'

/** How often a commanded creature may say or do something it is sent: as often as a player may speak. */
const SAY_LIMIT = { count: 5, withinMs: 10_000 }

type FollowersHost = CreatureHost & {
  all(): Iterable<Creature>
  creature(id: string): Creature | undefined
  takes(creature: Creature): Space
  spaceOf(creature: Creature): Space
  roomAt(place: Place, at: Vec, except: unknown, size: number): Vec
  view(creature: Creature): ActorView
  log(creature: Creature, line: Logged): void
  says(creature: Creature, text: string): void
  driving: Driving
}

export class Followers {
  readonly #host: FollowersHost

  constructor(host: FollowersHost) {
    this.#host = host
  }

  /** Lets one who directs the scene, or the player it follows, take over a creature on their map, or with null let go of the one they have. */
  control(player: Player, id: string | null): void {
    this.release(player)
    const creature = id === null ? undefined : this.#host.creature(id)
    if (!creature || !(directs(player.role) || creature.leader === player.id) || creature.place !== player.place) return
    if (creature.controller) return this.#host.send(player.id, { t: 'notice', text: `Someone else is playing ${creature.def.name}.` })
    creature.controller = player.id
    creature.goal = null
    player.controlling = creature.id
    this.#host.send(player.id, { t: 'controlling', id: creature.id })
    player.paceSent = ''
    this.#host.driving.sendPace(player, creature)
  }

  /** Lets go of the creature a player plays, if any: its behavior takes up from where it stands. */
  release(player: Player): void {
    const creature = player.controlling ? this.#host.creature(player.controlling) : undefined
    player.controlling = null
    if (!creature) return
    creature.controller = null
    creature.goal = creature.leader ? { kind: 'follow', target: creature.leader } : null
    this.#host.send(player.id, { t: 'controlling', id: null })
  }

  /** The creatures following a player's character, wherever they are, as their hand shows them. */
  followersOf(player: Player): FollowerView[] {
    return [...this.#host.all()].flatMap(each => (each.leader === player.id ? [{ id: each.id, name: each.def.name, kind: each.def.kind }] : []))
  }

  /**
   * Makes a creature on a player's map follow a player's character there, or with null lets it go.
   * One who directs the scene gives a follower to anyone and lets any go; a player hires a hireable
   * creature that follows nobody from beside it, and lets their own followers go.
   */
  follow(by: Player, id: string, leader: Player | null): void {
    const creature = this.#host.creature(id)
    if (!creature || creature.place !== by.place) return
    const director = directs(by.role)
    if (!leader) {
      if (creature.leader && (director || creature.leader === by.id)) this.#letGo(creature)
      return
    }
    if (!leader.body || leader.place !== creature.place || creature.leader === leader.id) return
    if (!director) {
      const { name, hireable } = creature.def
      if (leader !== by || !hireable || creature.leader) return this.#host.send(by.id, { t: 'notice', text: `${name} is not for hire.` })
      const beside = squaresApart(this.#host.takes(creature), { at: leader.body.at, size: 1 }) <= 1
      if (!beside) return this.#host.send(by.id, { t: 'notice', text: `Stand beside ${name} to hire them.` })
    }
    const before = creature.leader ? this.#host.player(creature.leader) : undefined
    creature.leader = leader.id
    creature.goal = creature.controller ? null : { kind: 'follow', target: leader.id }
    this.#host.log(creature, { text: `follows ${leader.character?.name ?? 'someone'}.` })
    this.#shown(creature)
    if (before) this.send(before)
    this.send(leader)
  }

  /** A player's character went to another place: its followers on the place it left, but one being driven, come with it to its square. */
  bring(player: Player, from: Place): void {
    if (!player.body || player.place === from) return
    for (const creature of this.#host.all()) {
      const ridden = creature.rider === player.id
      if ((creature.leader !== player.id && !ridden) || creature.place !== from || creature.controller) continue
      creature.place = player.place
      this.#host.tellPlace(from, { t: 'actor.remove', id: creature.id })
      // It comes in beside its leader, where its space has room; ridden, under its rider (mounts.ts).
      creature.body.at = ridden ? { ...player.body.at } : this.#host.roomAt(player.place, player.body.at, creature, this.#host.spaceOf(creature).size)
      creature.stepEndsAt = this.#host.now()
      this.#host.tellPlace(player.place, { t: 'actor.add', actor: this.#host.view(creature) }, player)
    }
  }

  /** A player left the game: the creatures they commanded are their own again. Those following their character stay with it, on the map. */
  leave(player: Player): void {
    for (const creature of this.#host.all()) if (creature.commander === player.id) creature.commander = null
  }

  /** A character left the world for good: the creatures following it go back where they belong. */
  letGoOf(leader: string): void {
    this.letGoLost(id => id !== leader)
  }

  /** The creatures following a character that is not on a map, by whether one is, go back where they belong. */
  letGoLost(here: (leader: string) => boolean): void {
    for (const creature of [...this.#host.all()]) if (creature.leader && !here(creature.leader)) this.#letGo(creature)
  }

  /** One who directs the scene takes command of a creature on their map that follows nobody, or gives it up. */
  command(player: Player, id: string, on: boolean): void {
    const creature = this.#host.creature(id)
    if (!creature || !directs(player.role) || creature.place !== player.place || creature.leader) return
    if (on && creature.commander && creature.commander !== player.id) {
      return this.#host.send(player.id, { t: 'notice', text: `Someone else commands ${creature.def.name}.` })
    }
    if (!on && creature.commander !== player.id) return
    creature.commander = on ? player.id : null
    const ids = [...this.#host.all()].flatMap(each => (each.commander === player.id ? [each.id] : []))
    this.#host.send(player.id, { t: 'commanding', ids })
  }

  /** One who directs the scene sends a creature on their map, one nobody plays, walking to a square, as a drag walks the one driven. */
  goTo(player: Player, id: string, to: Vec): void {
    const creature = this.#host.creature(id)
    if (creature && creature.place === player.place && !creature.controller && directs(player.role)) creature.goal = { kind: 'go-to', at: to }
  }

  /** What a commanded creature does next, as its commander says: the same deeds its rules can do. A verb it takes is a plan (fights/plans.ts). */
  intent(player: Player, id: string, intent: Exclude<Intent, { do: 'take' }>): void {
    const creature = this.#host.creature(id)
    if (!creature || creature.commander !== player.id || creature.controller) return
    if (intent.do === 'say' || intent.do === 'emote') {
      const now = this.#host.now()
      creature.spokeAt = creature.spokeAt.filter(at => now - at < SAY_LIMIT.withinMs)
      if (creature.spokeAt.length >= SAY_LIMIT.count) return this.#host.send(player.id, { t: 'notice', text: `${creature.def.name} is talking too fast.` })
      creature.spokeAt.push(now)
      return intent.do === 'say' ? this.#host.says(creature, intent.text) : this.#host.log(creature, { text: intent.text })
    }
    if (!('target' in intent)) return void (creature.goal = intent.do === 'go-home' ? { kind: 'go-home' } : null)
    const target = this.#host.player(intent.target)
    if (target?.body && target.place === creature.place) creature.goal = { kind: intent.do, target: target.id }
  }

  /** Lets a follower go: it goes home, at once from another place, or walking on its own. */
  #letGo(creature: Creature): void {
    const leader = creature.leader ? this.#host.player(creature.leader) : undefined
    const driver = creature.controller ? this.#host.player(creature.controller) : undefined
    if (driver && !directs(driver.role)) this.release(driver)
    creature.leader = null
    this.#host.log(creature, { text: 'goes its own way.' })
    if (creature.place === creature.home) {
      creature.goal = creature.controller ? null : { kind: 'go-home' }
      this.#shown(creature)
    } else {
      this.#host.tellPlace(creature.place, { t: 'actor.remove', id: creature.id })
      creature.place = creature.home
      const home = this.#host.roomAt(creature.home, { x: creature.def.x, y: creature.def.y }, creature, this.#host.spaceOf(creature).size)
      creature.body = standing(home, creature.def.facing)
      creature.goal = null
      this.#host.tellPlace(creature.place, { t: 'actor.add', actor: this.#host.view(creature) })
    }
    if (leader) this.send(leader)
  }

  /** Shows a creature again to everyone on its map, after who it follows changed. */
  #shown(creature: Creature): void {
    this.#host.tellPlace(creature.place, { t: 'actor.add', actor: this.#host.view(creature) })
  }

  /** Tells a player the creatures following their character. */
  send(player: Player): void {
    this.#host.send(player.id, { t: 'followers', followers: this.followersOf(player) })
  }
}
