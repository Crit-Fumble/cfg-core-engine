/**
 * The flags and variables of each world (owner, 2026-11-29), and each holder's self flags (a copy's holders their own), as a
 * world's events read and set them (events.ts) and one who directs it sets them in Flags & Variables; kept with play (kept.ts).
 */
import type { KeptEvents } from '../../types/events.ts'

/** Hears that a world's flags or variables changed. */
type FlagsHost = { flagsChanged(): void }

export class Flags {
  readonly #host: FlagsHost
  /** Each world's flags and variables, by the world's id, then the name. */
  readonly #flags: Map<string, Map<string, boolean>>
  readonly #variables: Map<string, Map<string, number>>
  /** Each holder's self flags that are set, by its id. */
  readonly #self: Map<string, Set<string>>

  constructor(host: FlagsHost, kept?: KeptEvents) {
    this.#host = host
    this.#flags = new Map(Object.entries(kept?.flags ?? {}).map(([world, flags]) => [world, new Map(Object.entries(flags))]))
    this.#variables = new Map(Object.entries(kept?.variables ?? {}).map(([world, values]) => [world, new Map(Object.entries(values))]))
    this.#self = new Map(Object.entries(kept?.self ?? {}).map(([id, flags]) => [id, new Set(flags)]))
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

  /** Whether a holder's self flag is set, as a page's condition reads it. */
  selfFlag(id: string, flag: string): boolean {
    return this.#self.get(id)?.has(flag) ?? false
  }

  /** Sets a holder's self flag on or off. */
  setSelf(id: string, flag: string, to: boolean): void {
    const flags = this.#self.get(id) ?? new Set<string>()
    if (to) flags.add(flag)
    else flags.delete(flag)
    this.#self.set(id, flags)
  }

  /** Forgets a holder's self flags, as a reset of its events does. */
  forgetSelf(id: string): void {
    this.#self.delete(id)
  }

  /** What its table keeps of the flags, the variables and the self flags. */
  keep(): Pick<KeptEvents, 'flags' | 'variables' | 'self'> {
    return {
      flags: byWorld(this.#flags), variables: byWorld(this.#variables),
      self: Object.fromEntries([...this.#self].filter(([, flags]) => flags.size).map(([id, flags]) => [id, [...flags].sort()])),
    }
  }
}

/** Each world's values, kept as plain records. */
function byWorld<T>(worlds: ReadonlyMap<string, ReadonlyMap<string, T>>): Record<string, Record<string, T>> {
  return Object.fromEntries([...worlds].filter(([, values]) => values.size).map(([world, values]) => [world, Object.fromEntries(values)]))
}
