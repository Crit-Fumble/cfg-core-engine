import type { InteractionKind, LightLevel, Surface } from '../types/map/map.ts'
import type { EveryOf } from '../types/lists.ts'
/** The least and the most a thing is drawn at against its kind's size, and how far placing one varies it either way. */
export const THING_SCALE = { least: 0.5, most: 2, varies: 0.15 } as const

/** The farthest a light placed on a level sheds Bright or Dim Light, in feet (a Bullseye Lantern's 120), and the step its reach is set in. */
export const MOST_LIGHT_FEET = 120
export const LIGHT_STEP_FEET = 5

/** The kind of thing an Item put down on the ground is (owner, 2026-11-29; world/loot.ts): underfoot, taking no place. */
export const ITEM_TILE = 'item'

/** The places a square holds, which things take from as creatures do. */
export const SQUARE_PLACES = 4

/** What a Game Master may set on one placed tile or thing (Surface). */
const surfaceKeys = ['climbable', 'liquid', 'soil', 'chasm'] as const
export const SURFACE_KEYS: EveryOf<keyof Surface, typeof surfaceKeys> = surfaceKeys

const interactionKinds = ['utilize', 'interact', 'search', 'study'] as const
export const INTERACTION_KINDS: EveryOf<InteractionKind, typeof interactionKinds> = interactionKinds

const lightLevels = ['dark', 'dim', 'bright'] as const
export const LIGHT_LEVELS: EveryOf<LightLevel, typeof lightLevels> = lightLevels
