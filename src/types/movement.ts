/**
 * How a creature moves, as Foundry's movement actions (`TokenDocument.movementAction`, v13 on), and
 * how high it is: Foundry's token `elevation`, in feet above the floor of the level it is on. A
 * game system says which actions a creature has and what each costs (5e's Speed for each, or the
 * extra foot a foot of climbing or swimming costs without one); the engine judges where each may
 * take it and which a step uses (utils/height.ts).
 */
export type MovementAction = 'walk' | 'climb' | 'swim' | 'fly' | 'burrow'

/** The actions a player chooses among: the ways and Foundry's `jump` (config/movement.ts). */
export type ChosenAction = MovementAction | 'jump'

/** How far a character may jump now, in feet, as its game system says (5e: Long Jump and High Jump): across, and straight up. */
export type JumpReach = { long: number; high: number }

/** The ways of moving a creature has a Speed of its own for, beside walking. */
export type OwnSpeeds = Partial<Record<Exclude<MovementAction, 'walk'>, number>>
