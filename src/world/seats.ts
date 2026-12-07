/**
 * Who is at a table, for the world: each player, connected or away, by id, how they came in and in
 * what role; and each character the table keeps, with what play made of it and where it was left.
 *
 * A Player comes in with a character, taking it up where it stands if it is on its map already; a
 * Game Master comes in with none. What a role lets a member do is the role's, whichever way they came
 * in, and it is given here by whoever may give it. A player who leaves leaves their character on its
 * map, away, as a Foundry token stays (owner, 2026-11-27); a character deleted leaves the table for good.
 */
import { randomUUID } from 'node:crypto'
import type { RollMode } from '../types/chat.ts'
import { NORTH } from '../config/grid.ts'
import { ROLE_LABEL } from '../config/roles.ts'
import type { Look, SheetView } from '../types/creation.ts'
import type { Vec } from '../types/grid.ts'
import type { Mode } from '../types/mode.ts'
import type { Entry } from '../types/protocol/protocol.ts'
import type { Role } from '../types/role.ts'
import { directs } from '../utils/roles.ts'
import type { ActorData, GameSystem } from '../types/system/system.ts'
import { article } from '../utils/text.ts'
import type { Who } from '../types/role.ts'
import type { Roles } from './roles.ts'
import type { Away } from './away.ts'
import type { Creatures } from './creatures.ts'
import type { Fights } from './fights.ts'
import type { Heights } from './heights.ts'
import type { ImprovisedActions } from './improvised.ts'
import type { KeptCharacter, KeptWhere } from '../types/kept.ts'
import { whereOf } from './kept.ts'
import type { Messages } from './messages.ts'
import { landOn, playerView, roleIn, standing, type Body, type Place, type Player } from './places.ts'
import type { Scenes } from './scenes.ts'

/**
 * The character a Player comes in as: its id, its name and look, and the game system's state for it,
 * rested; a mark of the sheet that state is made from, so what play made of one whose sheet changed is
 * carried onto its new state (GameSystem.carry); and the sheet as the game system shows it, which one
 * who directs the scene may read (by-hand.ts).
 */
/**
 * A character as it comes into play: its id, name and look, its state as its sheet makes it and the mark of that sheet, the
 * sheet as shown, and its Actor's data where that was changed since play last wrote it, read over its state.
 */
export type Playing = { character: string; name: string; look: Look; state: unknown; sheet?: string; view?: SheetView; actor?: ActorData }

/** A character its table keeps, as the world brings it back with its player away: as they would come in with it, whose it is, and its Starting Scene. */
export type AtTable = Playing & { userId: string; world: string; scene: string }

/** A character as the world keeps it on its player: its id, name and look, and its sheet as shown. */
const characterOf = ({ character, name, look, view }: Playing, drawn: number): NonNullable<Player['character']> =>
  ({ id: character, name, look, ...(view ? { view } : {}), ...(drawn === 1 ? {} : { drawn }) })

type SeatsHost = {
  system: GameSystem
  roles: Roles
  now(): number
  scenes(): Scenes
  messages(): Messages
  away(): Away
  creatures(): Creatures
  fights(): Fights
  heights(): Heights
  improvised(): ImprovisedActions
  /** How many of a cell's places the characters and creatures standing in it take, leaving one out. */
  others(place: Place, at: Vec, except: unknown): number
  /** How many of a square's places one takes while exploring. */
  placesOf(state: unknown, place: Place): number
  sendZone(playerId: string): void
}

export class Seats {
  readonly #host: SeatsHost
  readonly #players = new Map<string, Player>()
  /**
   * Each character's state in play, by the character's id, as its table keeps it with the mark of
   * the sheet it was made from, so a player who comes back finds their character as tired as they
   * left it, its spells still on it; and where each was when its player last left.
   */
  readonly #states = new Map<string, { state: unknown; sheet?: string }>()
  readonly #where = new Map<string, KeptWhere>()
  /** How each character's player makes its choices (prompts.ts), by the character's id, kept with the table. */
  readonly #choices = new Map<string, Record<string, 'ask' | 'always'>>()
  /** The characters whose reactions are taken by themselves, by id, kept with the table (owner, 2026-11-27: kept with the character). */
  readonly #autoReactions = new Set<string>()

  constructor(host: SeatsHost, kept: Readonly<Record<string, KeptCharacter>>) {
    this.#host = host
    for (const [id, character] of Object.entries(kept)) {
      this.#states.set(id, { state: character.state, ...(character.sheet ? { sheet: character.sheet } : {}) })
      if (character.where) this.#where.set(id, character.where)
      if (character.choices) this.#choices.set(id, { ...character.choices })
      if (character.reactions === 'auto') this.#autoReactions.add(id)
    }
  }

  /** A player, connected or away, by id. */
  player(id: string): Player | undefined {
    return this.#players.get(id)
  }

  /** Everyone at the table, connected or away. */
  players(): IterableIterator<Player> {
    return this.#players.values()
  }

  /**
   * Puts back on its map every character its table kept there, its player away, where it was left: on
   * the nearest open square with room if that is walled now, on its scene's spawn if its level is gone,
   * or on its Starting Scene if its scene is (owner, 2026-11-27, as a scene saved in play does). One
   * that is no more leaves the table, and the creatures following one not on a map go home.
   */
  seatAll(character: (id: string) => AtTable | null, kept: Readonly<Record<string, KeptCharacter>>): void {
    const scenes = this.#host.scenes()
    for (const id of [...this.#states.keys()]) {
      const found = character(id)
      if (!found) {
        this.#states.delete(id)
        this.#where.delete(id)
        continue
      }
      const left = this.#where.get(id)
      if (!left) continue
      const level = scenes.placeAt(left.world, left.scene, left.level)
      const place = level ?? scenes.arrivalPlace(left.world, left.scene) ?? scenes.arrivalPlace(found.world, found.scene)
      if (!place) continue
      const state = this.#stateOf(found)
      const body = this.#comeBack(place, found, state)
      const player = this.#seat(found.character, { userId: found.userId, admin: false }, 'player', 'player', found, place, body, state)
      Object.assign(player, {
        away: true, role: 'player', selected: { ...kept[id]?.selected }, target: kept[id]?.target ?? null,
        ...(kept[id]?.others?.length ? { others: [...kept[id].others] } : {}),
      })
      this.#where.delete(id)
      this.#host.heights().settle(player)
    }
    this.#host.creatures().letGoLost(leader => this.#players.has(leader))
  }

  /**
   * Brings a player into the world as they ask, in the role they sit in here (PlatformController.seatIn), and returns
   * the player's id; or null when they may not come in that way: as a Game Master in a role that does not direct, a
   * Player with no character, or a scene there is not.
   * A Player takes up their character where it is on its map, its id theirs, or else brings it in on
   * the entry's scene, which must be a Starting Scene; a Game Master already here on that scene keeps
   * their id.
   */
  connect(
    who: Who, entry: Entry, playing: Playing | null, reach: ReadonlyMap<string, Role>, copy: Player['copy'] = null, party: Player['party'] = null,
  ): string | null {
    if ((entry.mode === 'gm' && !directs(reach.get(entry.world) ?? 'player')) || (entry.mode === 'player' && !playing)) return null
    const mine = playing ? this.#players.get(playing.character) : undefined
    if (mine) return mine.who.userId === who.userId ? this.#takeUp(mine, who, playing!, reach, copy, party) : null
    const scenes = this.#host.scenes()
    const left = playing ? this.#where.get(playing.character) : undefined
    const back = left && scenes.placeAt(left.world, left.scene, left.level)
    const place = back ?? scenes.arrivalPlace(entry.world, entry.scene, { copy: entry.mode === 'player' ? copy : null })
    if (!place || (entry.mode === 'player' && !back && !place.map.start)) return null
    const here = [...this.#players.values()].find(player => !player.away && player.who.userId === who.userId && player.mode === 'gm' && player.place === place)
    if (here && entry.mode === 'gm') return here.id
    const state = this.#stateOf(playing)
    const body = entry.mode === 'player' ? this.#comeBack(place, playing, state) : null
    const player = this.#seat(playing?.character ?? randomUUID(), who, entry.mode, reach.get(place.map.world) ?? 'player', playing, place, body, state)
    player.reach = reach
    if (entry.mode === 'player') Object.assign(player, { copy, party })
    if (playing) this.#where.delete(playing.character)
    this.#joined(player)
    return player.id
  }

  /**
   * A player leaves. Their character stays on its map with them away, as a Foundry token does: out of
   * a fight it stops what was selected for it, in one it keeps its place in the order, and it directs
   * nothing. A Game Master leaves the world. What either played or commanded is let go.
   */
  disconnect(playerId: string): void {
    const player = this.#players.get(playerId)
    if (!player || player.away) return
    this.#host.away().letGo(player)
    this.#host.creatures().leave(player)
    if (player.body && player.character) {
      player.away = true
      player.role = 'player'
      if (!this.#host.fights().turns.holds(player)) player.selected = {}
    } else {
      this.#players.delete(playerId)
    }
    const messages = this.#host.messages()
    messages.tellEveryone({ t: 'log', id: player.id, text: 'leaves the game.' })
    messages.sendPeople()
  }

  /**
   * A character leaves the table for good, as its player deletes it: off its map, the creatures
   * following it gone home, and what it tried left unresolved.
   */
  remove(character: string): void {
    const player = this.#players.get(character)
    this.#states.delete(character)
    this.#where.delete(character)
    this.#host.creatures().letGoOf(character)
    this.#host.improvised().forget(character)
    if (!player?.away) return
    if (player.driver) this.#host.away().letGo(this.#players.get(player.driver)!)
    this.#players.delete(character)
    this.#host.messages().tellOthers(player, { t: 'actor.remove', id: player.id })
    this.#host.messages().sendPeople()
    const fights = this.#host.fights()
    fights.settle()
    fights.goOnIfAllBack()
  }

  /** A character comes to the table from another of its world, as that one kept it, to come in where it stood as its player does. */
  admit(character: string, kept: KeptCharacter): void {
    this.#states.set(character, { state: kept.state, ...(kept.sheet ? { sheet: kept.sheet } : {}) })
    if (kept.where) this.#where.set(character, kept.where)
  }

  /** Whether a character's player is here now, playing it. */
  playing(character: string): boolean {
    return this.#players.get(character)?.away === false
  }

  /** Whether nobody is connected: every character here is one whose player is away. */
  empty(): boolean {
    return [...this.#players.values()].every(player => player.away)
  }

  /** The role a player holds here. */
  roleOf(playerId: string): Role | null {
    return this.#players.get(playerId)?.role ?? null
  }

  /** How a player came in. */
  modeOf(playerId: string): Mode | null {
    return this.#players.get(playerId)?.mode ?? null
  }

  /** Whether a creature, by its id, follows the character of a member connected now. */
  leads(userId: string, id: string): boolean {
    const creatures = this.#host.creatures()
    for (const player of this.#players.values()) {
      if (!player.away && player.who.userId === userId && creatures.followersOf(player).some(follower => follower.id === id)) return true
    }
    return false
  }

  /** What its table keeps of each character now (kept.ts): its state, where it stands, and what was selected and aimed for it. */
  keep(): Record<string, KeptCharacter> {
    const characters: Record<string, KeptCharacter> = {}
    for (const [id, kept] of this.#states) {
      const choices = this.#choices.get(id)
      characters[id] = {
        ...kept, where: this.#where.get(id) ?? null, ...(choices && Object.keys(choices).length ? { choices } : {}),
        ...(this.#autoReactions.has(id) ? { reactions: 'auto' as const } : {}),
      }
    }
    for (const { body, character, place, state, selected, target, others } of this.#players.values()) {
      if (!body || !character) continue
      characters[character.id] = {
        ...characters[character.id], state, where: whereOf(place.map, body),
        ...(Object.keys(selected).length ? { selected: { ...selected } } : {}), ...(target ? { target } : {}),
        ...(others?.length ? { others: [...others] } : {}),
      }
    }
    return characters
  }

  /**
   * Gives someone connected a role, if the giver may give it. It changes what they may do, never
   * whether they have a character: that is how they came in.
   */
  giveRole(by: Player, targetId: string, role: Role): void {
    const away = this.#host.away()
    const target = this.#players.get(targetId)
    if (!target || target.away) return away.deliver(by.id, { t: 'notice', text: 'That player has left.' })
    // A role is given in the world the one given it is in (owner, 2026-11-29).
    const refused = this.#host.roles.give(target.place.map.world, by.who, roleIn(by, target.place.map.world), target.who, role)
    if (refused) return away.deliver(by.id, { t: 'notice', text: refused })
    target.reach = new Map([...target.reach, [target.place.map.world, role]])
    if (target.role === role) return
    target.role = role
    if (!directs(role)) away.letGo(target)
    away.deliver(target.id, { t: 'role', role })
    this.#host.messages().log(target, { text: `is now ${article(ROLE_LABEL[role])}.` })
    this.#host.sendZone(target.id)
    this.#host.messages().sendPeople()
  }

  /**
   * A player's role, worked out again for the world they are in now (owner, 2026-11-29: a role is a world's): their reach's
   * there, a Player's where it says none; they are told it, and one who directs no more lets go of what they played.
   */
  settleRole(player: Player): void {
    const role = player.away ? 'player' : (player.reach.get(player.place.map.world) ?? 'player')
    if (player.role === role) return
    player.role = role
    const away = this.#host.away()
    if (!directs(role)) away.letGo(player)
    away.deliver(player.id, { t: 'role', role })
    this.#host.messages().sendPeople()
  }

  /** How a player's character takes its reactions from now on, asking each time or by itself, kept with the character; they are told it. */
  takeReactions(player: Player, mode: 'ask' | 'auto'): void {
    if (!player.character) return
    player.reactions = mode
    if (mode === 'auto') this.#autoReactions.add(player.character.id)
    else this.#autoReactions.delete(player.character.id)
    this.sendChoices(player)
  }

  /** How a player makes one of their character's choices from now on (prompts.ts); they are told what they have now. */
  makeChoice(player: Player, choice: string, mode: 'ask' | 'always'): void {
    if (!player.character || !this.#host.system.actions.choicesOf(player.state).some(each => each.id === choice)) return
    player.choices[choice] = mode
    this.#choices.set(player.character.id, player.choices)
    this.sendChoices(player)
  }

  /** Tells a player how their character takes its reactions, and the choices it may make and how they make each. */
  sendChoices(player: Player): void {
    if (!player.character) return
    this.#host.away().deliver(player.id, { t: 'reactions', mode: player.reactions })
    const choices = this.#host.system.actions.choicesOf(player.state).map(({ id, label, always }) => ({
      id, label, mode: player.choices[id] ?? (always ? 'always' as const : 'ask' as const),
    }))
    this.#host.away().deliver(player.id, { t: 'choices', choices })
  }

  /** The roll mode the rules' rolls for what a player drives are made in. */
  rollIn(player: Player, mode: RollMode): void {
    player.rollMode = mode
  }

  /** A new player in the world, in the role they hold here. */
  #seat(id: string, who: Who, mode: Mode, role: Role, playing: Playing | null, place: Place, body: Body | null, state: unknown): Player {
    const player: Player = {
      id, who, role, reach: new Map(), copy: null, party: null, mode,
      character: playing ? characterOf(playing, this.#host.system.movement.drawnScale(state)) : null,
      place, body, state, selected: {}, target: null, verbsSent: '',
      step: { endsAt: this.#host.now(), cost: 1, dashable: false, dashed: false },
      paceSent: '', spokeAt: [], controlling: null, mount: null, riding: null, alone: false, reactions: playing && this.#autoReactions.has(id) ? 'auto' : 'ask',
      choices: playing ? this.#choices.get(id) ?? {} : {}, rollMode: 'publicroll',
      away: false, driver: null,
    }
    this.#players.set(id, player)
    return player
  }

  /**
   * A Player takes up their character where it is: back from away, whoever played it for them lets it
   * go, its look and name as they are now and what play made of it carried onto a sheet that changed;
   * a fight held for them goes on once everyone in it is back.
   */
  #takeUp(player: Player, who: Who, playing: Playing, reach: ReadonlyMap<string, Role>, copy: Player['copy'], party: Player['party']): string {
    if (!player.away) return player.id
    if (player.driver) this.#host.away().letGo(this.#players.get(player.driver)!)
    const role = reach.get(player.place.map.world) ?? 'player'
    // What they said lately counts still: coming back does not start their talk's limit again.
    Object.assign(player, { who, away: false, role, reach, copy, party, paceSent: '', verbsSent: '' })
    player.character = characterOf(playing, this.#host.system.movement.drawnScale(player.state))
    player.state = this.#stateOf(playing)
    this.#joined(player)
    this.#host.fights().goOnIfAllBack()
    return player.id
  }

  /** Everyone is told a player joined: those on their map see their character, and everyone is told who is here first, so the line can name it. */
  #joined(player: Player): void {
    const messages = this.#host.messages()
    if (player.body) messages.tellOthers(player, { t: 'actor.add', actor: playerView(player, player.body, this.#host.placesOf(player.state, player.place)) })
    messages.sendPeople()
    messages.tellEveryone({ t: 'log', id: player.id, text: 'joins the game.' })
  }

  /**
   * Where a character comes in on a place: where its table left it, if that was here, on the nearest
   * square with room for it, facing, as high and moving as it was; or else where a newcomer arrives.
   */
  #comeBack(place: Place, playing: Playing | null, state: unknown): Body {
    const left = playing ? this.#where.get(playing.character) : undefined
    const { map } = place
    const here = left && left.world === map.world && left.scene === map.id && left.level === map.level
    if (!here) return standing(this.#host.scenes().arrival(place, state), NORTH)
    const at = landOn(place, left.at, this.#host.system.grid, cell => this.#host.others(place, cell, null), this.#host.placesOf(state, place))
    return { ...standing(at, left.facing), elevation: left.elevation ?? 0, action: left.action ?? 'walk' }
  }

  /**
   * A character's state in play: as its table kept it, with what play made of it carried onto its new
   * sheet if that changed since (GameSystem.carry); or else the system's for it, rested.
   */
  #stateOf(playing: Playing | null): unknown {
    if (!playing) return this.#host.system.movement.newcomer()
    const { character, sheet } = playing
    const kept = this.#states.get(character)
    const played = !kept ? playing.state : kept.sheet === sheet ? kept.state : this.#host.system.carry(kept.state, playing.state)
    const state = playing.actor === undefined ? played : this.#host.system.characters.fromActor(played, playing.actor)
    this.#states.set(character, { state, ...(sheet ? { sheet } : {}) })
    return state
  }
}
