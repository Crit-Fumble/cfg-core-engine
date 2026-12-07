/**
 * The shared world of one table: every scene of every world as a place,
 * who is at the table, and the clock everything happens to. It puts the world's services together,
 * keeps the clock, and sends a player everything on the map they are on. Each service does one part:
 *
 *   seats.ts       who is at the table, how they came in and in what role, and the characters it keeps
 *   scenes.ts      every level of every scene as a place, its exits, and a scene saved again in play
 *   messages.ts    who hears what, and the lines of chat and game log kept for the table
 *   steps.ts       a step judged against its scene and the clock; ways in travel.ts, heights in heights.ts
 *   fights.ts      verbs, encounters, turns and reactions; muster.ts, a fight begun by hand
 *   creatures.ts   a map's creatures (NPCs, animals, monsters); events.ts, what events do; areas.ts, regions and scenes holding them
 *   away.ts        characters whose players are away, and who plays them for them
 *   by-hand.ts     what one who directs the scene changes on a character or a creature by hand
 *   chat.ts        what is typed in chat, as Foundry reads it; chat-log.ts, the chat kept and who sees it
 *   improvised.ts  what is tried that waits for a Game Master
 *
 * What a player asks of the world is handle.ts's to judge and hand to the service that does it. A
 * game puts its own on top (PlayTable its table tools). Nothing here knows a rule of any game system:
 * the rules come through the seam (types/system/system.ts).
 *
 * A world is made from what its table kept (kept.ts), every character back where it was left, so
 * everyone may leave and pick up where they left off, as in FoundryVTT (owner, 2026-11-27).
 */
import type { Facing, Vec } from '../types/grid.ts'
import type { GameMap } from '../types/map/map.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import type { Entry } from '../types/protocol/protocol.ts'
import type { Role, Who } from '../types/role.ts'
import { baseScene } from '../utils/map.ts'
import { directs } from '../utils/roles.ts'
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Rng } from '../types/dice.ts'
import type { WorldContent } from './content.ts'
import type { Roles } from './roles.ts'
import { Areas, thingHolderId } from './areas.ts'
import { Clocks } from './clocks.ts'
import { Groups } from './groups.ts'
import { Riding } from './riding.ts'
import { Journeys, shownMove } from './journeys.ts'
import { MemoryDocuments, type DocumentStore } from './documents.ts'
import { Resets } from './resets.ts'
import { SETTING } from '../config/settings.ts'
import { Presence } from './presence.ts'
import { Prompts } from './prompts.ts'
import { Vision } from './vision.ts'
import { Templates, templatePoint } from './templates.ts'
import { Away } from './away.ts'
import { ByHand } from './by-hand.ts'
import { Leaps } from './leaps.ts'
import { Mounts } from './mounts.ts'
import { Loot } from './loot.ts'
import { Chat } from './chat.ts'
import { ChatLog } from './chat-log.ts'
import { Creatures } from './creatures/creatures.ts'
import type { EventTrigger } from '../types/events.ts'
import { Events, urgedBy } from './events/events.ts'
import { Fights } from './fights/fights.ts'
import { Heights } from './heights.ts'
import { ImprovisedActions } from './improvised.ts'
import { NOTHING_KEPT } from '../config/kept.ts'
import type { KeptCharacter, TableKept } from '../types/kept.ts'
import { Messages } from './messages.ts'
import { Muster } from './muster.ts'
import type { Place, Player } from './places.ts'
import { Scenes } from './scenes.ts'
import { Seats, type AtTable, type Playing } from './seats.ts'
import { Steps } from './steps.ts'
import { Travel } from './travel.ts'
import { Zones } from './zones.ts'
import type { Fighter } from './verbs.ts'

export type { Player } from './places.ts'
export type { AtTable, Playing } from './seats.ts'

export type WorldOptions = {
  content: WorldContent
  system: GameSystem
  /** The roles given in each world. */
  roles: Roles
  send(playerId: string, message: ServerMessage): void
  /** The world's clock, in milliseconds. */
  now(): number
  rng: Rng
  /** Each world's settings, by its id (config/settings.ts); with none, every setting is its default. */
  settings?(world: string): Readonly<Record<string, string>>
  /** A character came into another world, by its id: its Actor is carried there. */
  carried?(character: string, world: string): void
  /** Each world's documents, where its Group actors are kept; with none, kept in memory alone. */
  documents?: DocumentStore
  /** What its table kept of play, to start from; with none, play starts as the content says. */
  kept?: TableKept
  /**
   * A character its table kept, by its id, to put back on its map with its player away; null for one
   * there is no longer. With none, a character comes back where it was left as its player comes in.
   */
  character?(id: string): AtTable | null
}

export class World {
  readonly #options: WorldOptions
  readonly seats: Seats
  readonly scenes: Scenes
  readonly messages: Messages
  readonly away: Away
  readonly creatures: Creatures
  readonly events: Events
  readonly areas: Areas
  readonly fights: Fights
  readonly muster: Muster
  readonly byHand: ByHand
  /** Items on the map: what things hold, taken and dropped (loot.ts). */
  readonly loot: Loot
  readonly chat: Chat
  readonly chatLog: ChatLog
  readonly improvised: ImprovisedActions
  readonly heights: Heights
  readonly travel: Travel
  readonly steps: Steps
  readonly leaps: Leaps
  readonly mounts: Mounts
  readonly vision: Vision
  readonly templates: Templates
  readonly resets: Resets
  readonly prompts: Prompts
  readonly #startedAt: number
  /** Every round before this one has been ended. */
  #roundsEnded = 0
  /** Each world's game time (clocks.ts). */
  readonly clocks: Clocks
  /** How each party and solo character travels (groups.ts). */
  readonly groups: Groups
  /** The party's tokens on maps travelers cross (riding.ts). */
  readonly riding: Riding
  /** Each world's documents, where its Group actors are kept. */
  readonly documents: DocumentStore
  readonly #presence: Presence
  readonly #journeys: Journeys
  readonly #zones: Zones

  constructor(options: WorldOptions) {
    this.#options = options
    this.#startedAt = options.now()
    const kept = options.kept ?? NOTHING_KEPT
    const { system, rng, now } = options
    // Each service is handed what it needs of the others, asked for as it is used, so they may be made in any order.
    // What a player is sent passes through what their character sees (vision.ts).
    const send = (playerId: string, message: ServerMessage): void => {
      const passed = this.vision.pass(playerId, message)
      if (passed) this.away.deliver(playerId, passed)
    }
    const players = (): IterableIterator<Player> => this.seats.players()
    const player = (id: string): Player | undefined => this.seats.player(id)
    const others = (place: Place, at: Vec, except: unknown): number => this.#presence.others(place, at, except)
    const placesOf = (state: unknown, place: Place): number => this.#presence.placesOf(state, place)
    const placeAt = (world: string, scene: string, level: number): Place | undefined => this.scenes.placeAt(world, scene, level)
    const sendPace = (each: Player): void => this.#journeys.sendPace(each)
    const sendZone = (playerId: string): void => this.sendZone(playerId)
    const log = (each: Player, line: Logged): void => this.messages.log(each, line)
    const tellOthers = (each: Player, message: ServerMessage, also: string | null = null): void => this.messages.tellOthers(each, message, also)
    this.#presence = new Presence({ system, players, player, creatures: () => this.creatures, settings: place => this.scenes.settingsOn(place) })
    this.#journeys = new Journeys({
      system, rng, players, groups: () => this.groups, creatures: () => this.creatures, heights: () => this.heights, fights: () => this.fights,
      mounts: () => this.mounts, befall: (fighter, lines) => this.#befall(fighter, lines),
    })
    this.#zones = new Zones({
      seats: () => this.seats, creatures: () => this.creatures, fights: () => this.fights, scenes: () => this.scenes, vision: () => this.vision,
      away: () => this.away, muster: () => this.muster, events: () => this.events, areas: () => this.areas, improvised: () => this.improvised,
      templates: () => this.templates, groups: () => this.groups, riding: () => this.riding, placesOf, sendPace,
      shown: each => this.zoneShown(each),
    })
    this.seats = new Seats({
      system, roles: options.roles, now, others, placesOf, sendZone,
      scenes: () => this.scenes, messages: () => this.messages, away: () => this.away, creatures: () => this.creatures,
      fights: () => this.fights, heights: () => this.heights, improvised: () => this.improvised,
    }, kept.characters)
    this.messages = new Messages({ players, player, deliver: send }, kept.log)
    this.away = new Away({ player, creatures: () => this.creatures, send: options.send, sendPace })
    this.creatures = new Creatures({
      system, rng, now, send, players, player, placeAt,
      settings: place => this.scenes.settingsOn(place),
      tellPlace: (place, message, except) => {
        this.messages.tellPlace(place, shownMove(place.map, message), except)
        // Whoever rides a creature goes where it goes (mounts.ts).
        this.mounts.carried(message, except)
      },
      occupants: others,
      places: placesOf,
      stepped: (id, place, from) => this.fights.stepped(id, place, from),
      onTurns: fighter => this.fights.combat.turns.holds(fighter),
      turnStep: (fighter, way, to, onTheSpot) => this.fights.combat.turnStep(fighter, way, to, onTheSpot),
      events: () => this.events,
      leaps: () => this.leaps,
    }, kept.creatures)
    this.areas = new Areas({
      players, scenes: () => this.scenes, events: () => this.events,
      bodies: () => this.#presence.bodies(),
      onTurns: id => {
        const fighter = this.seats.player(id) ?? this.creatures.fighters().find(each => each.id === id)
        return fighter !== undefined && this.fights.combat.turns.holds(fighter)
      },
      hazard: (id, hazard, at) => {
        const fighter = this.seats.player(id) ?? this.creatures.fighters().find(each => each.id === id)
        if (fighter) this.#befall(fighter, system.environment.hazard(fighter.state, hazard, at, rng))
      },
    }, kept.exposed)
    this.events = new Events({
      system, rng, player, log,
      holder: id => this.creatures.holder(id) ?? this.areas.holder(id),
      deed: (holder, deed, by) => {
        // A region or a scene tells what it says or does, as a narrator; it does nothing else.
        if (!this.creatures.holder(holder.id)) {
          if (deed.do !== 'say' && deed.do !== 'emote') return
          const text = deed.do === 'say' ? `"${deed.text}"` : deed.text
          return this.messages.tellPlace(holder.place, { t: 'log', id: holder.id, name: `${holder.name ?? 'Someone'}:`, text })
        }
        if (deed.do !== 'fight') return this.creatures.deed(holder, deed, by)
        // Starting a fight, it turns hostile, as a creature that attacks the party does.
        if (!by?.body || by.place !== holder.place) return
        this.creatures.turn(holder.id, 'hostile')
        const started = this.fights.encounters.fight(holder.place, [holder.id, by.id])
        if (started) this.fights.combat.turns.begin(started)
      },
      fighting: place => this.fights.encounters.on(place) !== null,
      flagsChanged: () => {
        this.#zones.eventsChanged = true
        for (const each of this.#zones.directors()) this.#zones.sendFlags(each)
      },
      directing: world => this.#zones.directors().some(each => directs(each.reach.get(world) ?? 'player')),
      changed: () => (this.#zones.eventsChanged = true),
      told: (holder, text) => this.messages.tellPlace(holder.place, { t: 'log', id: holder.id, name: 'Game Master:', text }),
      save: (each, ability, dc) => {
        const saved = system.environment.save(each.state, ability, dc, rng)
        this.#befall(this.fights.fighterOf(each), [{ text: `makes a ${ability} save${saved.success ? '' : ', and fails'}.`, rolls: saved.rolls }])
        return saved.success
      },
      harm: (each, formula, type) => this.#befall(this.fights.fighterOf(each), [system.environment.harm(each.state, formula, type, rng)]),
      condition: (each, status, on) => this.#befall(this.fights.fighterOf(each), system.actions.setStatus(each.state, status, on)),
      effect: (place, effect, at) => this.messages.tellPlace(place, { t: 'effect', effect, ...at }),
      sound: (place, sound, at) => this.messages.tellPlace(place, { t: 'sound', sound, ...at }),
      become: (holder, tile) => this.fights.things.change(holder.place, holder.id.slice(holder.id.lastIndexOf('/') + 1), tile),
    }, kept.events)
    const forGm = (id: string, text: string): void => {
      const asking = this.seats.player(id)
      if (asking) this.improvised.ask(asking, text)
    }
    this.fights = new Fights({
      system, rng, now, send, players, player, log, sendPace, forGm, rested: each => this.mounts.rested(each),
      creatures: this.creatures,
      tellPlace: (place, message) => this.messages.tellPlace(place, message),
      shift: (place, id, to) => this.mounts.shoved(id, () => this.steps.shift(place, id, to, true, true)),
      riders: () => this.mounts.settle(),
      setting: (place, key) => this.scenes.settingsOn(place)[key] ?? '',
      settings: place => this.scenes.settingsOn(place),
      sees: (place, viewer, target) => this.vision.seesFrom(place, viewer, target),
      used: (place, thing, interaction, by) => {
        const holder = this.areas.holder(thingHolderId(place.map, thing))
        const named = (trigger: EventTrigger): boolean => trigger.on === 'used' && (trigger.interaction ?? interaction) === interaction
        return holder !== null && this.events.fire(holder, 'used', this.seats.player(by.id) ?? null, named) > 0
      },
      playedBy: each => this.away.playedBy(each),
      turnStarted: fighter => {
        this.areas.turnStarts(fighter.id)
        this.creatures.turnStarts(fighter.id)
      },
      time: world => this.clocks.time(world),
      resolve: (fighter, run, done) => this.prompts.resolve(fighter, run, done),
      asking: fighter => this.prompts.waiting(fighter),
      templatePoint: (playerId, place) => templatePoint(this.templates.newestOf(playerId, place)),
      influenced: (fighter, urged) => {
        // Its events decide what comes of an urging (owner, 2026-11-27); with none, a success waits for a Game Master to say.
        const holder = this.creatures.holder(urged.id)
        if (holder && this.events.fire(holder, 'influenced', this.seats.player(fighter.id) ?? null, trigger => urgedBy(trigger, urged))) return
        const how = urged.way.toLowerCase()
        if (urged.success) forGm(fighter.id, `${urged.name} is urged with ${how} (${urged.total}) and does as urged: what it does is yours to say.`)
      },
    })
    const paceOf = (fighter: Fighter): void => {
      const each = this.seats.player(fighter.id)
      if (each) this.#journeys.sendPace(each)
      else this.creatures.driving.sendPaceOf(fighter.id)
    }
    this.muster = new Muster({ fights: () => this.fights, players, send, paceOf })
    this.byHand = new ByHand({ system, fights: () => this.fights, player, send, paceOf })
    this.loot = new Loot({
      system, things: this.fights.things, present: place => this.fights.present(place), send,
      locked: (place, thing) => this.events.flags.selfFlag(thingHolderId(place.map, thing), 'locked'),
      carry: (fighter, item, count, said) => this.byHand.carry(fighter, item, count, said),
      offer: place => this.fights.present(place).forEach(each => this.fights.verbs.send(each.fighter)),
    })
    this.fights.things.loot = this.loot
    this.chatLog = new ChatLog({ players, deliver: send }, kept.chat ?? [])
    this.chat = new Chat({
      now, rng, send, tellOthers, players, creatures: this.creatures, chatLog: () => this.chatLog, spoke: each => this.fights.spoke(each),
      rollData: each => {
        const speaking = this.fights.fighterOf(each)
        return speaking ? system.actions.rollData(speaking.state) : {}
      },
      act: (each, text) => this.improvised.act(each, text),
    })
    this.improvised = new ImprovisedActions({
      send, players, mayTalk: each => this.chat.mayTalk(each),
      attempt: (id, check) => {
        const trying = this.seats.player(id)
        return trying?.body ? system.actions.attempt(trying.state, check, rng) : null
      },
    })
    this.mounts = new Mounts({
      system, rng, now, send, player, players, others, placesOf, tellOthers, log, sendPace,
      creatures: this.creatures, turns: this.fights.combat.turns,
      land: each => this.heights.land(each),
      selectedOf: each => this.fights.verbs.selectedOf(each),
      time: world => this.clocks.time(world),
      crossing: each => this.#journeys.journeyMs(each) !== null,
      ridden: () => this.groups.refresh(),
    })
    this.leaps = new Leaps({
      system, rng, now, others, placesOf, send, turns: this.fights.combat.turns,
      settings: place => this.scenes.settingsOn(place),
      selectedOf: fighter => this.fights.verbs.selectedOf(fighter),
      log: (fighter, line) => this.fights.log(fighter, line),
      settle: () => this.fights.settle(),
      stepped: (id, place, from) => this.fights.stepped(id, place, from),
      moverOf: id => this.creatures.moverOf(id),
    })
    this.fights.combat.turns.leaps = this.leaps
    this.fights.combat.turns.riding = this.mounts
    this.heights = new Heights({
      system, rng, log, send, tellOthers,
      settle: () => this.fights.settle(),
      levelBeside: (place, by) => placeAt(place.map.world, place.map.id, place.map.level + by),
      moveTo: (each, place, at, elevation) => this.travel.moveTo(each, place, at, elevation),
      selectedOf: each => this.fights.verbs.selectedOf(each),
      turnLeft: (each, way) => (this.fights.combat.turns.holds(each) ? this.fights.combat.turns.movement.left(each, way) ?? 0 : null),
      journey: each => this.#journeys.journey(each),
      jumps: each => {
        const fighter = this.fights.fighterOf(each)
        return fighter && each.body ? this.leaps.reach(fighter, each.place) : null
      },
    })
    this.travel = new Travel({
      grid: system.grid, creatures: this.creatures, placeAt, others, placesOf, send, log, tellOthers, sendZone,
      placeFor: (each, world, scene, level) => this.scenes.placeFor(each, world, scene, level),
      scene: (world, scene) => this.scenes.scene(world, scene),
      land: each => this.heights.land(each),
      carried: (each, world) => { if (each.character) options.carried?.(each.character.id, world) },
    })
    this.riding = new Riding({
      groups: () => this.groups, players, send, tellOthers, traveling: each => this.#journeys.journeyMs(each) !== null,
      followed: each => this.mounts.follow(each), reshow: id => this.creatures.reshow(id),
    })
    this.steps = new Steps({
      system, now, send, player, others, placesOf, sendPace, tellOthers, journeyMs: (each, into) => this.#journeys.journeyMs(each, into), riding: this.riding,
      journeyed: (each, ms) => this.#journeys.journeyed(each, ms),
      creatures: this.creatures, fights: this.fights, heights: this.heights, travel: this.travel, leaps: this.leaps, mounts: this.mounts,
    })
    this.scenes = new Scenes({
      content: options.content, system, players, others, placesOf, sendZone,
      settings: world => options.settings?.(world) ?? {},
      creatures: () => this.creatures, fights: () => this.fights, heights: () => this.heights,
      letGo: each => this.away.letGo(each),
    }, kept.things)
    this.prompts = new Prompts({
      system, rng, now, send,
      fighters: () => this.#presence.fighters(),
      askerOf: fighter => {
        const each = this.seats.player(fighter.id)
        return each && !each.away ? each.id : null
      },
      modeOf: (fighter, choice) => this.seats.player(fighter.id)?.choices[choice] ?? null,
      isCharacter: fighter => this.seats.player(fighter.id) !== undefined,
      placeOf: fighter => (this.seats.player(fighter.id) ?? this.creatures.fighting(fighter.id))?.place ?? null,
      timeOf: place => Number(this.scenes.settingsOn(place)[SETTING.reactionTime] ?? 0) * 1000,
      nameOf: fighter => this.seats.player(fighter.id)?.character?.name ?? this.creatures.fighting(fighter.id)?.name ?? 'someone',
    })
    this.resets = new Resets({
      grid: system.grid, scenes: () => this.scenes, creatures: () => this.creatures, fights: () => this.fights, events: () => this.events,
      players, sendZone,
    })
    this.templates = new Templates({
      tellLevel: (place, message) => this.messages.tellPlace(place, message),
      tell: (each, message) => this.away.deliver(each.id, message),
      onScene: (world, scene) => [...this.seats.players()].filter(each => each.place.map.world === world && each.place.map.id === scene),
    }, kept.templates)
    this.vision = new Vision({
      system, players, player,
      onLevel: place => this.#presence.onLevel(place),
      followers: each => this.creatures.followers.followersOf(each).map(follower => follower.id),
      deliver: (playerId, message) => this.away.deliver(playerId, message),
      shown: each => this.fights.show(each),
    }, kept.explored)
    this.clocks = new Clocks({
      system, rng, players,
      fightersIn: world => this.#presence.fighters().filter(each => this.#presence.placeOf(each)?.map.world === world),
      befall: (fighter, lines) => this.#befall(fighter, lines),
      rested: each => this.mounts.rested(each),
      hazards: (world, rounds) => this.areas.passTime(rounds, world),
      settle: () => this.fights.settle(),
      roadLeft: each => (this.#journeys.journeyMs(each) === null ? null : Math.max(0, (each.step.endsAt - this.#options.now()) / 1000) || null),
      hasten: (world, seconds) => {
        for (const each of this.seats.players()) if (each.place.map.world === world) each.step = { ...each.step, endsAt: each.step.endsAt - seconds * 1000 }
      },
    }, kept.times)
    this.documents = options.documents ?? new MemoryDocuments()
    this.groups = new Groups({
      system, players, documents: this.documents, worlds: () => options.content.worlds.keys(),
      deliver: (playerId, message) => this.away.deliver(playerId, message),
      rides: each => this.mounts.readiness(each),
      mountName: each => (each.mount ? this.creatures.get(each.mount)?.def.name ?? null : null),
    })
    this.scenes.build()
    this.fights.restore(kept, placeAt)
    if (options.character) this.seats.seatAll(options.character, kept.characters)
    this.improvised.restore(kept.improvised ?? [], placeAt)
    this.fights.settle()
    // A fight with none of its characters' players to wait for goes on.
    this.fights.combat.goOnIfAllBack()
  }

  /** A world's game time, in seconds, as Foundry's world time (clocks.ts). */
  time(world: string): number {
    return this.clocks.time(world)
  }

  /** The round the world's clock is in. Rounds are counted from when the world began. */
  round(): number {
    return Math.floor((this.#options.now() - this.#startedAt) / (this.#options.system.roundSeconds * 1000))
  }

  /**
   * Runs what a player or the clock set going with the players' choices made as each said (prompts.ts): outside a verb, nobody
   * is asked, so a choice is made only where its player said to make it every time.
   */
  decided<T>(run: () => T): T {
    const fighters = this.#presence.fighters()
    return this.#options.system.actions.deciding((state, choice) => this.prompts.quietly(fighters.find(each => each.state === state), choice), run)
  }

  /** Ends every round the clock has passed since the last call, for everyone here. Call it more often than a round lasts. */
  tick(): void {
    this.decided(() => this.#tick())
  }

  #tick(): void {
    const round = this.round()
    const here = !this.empty()
    if (!here) this.#roundsEnded = round
    for (; this.#roundsEnded < round; this.#roundsEnded++) {
      this.clocks.endRound()
      this.fights.endRound()
      this.#journeys.travelChanged()
      this.events.endRound()
      this.creatures.endRound()
      this.areas.endRound()
    }
    if (!here) return
    this.creatures.tick(this.#options.now())
    this.areas.tick()
    this.fights.tick(this.#options.now())
    this.prompts.tick(this.#options.now())
    this.vision.tick()
    const directors = this.#zones.directors()
    this.events.unattended()
    if (!this.#zones.eventsChanged) return
    this.#zones.eventsChanged = false
    for (const each of directors) this.#zones.sendEvents(each)
  }

  /**
   * Brings a player into the world as they ask, where they may be and in their role in each world (Seats.connect): their
   * id, or null when they may not come in that way. With no reach said, a platform admin who comes in as a Game Master is
   * one in every world; anyone else plays everywhere as a Player. `copy` is the copy of instanced scenes they play in,
   * `party` the party they play with.
   */
  connect(
    who: Who, entry: Entry, playing: Playing | null = null, reach?: ReadonlyMap<string, Role>, copy: Player['copy'] = null,
    party: Player['party'] = null,
  ): string | null {
    const everywhere = (role: Role): Map<string, Role> => new Map([...this.#options.content.worlds.keys()].map(world => [world, role]))
    return this.seats.connect(who, entry, playing, reach ?? everywhere(entry.mode === 'gm' && who.admin ? 'gamemaster' : 'player'), copy, party)
  }

  /** A player leaves, their character staying on its map with them away (Seats.disconnect). */
  disconnect(playerId: string): void {
    this.seats.disconnect(playerId)
  }

  /**
   * A world's Actors were changed through its documents: each character in play reads its Actor again where that changed
   * (WorldOptions.character), as Foundry's sheet edits reach the token, and everyone is told again how they travel.
   */
  actorsChanged(): void {
    const character = this.#options.character
    for (const player of character ? this.seats.players() : []) {
      const found = player.character && player.body ? character!(player.character.id) : null
      if (found?.actor === undefined) continue
      player.state = this.#options.system.characters.fromActor(player.state, found.actor)
      this.fights.settle()
      this.fights.verbs.send(player)
      this.#journeys.sendPace(player)
    }
    this.#journeys.travelChanged()
  }

  /** A character leaves the table for good, as its player deletes it (Seats.remove). */
  remove(character: string): void {
    this.seats.remove(character)
    this.groups.remove(character)
  }

  /** A character comes to the table from another of its world, as that one kept it (Seats.admit). */
  admit(character: string, kept: KeptCharacter): void {
    this.seats.admit(character, kept)
  }

  /** Whether a character's player is here now, playing it. */
  playing(character: string): boolean {
    return this.seats.playing(character)
  }

  /** Whether nobody is connected: every character here is one whose player is away. */
  empty(): boolean {
    return this.seats.empty()
  }

  /** Whether anyone at the table, connected or away, is on a scene. */
  onScene(world: string, scene: string): boolean {
    return [...this.seats.players()].some(player => player.place.map.world === world && baseScene(player.place.map.id) === scene)
  }

  /** Whether the member is here and directs the scenes of a world, by their role there. */
  directsIn(userId: string, world: string): boolean {
    return [...this.seats.players()].some(each => !each.away && each.who.userId === userId && directs(each.reach.get(world) ?? 'player'))
  }

  /** Whether a creature, by its id, follows the character of a member connected now. */
  leads(userId: string, id: string): boolean {
    return this.seats.leads(userId, id)
  }

  /** Puts a changed or new scene in the world, keeping what play made of it (Scenes.replaceMap). */
  replaceMap(map: GameMap): void {
    this.scenes.replaceMap(map)
  }

  /** A world was made, or where one lies changed: the exits are worked out again (Scenes.worldsChanged). */
  worldsChanged(): void {
    this.scenes.worldsChanged()
  }

  /** What its table keeps of play now (kept.ts). It changes nothing, so it may be asked as often as wanted. */
  keep(): TableKept {
    return {
      characters: this.seats.keep(), creatures: this.creatures.keep(), things: this.scenes.keepThings(), log: this.messages.lines(),
      ...this.fights.keep(), improvised: this.improvised.keep(), chat: this.chatLog.keep(), events: this.events.keep(), explored: this.vision.keep(),
      exposed: this.areas.keep(), times: this.clocks.keep(), templates: this.templates.keep(),
    }
  }

  sendZone(playerId: string): void {
    this.#zones.sendZone(playerId)
  }

  /** What else a player is shown as their zone is sent: nothing here, and what a game adds (PlayTable's playlists playing). */
  protected zoneShown(_player: Player): void {}

  /** Where a creature stands and faces, by its id, for whoever needs to check. */
  creatureAt(id: string): (Vec & { facing: Facing }) | null {
    return this.creatures.at(id)
  }

  /** How high a player's character is above its level's floor, and which level it is on, for whoever needs to check. */
  heightOf(playerId: string): number {
    return this.seats.player(playerId)?.body?.elevation ?? 0
  }
  levelOf(playerId: string): number | null {
    return this.seats.player(playerId)?.place.map.level ?? null
  }

  /** How high a creature is above its level's floor. */
  creatureHeight(id: string): number {
    return this.creatures.heightOf(id)
  }

  /** Where a player's character stands and faces, for whoever needs to check. */
  at(playerId: string): (Vec & { facing: Facing }) | null {
    const body = this.seats.player(playerId)?.body
    return body ? { ...body.at, facing: body.facing } : null
  }

  /** What the world did to a character or a creature (a region's hazard, an event's step), told in the game log, and what follows from it. */
  #befall(fighter: Fighter | null, lines: readonly Logged[]): void {
    if (!fighter || !lines.length) return
    for (const line of lines) this.fights.log(fighter, line)
    this.fights.settle()
    this.fights.verbs.send(fighter)
    const player = this.seats.player(fighter.id)
    if (player) this.#journeys.sendPace(player)
    else this.creatures.driving.sendPaceOf(fighter.id)
  }
}
