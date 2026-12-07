import type { Situation } from '../types/system/actions.ts'

/** How things stand for one taking a verb with nobody about. */
export const NOBODY_ABOUT: Situation = { id: '', selected: [], hidden: false, seen: false, hiding: [], side: 'neutral', closeFoe: false, moved: null }
