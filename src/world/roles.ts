/**
 * The roles Game Masters and Assistant GMs give in each world on a game server, as Foundry keeps a user's role in each
 * world (owner, 2026-11-29). A member's role in a world comes first from whoever hosts it; one given here, by Foundry's
 * rules (utils/roles.ts), takes its place there, and nobody gives a role to themselves. They are kept in memory, from
 * what `given` starts them with, and `kept` is told each change, for a server that keeps them across restarts.
 */
import { mayGrant } from '../utils/roles.ts'
import type { Role, Who } from '../models/role.ts'

/** The roles given, by world and member id. */
export type GivenRoles = Record<string, Record<string, Role>>

export class Roles {
  readonly #given = new Map<string, Map<string, Role>>()
  readonly #kept: ((given: GivenRoles) => void) | null

  constructor(given: GivenRoles = {}, kept: ((given: GivenRoles) => void) | null = null) {
    for (const [world, roles] of Object.entries(given)) this.#given.set(world, new Map(Object.entries(roles)))
    this.#kept = kept
  }

  /** The role a Game Master gave a member in a world; null for none. */
  given(world: string, userId: string): Role | null {
    return this.#given.get(world)?.get(userId) ?? null
  }

  /**
   * Gives `target` a role in a world as `by`, who holds `byRole` there, asks, if the rules let them. Returns why not when
   * they do not, or null once it is given.
   */
  give(world: string, by: Who, byRole: Role, target: Who, role: Role): string | null {
    if (target.admin) return 'A platform admin plays as a Player, and comes in as a Game Master to be one.'
    if (target.userId === by.userId) return 'Nobody changes their own role.'
    if (!mayGrant(byRole, role)) {
      return byRole === 'assistant' ? 'Only a Game Master can make someone a Game Master.' : 'Only a Game Master or an Assistant GM changes roles.'
    }
    const given = this.#given.get(world) ?? new Map<string, Role>()
    if (role === 'player') given.delete(target.userId)
    else given.set(target.userId, role)
    if (given.size) this.#given.set(world, given)
    else this.#given.delete(world)
    this.#kept?.(Object.fromEntries([...this.#given].map(([each, roles]) => [each, Object.fromEntries(roles)])))
    return null
  }
}
