/**
 * The roles a member holds on a game server: FoundryVTT's four, with Foundry's levels and its own
 * rules for changing them (v13, CONST.USER_ROLES and common/documents/user.mjs), so a member who
 * knows one knows the other.
 */
import type { PartyRole, Role } from '../types/role.ts'
import type { EveryOf } from '../types/lists.ts'

const roles = ['player', 'trusted', 'assistant', 'gamemaster'] as const
export const ROLES: EveryOf<Role, typeof roles> = roles

/** Foundry's USER_ROLES numbers. */
export const ROLE_LEVEL: Readonly<Record<Role, number>> = { player: 1, trusted: 2, assistant: 3, gamemaster: 4 }

export const ROLE_LABEL: Readonly<Record<Role, string>> = {
  player: 'Player',
  trusted: 'Trusted Player',
  assistant: 'Assistant GM',
  gamemaster: 'Game Master',
}

/** The roles a member may hold in a party, a party's own and not a game server's. */
const partyRoles = ['game_master', 'assistant_gm', 'trusted_player', 'player'] as const
export const PARTY_ROLES: EveryOf<PartyRole, typeof partyRoles> = partyRoles
