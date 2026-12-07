import type { ChosenAction, MovementAction } from '../types/movement.ts'
import type { EveryOf } from '../types/lists.ts'

const movementActions = ['walk', 'climb', 'swim', 'fly', 'burrow'] as const
export const MOVEMENT_ACTIONS: EveryOf<MovementAction, typeof movementActions> = movementActions

/** How each way of moving is said in a sentence: "Square 4, 2, climbing". */
export const MOVEMENT_LABEL: Readonly<Record<MovementAction, string>> = {
  walk: 'Walking', climb: 'Climbing', swim: 'Swimming', fly: 'Flying', burrow: 'Burrowing',
}

/** Each way as a key or a Speed names it: "Swim 15 ft". */
export const MOVEMENT_NAME: Readonly<Record<MovementAction, string>> = { walk: 'Walk', climb: 'Climb', swim: 'Swim', fly: 'Fly', burrow: 'Burrow' }

/**
 * Foundry's `jump` movement action (owner, 2026-11-30): not a way that holds a creature anywhere, but leaps, chosen as a way is
 * and kept until another is (utils/leap.ts). The actions a player chooses among are the ways and Jump.
 */
export const JUMP = 'jump'
const chosenActions = [...MOVEMENT_ACTIONS, JUMP] as const
export const CHOSEN_ACTIONS: EveryOf<ChosenAction, typeof chosenActions> = chosenActions

/** Each action a player chooses as a key or a slot names it. */
export const CHOSEN_NAME: Readonly<Record<ChosenAction, string>> = { ...MOVEMENT_NAME, jump: 'Jump' }
