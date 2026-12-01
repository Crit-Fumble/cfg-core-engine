import type { ROLES } from '../constants/roles.ts'

/** A member's role on a game server, as FoundryVTT names its four (constants/roles.ts). */
export type Role = (typeof ROLES)[number]
