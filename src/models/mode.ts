import type { MODES } from '../constants/modes.ts'
import type { Role } from './role.ts'

/** How a member comes into the game, chosen on the start screen (constants/modes.ts). */
export type Mode = (typeof MODES)[number]

/** How a member sits in a world: the mode they came in, and the role it gives them there (Foundry's, constants/roles.ts). */
export type Seat = { mode: Mode; role: Role }
