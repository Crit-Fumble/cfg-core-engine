/**
 * How a member is in the game. A Player plays one of their characters; a Game Master directs a
 * scene with no character of their own, which a platform admin, a Party GM or a Storyteller may do
 * on the worlds they reach (utils/platform.ts). A role (constants/roles.ts) says what a member may
 * do once in; the mode says whether they have a character there.
 */
export const MODES = ['player', 'gm'] as const
