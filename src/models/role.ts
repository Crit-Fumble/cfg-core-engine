import type { PARTY_ROLES, ROLES } from '../constants/roles.ts'

/** A member's role on a game server, as FoundryVTT names its four (constants/roles.ts). */
export type Role = (typeof ROLES)[number]

/** A member's role in a party: its Game Masters, Assistant GMs, Trusted Players and Players. */
export type PartyRole = (typeof PARTY_ROLES)[number]

/** Who a member is, as the server they play on knows them: their id, whether they are a platform admin, and how they are shown. */
export type Who = { userId: string; admin: boolean; persona?: string; name?: string }
