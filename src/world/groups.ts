/**
 * How each party and each solo character travels, as Foundry's dnd5e system keeps it (owner, 2026-11-29;
 * types/travel.ts): a Group actor of each world, bound to that world as any Actor is. A party's is made in a world
 * the first time one of its members comes into it there, in the world's Party folder; a character playing solo has a
 * group of one. Its members are the characters that play with it there. Who may change it, its travel pace among the rest,
 * is Foundry's ownership: the party's Game Masters and Assistant GMs own it, its other members observe it, a solo player
 * owns their own, and the world's Game Masters change any, through the world's documents. Whatever pace is set, a member
 * the game system says holds the group to a slower one (5e: Slower Travelers) holds every member there while it is in play.
 * Those who may change it may also choose to ride hard where the game system has it (5e: Travel Pace, mounted), which goes while
 * every member there rides a mount fresh enough (mounts.ts), and stops of itself once a mount tires (owner, 2026-11-30).
 */
import { OWNERSHIP } from '../config/documents.ts'
import type { WorldDocument } from '../types/documents.ts'
import type { Vec } from '../types/grid.ts'
import type { GameMap } from '../types/map/map.ts'
import { travelAt } from '../utils/map.ts'
import { travelMiles } from '../utils/scale.ts'
import type { PartyRole } from '../types/role.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import type { GroupDocument, TravelView } from '../types/travel.ts'
import { directs } from '../utils/roles.ts'
import { newId } from '../utils/ids.ts'
import type { DocumentStore } from './documents.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Player } from './places.ts'

/** The party roles that own its Group actor, as those that run its sessions; its other members observe it. */
const OWNS_GROUP: ReadonlySet<PartyRole> = new Set(['game_master', 'assistant_gm'])

/** The folder a world's Group actors are made in, as Foundry worlds keep a party's. */
const PARTY_FOLDER = 'Party'

type GroupsHost = {
  system: GameSystem
  documents: DocumentStore
  /** The worlds there are, by id. */
  worlds(): Iterable<string>
  /** Everyone in play, connected or away. */
  players(): Iterable<Player>
  deliver(playerId: string, message: ServerMessage): void
  /** How a player's character rides there: on a mount ready to ride hard, on one too tired to, or on none (mounts.ts). */
  rides(player: Player): 'ready' | 'tired' | null
  /** The name of the mount a player's character rides there; null for none. */
  mountName(player: Player): string | null
}

/** What a Group actor stands for: a party, by its id, or one character playing solo, by the character's id. */
type GroupKey = { party: string } | { solo: string }

const keyOf = (player: Player): GroupKey | null =>
  (player.party ? { party: player.party.id } : player.character ? { solo: player.character.id } : null)

const isGroup = (doc: WorldDocument): doc is WorldDocument & GroupDocument => doc.type === 'group'

const groupKey = (doc: WorldDocument): GroupKey | null => {
  const own = (doc.flags?.playtable ?? {}) as { party?: unknown; solo?: unknown }
  return typeof own.party === 'string' ? { party: own.party } : typeof own.solo === 'string' ? { solo: own.solo } : null
}

const sameKey = (a: GroupKey | null, b: GroupKey): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Whether a Group actor is a party's split: some of its members gone their own way, with their own roster (riding.ts). */
const isSplit = (doc: WorldDocument): boolean => (doc.flags?.playtable as { split?: unknown } | undefined)?.split === true

type Group = WorldDocument & GroupDocument

export class Groups {
  readonly #host: GroupsHost
  /** What each player was last told, so they are told again only when it changes. */
  readonly #sent = new Map<string, string>()

  constructor(host: GroupsHost) {
    this.#host = host
  }

  /**
   * A player's character is in a world, as they come into it or cross into it: it is a member of its group's Group actor
   * there, made if the world has none yet, and of no other group of that world; and they are told how it travels.
   */
  enter(player: Player): void {
    const rules = this.#host.system.travel
    const key = keyOf(player)
    const character = player.character
    if (!rules || !key || !character || player.mode !== 'player') return this.show(player)
    const world = player.place.map.world
    let changed = false
    for (const other of this.#groupsIn(world)) {
      if (sameKey(groupKey(other), key) || !other.system.members.some(member => member.actor === character.id)) continue
      this.#put(world, { ...other, system: { ...other.system, members: other.system.members.filter(member => member.actor !== character.id) } })
      changed = true
    }
    // One gone off with a split of its party stays on that split's roster.
    if (this.#groupsIn(world).some(each => isSplit(each) && sameKey(groupKey(each), key) && each.system.members.some(m => m.actor === character.id))) {
      return changed ? this.refresh() : this.show(player)
    }
    const group = this.#partyGroupOf(world, key) ?? this.#made(world, key, player.party?.name ?? character.name)
    const level = !player.party || OWNS_GROUP.has(player.party.role) ? OWNERSHIP.owner : OWNERSHIP.observer
    const member = group.system.members.some(each => each.actor === character.id)
    if (!member || group.ownership?.[player.who.userId] !== level) {
      const members = member ? group.system.members : [...group.system.members, { actor: character.id }]
      this.#put(world, { ...group, ownership: { ...group.ownership, [player.who.userId]: level }, system: { ...group.system, members } })
      changed = true
    }
    if (changed) this.refresh()
    else this.show(player)
  }

  /** A character is gone for good: it leaves every world's Group actors, and its group of one goes. */
  remove(character: string): void {
    for (const world of this.#host.worlds()) {
      for (const group of this.#groupsIn(world)) {
        const emptied = isSplit(group) && group.system.members.every(member => member.actor === character)
        // Its group of one goes, and a split it was the last of: a split is its members.
        if (sameKey(groupKey(group), { solo: character }) || emptied) this.#host.documents.remove(world, 'actors', group._id)
        else if (group.system.members.some(member => member.actor === character)) {
          this.#put(world, { ...group, system: { ...group.system, members: group.system.members.filter(member => member.actor !== character) } })
        }
      }
    }
  }

  /** Tells everyone connected how they travel, where that changed: as a round ends, and as a world's actors change. */
  refresh(): void {
    for (const player of this.#host.players()) if (!player.away) this.show(player)
  }

  /**
   * Tells a player how they travel, unless that is what they were told last; and tells the game system the pace their character
   * travels at on a map travelers cross, or none off one, for what it weighs on.
   */
  show(player: Player): void {
    const travel = this.viewOf(player)
    const crossing = player.body && travelMiles(player.place.map.grid) !== null
    this.#host.system.travel?.pacing(player.state, crossing ? (travel?.moving ?? null) : null)
    const text = JSON.stringify(travel)
    if (this.#sent.get(player.id) === text) return
    this.#sent.set(player.id, text)
    this.#host.deliver(player.id, { t: 'travel', travel })
  }

  /** How a player's character travels in the world it is in, as they are told it; null for none to tell. */
  viewOf(player: Player): TravelView | null {
    const rules = this.#host.system.travel
    const key = keyOf(player)
    if (!rules || !key || !player.character || player.mode !== 'player') return null
    const world = player.place.map.world
    const group = this.groupOf(player)
    if (!group) return null
    const order = rules.paces.map(each => each.id)
    const set = group.system.attributes.travel.pace
    const pace = order.includes(set) ? set : rules.initial
    const ids = new Set(group.system.members.map(member => member.actor))
    const inPlay = [...this.#host.players()].filter(each => each.body && each.character && ids.has(each.character.id) && each.place.map.world === world)
    const { moving, forcedBy } = this.#slowest(pace, inPlay, player.body ? player.place.map : null, player.body?.at ?? null)
    const names = new Map(this.#host.documents.all(world, 'actors').map(doc => [doc._id, doc.name]))
    for (const each of inPlay) names.set(each.character!.id, each.character!.name)
    const level = group.ownership?.[player.who.userId] ?? OWNERSHIP.none
    return {
      group: group._id, name: group.name, paces: [...rules.paces], pace, moving, forcedBy,
      members: group.system.members.map(member => names.get(member.actor) ?? 'A character'), party: Boolean(player.party),
      mounts: inPlay.filter(each => each.riding?.id === group._id).flatMap(each => this.#host.mountName(each) ?? []),
      canSet: level >= OWNERSHIP.owner || directs(player.role), riding: player.riding !== null, road: player.road !== null,
      hard: this.#hardView(group, this.#membersAt(group, player)),
    }
  }

  /** Whether a player's group rides hard now: chosen, and every member there mounted on a mount fresh enough. */
  ridesHard(player: Player): boolean {
    const group = this.groupOf(player)
    if (!group || !this.#host.system.travel?.hardRide) return false
    const hard = this.#hardView(group, this.#membersAt(group, player))
    return Boolean(hard?.on && hard.may)
  }

  /** A player's group's mounts tired: it rides hard no more, and its members are told. */
  stopHard(player: Player): void {
    const group = this.groupOf(player)
    if (!group?.flags.playtable.rideHard) return
    this.#put(player.place.map.world, { ...group, flags: { ...group.flags, playtable: { ...group.flags.playtable, rideHard: false } } })
    this.refresh()
  }

  /** Riding hard as a group's members there are told it (types/travel.ts). */
  #hardView(group: Group, members: readonly Player[]): TravelView['hard'] {
    if (!this.#host.system.travel?.hardRide) return null
    const rides = members.map(each => this.#host.rides(each))
    const why = !members.length || rides.includes(null) ? 'Every member must ride a mount.'
      : rides.includes('tired') ? 'The mounts need a rest before they ride hard again.' : null
    return { on: group.flags.playtable.rideHard === true, may: why === null, why }
  }

  /** A group's members in play on the map a player is on. */
  #membersAt(group: Group, player: Player): Player[] {
    const ids = new Set(group.system.members.map(member => member.actor))
    return [...this.#host.players()].filter(each => each.body && each.character && ids.has(each.character.id) && each.place === player.place)
  }

  /**
   * The pace a player's group travels at into a cell: the one set, held slower by any of its members in play (5e's Slower
   * Travelers) and by the country there (5e's Travel Terrain, a good road one step faster), with why where it is held.
   */
  movingAt(player: Player, cell: Vec): string | null {
    const group = this.groupOf(player)
    const rules = this.#host.system.travel
    if (!group || !rules) return null
    const set = group.system.attributes.travel.pace
    const ids = new Set(group.system.members.map(member => member.actor))
    const inPlay = [...this.#host.players()].filter(each => each.body && each.character && ids.has(each.character.id) && each.place === player.place)
    return this.#slowest(rules.paces.some(each => each.id === set) ? set : rules.initial, inPlay, player.place.map, cell).moving
  }

  #slowest(pace: string, members: readonly Player[], map: GameMap | null, cell: Vec | null): { moving: string; forcedBy: string | null } {
    const rules = this.#host.system.travel!
    const order = rules.paces.map(each => each.id)
    let [moving, forcedBy] = [pace, null as string | null]
    const slower = (held: string | null, why: string): void => {
      if (held !== null && order.indexOf(held) >= 0 && order.indexOf(held) < order.indexOf(moving)) [moving, forcedBy] = [held, why]
    }
    for (const each of members) slower(rules.holds(each.state), `${each.character!.name}'s Speed is half or less of normal`)
    const country = map && cell && travelMiles(map.grid) !== null ? travelAt(map, cell) : null
    if (country?.terrain) slower(rules.fastest(country.terrain, country.road), `the ${country.terrain} allows no faster${country.road ? ', even by road' : ''}`)
    return { moving, forcedBy }
  }

  #groupsIn(world: string): (WorldDocument & GroupDocument)[] {
    return this.#host.documents.all(world, 'actors').filter(isGroup)
  }

  /** The Group actor a player's character travels with in the world it is in: the split of its party it is on, or its party's. */
  groupOf(player: Player): Group | undefined {
    const key = keyOf(player)
    if (!key || !player.character) return undefined
    const world = player.place.map.world
    const id = player.character.id
    return this.#groupsIn(world).find(each => sameKey(groupKey(each), key) && each.system.members.some(m => m.actor === id)) ?? this.#partyGroupOf(world, key)
  }

  /** A world's Group actor by its id. */
  byId(world: string, id: string): Group | undefined {
    return this.#groupsIn(world).find(each => each._id === id)
  }

  /** Whether a player leads a group: they may change it (its owners: Foundry's ownership), or they direct the world. */
  leads(player: Player, group: Group): boolean {
    return (group.ownership?.[player.who.userId] ?? OWNERSHIP.none) >= OWNERSHIP.owner || directs(player.role)
  }

  /** Whether two Group actors are of one party, a split of it or the party's own. */
  sameParty(a: Group, b: Group): boolean {
    const key = groupKey(a)
    return key !== null && 'party' in key && sameKey(groupKey(b), key)
  }

  /**
   * A player's character joins a group of its party: on its roster and no other of the party's in the world. A split is owned
   * by the party's Game Masters and Assistant GMs on it, or by all on it where none is (owner, 2026-11-29).
   */
  board(player: Player, group: Group): void {
    const world = player.place.map.world
    const id = player.character?.id
    if (!id || group.system.members.some(m => m.actor === id)) return
    for (const other of this.#groupsIn(world)) {
      if (other._id === group._id || !this.sameParty(other, group) || !other.system.members.some(m => m.actor === id)) continue
      this.#put(world, { ...other, system: { ...other.system, members: other.system.members.filter(m => m.actor !== id) } })
    }
    const members = [...group.system.members, { actor: id }]
    this.#put(world, { ...group, ownership: isSplit(group) ? this.#splitOwners(world, members) : group.ownership, system: { ...group.system, members } })
    this.refresh()
  }

  /** A player's character splits off from its party's group with a Group actor of its own, at its party's pace. */
  split(player: Player): Group | null {
    const from = this.groupOf(player)
    const key = keyOf(player)
    if (!from || !key || !('party' in key) || !player.character) return null
    const world = player.place.map.world
    const made = this.#made(world, key, `${player.party?.name ?? from.name}, with ${player.character.name}`)
    const split = this.#put(world, {
      ...made, flags: { playtable: { ...key, split: true } as GroupDocument['flags']['playtable'] },
      system: { ...made.system, attributes: { travel: { ...made.system.attributes.travel, pace: from.system.attributes.travel.pace } } },
    })
    this.board(player, split)
    return this.byId(world, split._id) ?? null
  }

  /** A split rejoins: its members back on the other group's roster, what it holds (coins, Items) with them, and the split gone. */
  merge(world: string, from: Group, into: Group): void {
    const members = [...into.system.members, ...from.system.members.filter(m => !into.system.members.some(each => each.actor === m.actor))]
    const coins = (doc: Group): Record<string, number> => ((doc.system as { currency?: Record<string, number> }).currency ?? {})
    const currency = Object.fromEntries([...new Set([...Object.keys(coins(into)), ...Object.keys(coins(from))])]
      .map(each => [each, (coins(into)[each] ?? 0) + (coins(from)[each] ?? 0)]))
    const items = [...((into as { items?: unknown[] }).items ?? []), ...((from as { items?: unknown[] }).items ?? [])]
    this.#put(world, {
      ...into, ...(items.length ? { items } : {}),
      ownership: isSplit(into) ? this.#splitOwners(world, members) : into.ownership,
      system: { ...into.system, members, ...(Object.keys(currency).length ? { currency } : {}) },
    } as GroupDocument)
    this.#host.documents.remove(world, 'actors', from._id)
    this.refresh()
  }

  /** Who owns a split: the party's Game Masters and Assistant GMs among its members in play, or every member where none is. */
  #splitOwners(world: string, members: readonly { actor: string }[]): GroupDocument['ownership'] {
    const ids = new Set(members.map(m => m.actor))
    const on = [...this.#host.players()].filter(each => each.character && ids.has(each.character.id) && each.place.map.world === world)
    const leaders = on.filter(each => each.party && OWNS_GROUP.has(each.party.role))
    const level = (each: Player): number => (!leaders.length || leaders.includes(each) ? OWNERSHIP.owner : OWNERSHIP.observer)
    return { default: OWNERSHIP.none, ...Object.fromEntries(on.map(each => [each.who.userId, level(each)])) }
  }

  #partyGroupOf(world: string, key: GroupKey): Group | undefined {
    return this.#groupsIn(world).find(each => sameKey(groupKey(each), key) && !isSplit(each))
  }

  /** A world's new Group actor for a party or a solo character, as dnd5e makes a `group` Actor, in the world's Party folder. */
  #made(world: string, key: GroupKey, name: string): WorldDocument & GroupDocument {
    const rules = this.#host.system.travel!
    let folder = this.#host.documents.folders(world).find(each => each.type === 'Actor' && each.name === PARTY_FOLDER && each.folder === null)
    if (!folder) {
      folder = { _id: newId(), name: PARTY_FOLDER, type: 'Actor', folder: null, sort: 0 }
      this.#host.documents.put(world, 'folders', folder as unknown as WorldDocument)
    }
    const group: GroupDocument = {
      _id: newId(), name, type: 'group', img: null, folder: folder._id, sort: 0, ownership: { default: OWNERSHIP.none },
      system: {
        description: { full: '', summary: '' }, members: [], primaryVehicle: null, details: { xp: { value: null } },
        attributes: { travel: { pace: rules.initial, paces: {}, speeds: {}, time: rules.hours, units: 'mph' } },
      },
      flags: { playtable: key },
    }
    return this.#put(world, group)
  }

  #put(world: string, group: GroupDocument): WorldDocument & GroupDocument {
    return this.#host.documents.put(world, 'actors', group as unknown as WorldDocument) as WorldDocument & GroupDocument
  }
}
