/**
 * How a creature moves, as Foundry's movement actions (`TokenDocument.movementAction`, v13 on), and
 * how high it is: Foundry's token `elevation`, in feet above the floor of the level it is on. A
 * game system says which actions a creature has and what each costs (5e's Speed for each, or the
 * extra foot a foot of climbing or swimming costs without one); the engine judges where each may
 * take it and which a step uses (utils/height.ts).
 */
export const MOVEMENT_ACTIONS = ['walk', 'climb', 'swim', 'fly', 'burrow'] as const
export type MovementAction = (typeof MOVEMENT_ACTIONS)[number]

/** How each way of moving is said in a sentence: "Square 4, 2, climbing". */
export const MOVEMENT_LABEL: Readonly<Record<MovementAction, string>> = {
  walk: 'Walking', climb: 'Climbing', swim: 'Swimming', fly: 'Flying', burrow: 'Burrowing',
}

/** Each way as a key or a Speed names it: "Swim 15 ft". */
export const MOVEMENT_NAME: Readonly<Record<MovementAction, string>> = { walk: 'Walk', climb: 'Climb', swim: 'Swim', fly: 'Fly', burrow: 'Burrow' }

/**
 * Foundry's `jump` movement action (owner, 2026-11-30): not a way that holds a creature anywhere, but leaps, chosen as a way is
 * and kept until another is (shared/utils/leap.ts). The actions a player chooses among are the ways and Jump.
 */
export const JUMP = 'jump'
export const CHOSEN_ACTIONS = [...MOVEMENT_ACTIONS, JUMP] as const
export type ChosenAction = (typeof CHOSEN_ACTIONS)[number]

/** Each action a player chooses as a key or a slot names it. */
export const CHOSEN_NAME: Readonly<Record<ChosenAction, string>> = { ...MOVEMENT_NAME, jump: 'Jump' }

/** How far a character may jump now, in feet, as its game system says (5e: Long Jump and High Jump): across, and straight up. */
export type JumpReach = { long: number; high: number }

/** The ways of moving a creature has a Speed of its own for, beside walking. */
export type OwnSpeeds = Partial<Record<Exclude<MovementAction, 'walk'>, number>>
