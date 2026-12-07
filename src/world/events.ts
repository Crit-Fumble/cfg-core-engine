/**
 * Events, for the world (models/events.ts; owner, 2026-11-26): runs what a holder's events say,
 * as RPG Maker runs its event pages. The page in force is the highest whose conditions all hold. Set
 * off, a page's commands run in order: a deed is the holder's to do (creatures.ts), a branch takes its
 * first list or its second as its conditions hold or the check the one who set it off makes succeeds,
 * a flag, a self flag or a variable is set, and a wait holds the run for some rounds of the world's
 * clock. It is deterministic but for the checks, which are the game system's and go in the game log.
 *
 * Every run is bounded: it does so many commands, then goes on as the next round ends. Flags and
 * variables are its world's (owner, 2026-11-29), and each holder's self flags its own (a copy's holders their own), all kept with
 * play (kept.ts);
 * a run waiting its rounds lasts while the table is open.
 *
 * The Game Master has the final say while playing (owner, 2026-11-26). A run that asks them waits as a
 * call until one who directs a scene picks a choice, lets it go on, or stops it, telling what happens
 * if they like; with none here it does what it does alone, or waits for one. An event that is the
 * Game Master's call waits for their go each time it is set off while one is here, and runs by itself
 * while none is: those waiting go on as the last of them leaves. They may also run an event now, hold
 * one (it is not set off, and its runs wait), and reset a holder's, its self flags and runs gone.
 */
import { randomUUID } from 'node:crypto'
import type { Disposition } from '../types/disposition.ts'
import type { SoundId } from '../types/sounds.ts'
import type { Rng } from '../types/dice.ts'
import { directs } from '../utils/roles.ts'
import type {
  CallAnswer, CallView, Comparison, EventCommand, EventCondition, EventControl, EventPage, EventTrigger, GameEvent, GmChoice, HolderEvents, KeptEvents,
  VisualEffect,
} from '../types/events.ts'
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import { roleIn, type Place, type Player } from './places.ts'

/** The most commands a run does before it waits for the next round to go on. */
export const MOST_STEPS = 50

/**
 * One holding events, as a run knows it: its id, its events, the map it is on, its name, for what it
 * tells as a narrator, and for a thing, a region or a scene, which it is.
 */
export type Holder = {
  id: string; events: readonly GameEvent[]; place: Place; name?: string; kind?: 'thing' | 'region' | 'scene'
  /** Where it is, a point in squares from the map's north-west corner; none for a scene. */
  at?: { x: number; y: number }
}

/** The commands a holder does itself, as its kind can (a creature speaks, walks, turns, fights). */
export type Deed =
  | { do: 'say' | 'emote' | 'ask'; text: string }
  | { do: 'approach' | 'flee' | 'go-home' | 'face' | 'fight' }
  | { do: 'disposition'; to: Disposition }

export type EventsHost = {
  system: GameSystem
  rng: Rng
  /** A holder by its id, as it is now; null for one gone. */
  holder(id: string): Holder | null
  player(id: string): Player | undefined
  /** A holder does a deed, toward the player whose character set the run off, if one did. */
  deed(holder: Holder, deed: Deed, by: Player | null): void
  /** Whether a fight is on on a map. */
  fighting(place: Place): boolean
  /** Puts a line in the game log about a player's character, with the rolls it made. */
  log(player: Player, line: Logged): void
  /** A world's flags or variables changed. */
  flagsChanged(): void
  /** Whether anyone who directs a world is here to answer a call of its. */
  directing(world: string): boolean
  /** What one who directs a scene watches of the events changed: a run began, waits or ended, a call came or went, an event was held. */
  changed(): void
  /** Tells, on a holder's map, what the Game Master says happens as they answer a call. */
  told(holder: Holder, text: string): void
  /** The one who set a run off makes a saving throw by the game system's rules, its rolls in the game log: whether it succeeds. */
  save(player: Player, ability: string, dc: number): boolean
  /** It takes damage of a type, rolled from a formula, by the game system's rules; or a condition is given it, or ended. */
  harm(player: Player, formula: string, type: string): void
  condition(player: Player, status: string, on: boolean): void
  /** Plays a visual effect for a moment at a point of a map, for everyone there who sees it. */
  effect(place: Place, effect: VisualEffect, at: { x: number; y: number }): void
  /** Plays a sound at a point of a map, for everyone there to hear. */
  sound(place: Place, sound: SoundId, at: { x: number; y: number }): void
  /** A thing that holds events becomes another tile, or with null is removed, for everyone on its map. */
  become(holder: Holder, tile: string | null): void
}

/** A list of commands being run, and the next to do in it. */
type Frame = { commands: readonly EventCommand[]; at: number }
/** A run of a page: its holder and its event, by id, the player who set it off, by id, the lists it is inside, and the round it waits for. */
type Run = { holder: string; event: string; by: string | null; frames: Frame[]; until: number }
/**
 * A run waiting for the Game Master's call: what it asks, its choices (null for an event that waits only
 * for their go), and what it does alone, with nobody to ask (null to wait for one).
 */
type Call = { run: Run; text: string; choices: readonly GmChoice[] | null; alone: readonly EventCommand[] | null }

const keyOf = (holder: string, event: string): string => `${holder} ${event}`

const compare = (left: number, how: Comparison, right: number): boolean =>
  how === '=' ? left === right : how === '!=' ? left !== right : how === '<' ? left < right
    : how === '<=' ? left <= right : how === '>' ? left > right : left >= right

const isDeed = (command: EventCommand): command is Deed =>
  ['say', 'emote', 'ask', 'approach', 'flee', 'go-home', 'face', 'fight', 'disposition'].includes(command.do)

export class Events {
  readonly #host: EventsHost
  /** Each world's flags and variables, by the world's id, then the name. */
  readonly #flags: Map<string, Map<string, boolean>>
  readonly #variables: Map<string, Map<string, number>>
  readonly #self: Map<string, Set<string>>
  /** Runs waiting for a round, in the order they began. */
  #waiting: Run[] = []
  /** Rounds ended since the world was made. */
  #round = 0
  /** For each holder's event, by `holder event`, the page last in force, so an autorun page runs once each time it comes into force. */
  readonly #inForce = new Map<string, number>()
  /** Runs waiting for the Game Master's call, by the call's id, in the order they came. */
  readonly #calls = new Map<string, Call>()
  /** The events held by one who directs a scene, by `holder event`, kept with the table until let go or reset. */
  readonly #held: Set<string>

  constructor(host: EventsHost, kept?: KeptEvents) {
    this.#host = host
    this.#flags = new Map(Object.entries(kept?.flags ?? {}).map(([world, flags]) => [world, new Map(Object.entries(flags))]))
    this.#variables = new Map(Object.entries(kept?.variables ?? {}).map(([world, values]) => [world, new Map(Object.entries(values))]))
    this.#self = new Map(Object.entries(kept?.self ?? {}).map(([id, flags]) => [id, new Set(flags)]))
    this.#held = new Set(kept?.held ?? [])
  }

  /** The page of an event in force for a holder now: the highest whose conditions all hold; null for none. */
  pageOf(holder: Holder, event: GameEvent): EventPage | null {
    for (let index = event.pages.length - 1; index >= 0; index--) {
      const page = event.pages[index]!
      if (this.#hold(holder, page.conditions)) return page
    }
    return null
  }

  /** Sets off each of a holder's events whose page in force has a trigger of this kind that `matches` it. */
  fire(holder: Holder, on: EventTrigger['on'], by: Player | null, matches: (trigger: EventTrigger) => boolean = () => true): number {
    let ran = 0
    for (const event of holder.events) {
      const page = this.pageOf(holder, event)
      if (page && page.trigger.on === on && matches(page.trigger) && ++ran) this.run(holder, event, page, by)
    }
    return ran
  }

  /** Runs each autorun page that has come into force for a holder since it last looked. */
  autorun(holder: Holder): void {
    for (const event of holder.events) {
      const page = this.pageOf(holder, event)
      const key = keyOf(holder.id, event.id)
      if (this.#held.has(key)) continue
      const index = page ? event.pages.indexOf(page) : -1
      if (this.#inForce.get(key) === index) continue
      this.#inForce.set(key, index)
      if (page?.trigger.on === 'autorun') this.run(holder, event, page, null)
    }
  }

  /**
   * Runs a page of a holder's event, set off by a player or by nobody, unless the event is held; one
   * that is the Game Master's call waits for their go while one is here.
   */
  run(holder: Holder, event: GameEvent, page: EventPage, by: Player | null): void {
    if (this.#held.has(keyOf(holder.id, event.id))) return
    const run: Run = { holder: holder.id, event: event.id, by: by?.id ?? null, frames: [{ commands: page.commands, at: 0 }], until: 0 }
    if (event.call && this.#host.directing(holder.place.map.world)) {
      return this.#ask(run, { text: `${event.name} waits for your go.`, choices: null, alone: null })
    }
    this.#go(run)
  }

  /** A round of the world's clock ended: runs waiting for it go on, but those of a held event. */
  endRound(): void {
    this.#round += 1
    const due = this.#waiting.filter(run => run.until <= this.#round && !this.#held.has(keyOf(run.holder, run.event)))
    this.#waiting = this.#waiting.filter(run => !due.includes(run))
    for (const run of due) this.#go(run)
    this.#host.changed()
  }

  /** A holder is gone: its runs and its calls stop. Its self flags stay, should it come back. */
  forget(id: string): void {
    this.#waiting = this.#waiting.filter(run => run.holder !== id)
    for (const [callId, call] of this.#calls) if (call.run.holder === id) this.#calls.delete(callId)
    this.#host.changed()
  }

  /** The calls of a world waiting for one who directs it, oldest first. */
  calls(world: string): CallView[] {
    return [...this.#calls].filter(([, { run }]) => this.#host.holder(run.holder)?.place.map.world === world).map(([id, { run, text, choices }]) => ({
      id, holder: this.#host.holder(run.holder)?.name ?? 'Something', text, choices: (choices ?? []).map(choice => choice.label),
      by: run.by === null ? null : (this.#host.player(run.by)?.character?.name ?? null),
    }))
  }

  /**
   * One who directs a scene answers a call: a choice's steps are done, then the rest, or the run goes on
   * or stops; what they write is told first. Returns why not, or null.
   */
  answer(by: Player, id: string, answer: CallAnswer, text?: string): string | null {
    const call = this.#calls.get(id)
    const holder = call ? this.#host.holder(call.run.holder) : null
    if (!call || !holder) return 'That call was answered already.'
    if (!directs(roleIn(by, holder.place.map.world))) return 'Only one who directs its world answers a call.'
    const choice = typeof answer === 'number' ? call.choices?.[answer] : undefined
    if (typeof answer === 'number' && !choice) return 'It has no such choice.'
    this.#calls.delete(id)
    if (text) this.#host.told(holder, text)
    if (choice) call.run.frames.push({ commands: choice.then, at: 0 })
    if (answer === 'stop') this.#host.changed()
    else this.#go(call.run)
    return null
  }

  /** Whether anyone who directs the world of a run's holder is here. */
  #directed(run: Run): boolean {
    const world = this.#host.holder(run.holder)?.place.map.world
    return world !== undefined && this.#host.directing(world)
  }

  /** Nobody who directs its world is here: each event of it waiting for their go runs, and each run that may do so alone does. */
  unattended(): void {
    for (const [id, call] of this.#calls) {
      if (this.#directed(call.run) || (call.choices && !call.alone)) continue
      this.#calls.delete(id)
      if (call.alone) call.run.frames.push({ commands: call.alone, at: 0 })
      this.#go(call.run)
    }
  }

  /**
   * One who directs a scene runs a holder's event now, whatever set it off, holds it or lets it go on;
   * or resets the holder's events: its self flags are forgotten, its runs and calls stop, and its held
   * events and autorun pages are as they were at first. Returns why not, or null.
   */
  control(by: Player, holder: Holder, eventId: string | null, what: EventControl): string | null {
    if (!directs(roleIn(by, holder.place.map.world))) return 'Only one who directs its world runs, holds or resets its events.'
    if (what === 'reset') {
      this.#self.delete(holder.id)
      this.#waiting = this.#waiting.filter(run => run.holder !== holder.id)
      for (const [id, call] of this.#calls) if (call.run.holder === holder.id) this.#calls.delete(id)
      for (const event of holder.events) {
        this.#held.delete(keyOf(holder.id, event.id))
        this.#inForce.delete(keyOf(holder.id, event.id))
      }
      this.#host.changed()
      return null
    }
    const event = holder.events.find(each => each.id === eventId)
    if (!event) return 'It has no such event.'
    const key = keyOf(holder.id, event.id)
    if (what === 'run') {
      const page = this.pageOf(holder, event)
      if (!page) return `No page of ${event.name} is in force.`
      this.#go({ holder: holder.id, event: event.id, by: null, frames: [{ commands: page.commands, at: 0 }], until: 0 })
      return null
    }
    if (what === 'hold') this.#held.add(key)
    else this.#held.delete(key)
    this.#host.changed()
    return null
  }

  /** Whether a holder's self flag is set, as a page's condition reads it. */
  selfFlag(id: string, flag: string): boolean {
    return this.#self.get(id)?.has(flag) ?? false
  }

  /** A creature, a region or a scene, by its id, as its events know it; null for one gone. */
  holderOf(id: string): Holder | null {
    return this.#host.holder(id)
  }

  /** How the events of these holders stand, for one who directs a scene to watch: those with none are left out. */
  view(holders: readonly Holder[]): HolderEvents[] {
    const calls = [...this.#calls.values()].map(call => call.run)
    const count = (runs: readonly Run[], holder: string, event: string): number => runs.filter(run => run.holder === holder && run.event === event).length
    return holders.filter(holder => holder.events.length).map(holder => ({
      id: holder.id, name: holder.name ?? holder.id, kind: holder.kind ?? 'creature',
      events: holder.events.map(event => {
        const page = this.pageOf(holder, event)
        return {
          id: event.id, name: event.name, page: page ? event.pages.indexOf(page) + 1 : null, held: this.#held.has(keyOf(holder.id, event.id)),
          waiting: count(this.#waiting, holder.id, event.id), calls: count(calls, holder.id, event.id), call: event.call ?? false,
        }
      }),
    }))
  }

  /** What its table keeps of its events. */
  keep(): KeptEvents {
    return {
      flags: byWorld(this.#flags), variables: byWorld(this.#variables),
      self: Object.fromEntries([...this.#self].filter(([, flags]) => flags.size).map(([id, flags]) => [id, [...flags].sort()])),
      ...(this.#held.size ? { held: [...this.#held].sort() } : {}),
    }
  }

  /** Sets a flag of a world's on or off, or with null forgets it, as one who directs it does in Flags & Variables. */
  setFlag(world: string, name: string, on: boolean | null): void {
    const flags = this.#flags.get(world) ?? new Map<string, boolean>()
    if (on === null) flags.delete(name)
    else flags.set(name, on)
    this.#flags.set(world, flags)
    this.#host.flagsChanged()
  }

  /** Sets a variable of a world's, or with null forgets it. */
  setVariable(world: string, name: string, value: number | null): void {
    const values = this.#variables.get(world) ?? new Map<string, number>()
    if (value === null) values.delete(name)
    else values.set(name, value)
    this.#variables.set(world, values)
    this.#host.flagsChanged()
  }

  /** A world's flag, and a variable, for whoever needs to check. */
  flag(world: string, name: string): boolean {
    return this.#flags.get(world)?.get(name) ?? false
  }
  variable(world: string, name: string): number {
    return this.#variables.get(world)?.get(name) ?? 0
  }

  /** A world's flags and variables, as Flags & Variables shows them. */
  flagsOf(world: string): { flags: Record<string, boolean>; variables: Record<string, number> } {
    return { flags: Object.fromEntries(this.#flags.get(world) ?? []), variables: Object.fromEntries(this.#variables.get(world) ?? []) }
  }

  /** Forgets a world's flags and variables, as its reset does (owner, 2026-11-29). */
  forgetWorld(world: string): void {
    this.#flags.delete(world)
    this.#variables.delete(world)
    this.#host.flagsChanged()
  }

  /** Does a run's commands until it ends, waits, or has done as many as a run may at once; one who directs a scene watching is told. */
  #go(run: Run): void {
    this.#steps(run)
    this.#host.changed()
  }

  #steps(run: Run): void {
    const holder = this.#host.holder(run.holder)
    if (!holder) return
    const by = run.by === null ? null : (this.#host.player(run.by) ?? null)
    for (let steps = 0; run.frames.length; steps++) {
      if (steps >= MOST_STEPS) return this.#wait(run, 1)
      const frame = run.frames.at(-1)!
      const command = frame.commands[frame.at++]
      if (!command) {
        run.frames.pop()
        continue
      }
      if (command.do === 'end') return
      if (command.do === 'wait') return this.#wait(run, command.rounds)
      if (command.do === 'ask-gm') {
        const { text, choices, alone } = command
        if (!alone || this.#directed(run)) return this.#ask(run, { text, choices, alone })
        run.frames.push({ commands: alone, at: 0 })
        continue
      }
      if (command.do === 'if') run.frames.push({ commands: this.#hold(holder, command.conditions) ? command.then : command.else, at: 0 })
      else if (command.do === 'check') run.frames.push({ commands: this.#check(command, by) ? command.success : command.failure, at: 0 })
      // A saving throw, damage and a condition are the one who set the run off's; with nobody, a save fails and the rest does nothing.
      else if (command.do === 'save') {
        run.frames.push({ commands: by?.body && this.#host.save(by, command.ability, command.dc) ? command.success : command.failure, at: 0 })
      }
      else if (command.do === 'damage' && by?.body) this.#host.harm(by, command.formula, command.type)
      else if (command.do === 'condition' && by?.body) this.#host.condition(by, command.status, command.on)
      else if (command.do === 'effect') this.#effect(holder, command, by)
      // A sound plays from the holder; from a scene, which is nowhere, where the one who set the run off is.
      else if (command.do === 'sound') {
        const at = holder.at ?? (by?.body ? { x: by.body.at.x + 0.5, y: by.body.at.y + 0.5 } : null)
        if (at) this.#host.sound(holder.place, command.sound, at)
      }
      else if (command.do === 'become' || command.do === 'remove') {
        if (holder.kind === 'thing') this.#host.become(holder, command.do === 'become' ? command.tile : null)
      }
      else if (command.do === 'set-flag') this.setFlag(holder.place.map.world, command.flag, command.to)
      else if (command.do === 'set-self') this.#setSelf(holder.id, command.flag, command.to)
      else if (command.do === 'set-variable') this.setVariable(holder.place.map.world, command.variable, this.#changed(holder, command))
      else if (isDeed(command)) this.#host.deed(holder, command, by)
    }
  }

  /** Plays an effect on the holder, or on the one who set the run off; on a scene, or with nobody, there is nowhere to play it. */
  #effect(holder: Holder, command: Extract<EventCommand, { do: 'effect' }>, by: Player | null): void {
    if (command.on === 'them') {
      if (by?.body) this.#host.effect(by.place, command.effect, { x: by.body.at.x + 0.5, y: by.body.at.y + 0.5 })
    } else if (holder.at) this.#host.effect(holder.place, command.effect, holder.at)
  }

  #wait(run: Run, rounds: number): void {
    run.until = this.#round + rounds
    this.#waiting.push(run)
  }

  /** A run waits for the Game Master's call. */
  #ask(run: Run, asked: Omit<Call, 'run'>): void {
    this.#calls.set(randomUUID(), { run, ...asked })
    this.#host.changed()
  }

  /** The one who set the run off makes a check by the game system's rules, its rolls in the game log; with nobody, it fails. */
  #check(command: Extract<EventCommand, { do: 'check' }>, by: Player | null): boolean {
    if (!by?.body) return false
    const done = this.#host.system.actions.attempt(by.state, { skill: command.skill, dc: command.dc }, this.#host.rng)
    if ('refused' in done) return false
    this.#host.log(by, { text: `makes a ${command.skill} check.`, rolls: done.rolls })
    return done.success
  }

  #changed(holder: Holder, command: Extract<EventCommand, { do: 'set-variable' }>): number {
    const now = this.variable(holder.place.map.world, command.variable)
    return command.how === 'set' ? command.value : command.how === 'add' ? now + command.value : now - command.value
  }

  #setSelf(id: string, flag: string, to: boolean): void {
    const flags = this.#self.get(id) ?? new Set<string>()
    if (to) flags.add(flag)
    else flags.delete(flag)
    this.#self.set(id, flags)
  }

  #hold(holder: Holder, conditions: readonly EventCondition[]): boolean {
    return conditions.every(condition => {
      if (condition.if === 'flag') return this.flag(holder.place.map.world, condition.flag) === condition.is
      if (condition.if === 'variable') {
        return compare(this.variable(holder.place.map.world, condition.variable), condition.compare, condition.value)
      }
      if (condition.if === 'self') return (this.#self.get(holder.id)?.has(condition.flag) ?? false) === condition.is
      return this.#host.fighting(holder.place) === condition.is
    })
  }
}

/** Whether an urging trigger is set off by an urging: by one of its ways or any, as its check went, and a total high enough. */
export function urgedBy(trigger: EventTrigger, urged: { way: string; success: boolean; total: number }): boolean {
  if (trigger.on !== 'influenced') return false
  const way = (trigger.ways ?? []).length === 0 || trigger.ways!.some(each => each.toLowerCase() === urged.way.toLowerCase())
  const result = !trigger.result || (trigger.result === 'success') === urged.success
  return way && result && urged.total >= (trigger.least ?? 0)
}

/** Each world's values, kept as plain records. */
function byWorld<T>(worlds: ReadonlyMap<string, ReadonlyMap<string, T>>): Record<string, Record<string, T>> {
  return Object.fromEntries([...worlds].filter(([, values]) => values.size).map(([world, values]) => [world, Object.fromEntries(values)]))
}
