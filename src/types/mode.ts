import type { Role } from './role.ts'

/** How a member comes into the game, chosen on the start screen (config/modes.ts). */
export type Mode = 'player' | 'gm'

/** How a member sits in a world: the mode they came in, and the role it gives them there (Foundry's, config/roles.ts). */
export type Seat = { mode: Mode; role: Role }
