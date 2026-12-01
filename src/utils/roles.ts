/** FoundryVTT's rules for roles (constants/roles.ts). */
import { ROLE_LEVEL } from '../constants/roles.ts'
import type { Role } from '../models/role.ts'

/**
 * Foundry's `isGM`: an Assistant GM or a Game Master. In the room they direct the scene, and have
 * no character of their own in it.
 */
export const directs = (role: Role): boolean => ROLE_LEVEL[role] >= ROLE_LEVEL.assistant

/**
 * Foundry's rule for changing a member's role: an Assistant GM or a Game Master may change
 * anyone's, never to a role above their own. So only a Game Master makes a Game Master.
 */
export const mayGrant = (by: Role, to: Role): boolean => directs(by) && ROLE_LEVEL[to] <= ROLE_LEVEL[by]
