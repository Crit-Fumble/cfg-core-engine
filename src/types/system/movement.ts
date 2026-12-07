/** How a game system moves a character on the grid (system.ts). */
import type { Rng } from '../dice.ts'
import type { JumpReach, MovementAction } from '../movement.ts'
import type { Logged } from './actions.ts'

/** How a rider is shaken on its mount: its mount about to be moved against its will, it knocked Prone, or its mount knocked Prone. */
export type Unseating = 'moved' | 'prone' | 'mount-prone'

/**
 * How a system moves one character. The engine keeps each character's `State` and never looks
 * inside it. What hurries a character is the system's too: the engine passes the verbs the
 * character has selected (models/actions.ts), and the system says what they do to its pace.
 */
export interface MovementRules<State> {
  /** A character that has no sheet yet. */
  newcomer(): State
  /**
   * The seconds one square of movement takes the character moving so (walking unless named), at its
   * pace and with what it has selected that hurries it; null for a way it cannot move, or for no
   * hurry selected.
   */
  pace(state: State, selected: readonly string[], action?: MovementAction): { walk: number | null; hurried: number | null }
  /** The ways the character can move now, walking first (models/movement.ts). */
  actions(state: State): MovementAction[]
  /**
   * How many of a square's places (GridRules.crowdedAt) the character takes while exploring, by the
   * world's settings (`settings`, every one's value, the system's own among them): in 5e by its size.
   */
  places(state: State, settings: Readonly<Record<string, string>>): number
  /**
   * How many squares across its space is (owner, 2026-11-28: as Foundry's token width and the SRD's Space): in 5e 1 to Medium,
   * 2 for Large, 3 for Huge and 4 for Gargantuan, its square the north-west one of them.
   */
  space(state: State): number
  /**
   * How wide and deep its token is, in squares, as a Foundry token's width and height are written in a scene's file: its space,
   * or a share of a square for one smaller than a square (5e: a Tiny creature's is a half).
   */
  tokenSize(state: State): number
  /**
   * How large it stands on the map beside a Medium one, its token and its base with it (owner, 2026-11-30: 5e's Small 0.75 and
   * Tiny 0.5, larger than true scale so they can still be seen and targeted); 1 for any other.
   */
  drawnScale(state: State): number
  /**
   * On its turn in an encounter: the movement its turn gives the character moving so, in the system's
   * own measure, with the verbs it has taken this turn (5e: its Speed in feet, and its Speed again for
   * each Dash); null for a way it cannot move. Moving one way and then another, what it has moved
   * already comes off the new way's.
   */
  turnMovement(state: State, taken: readonly string[], action: MovementAction): number | null
  /** What a turn's movement is counted in, as its player reads it (5e: "ft"). */
  readonly unit: string
  /** On its turn: what one step costs the character moving so, into a square `entry` squares of movement dear (2 for Difficult Terrain). */
  stepCost(state: State, action: MovementAction, entry: number): number
  /**
   * On its turn: what another creature's space is to the character moving into it, by the other's
   * state and whether it is an ally: open, Difficult Terrain, or closed to it.
   */
  passing(state: State, other: { state: State | null; ally: boolean }): 'open' | 'difficult' | 'closed'
  /** The character's turn ends in another creature's space, by the others' states. Returns what that did to it. */
  sharing(state: State, others: readonly (State | null)[]): Logged[]
  /** The character fell this far, in feet, to where it stopped, and takes what that does to it. Returns it for the game log. */
  fell(state: State, feet: number, rng: Rng): Logged[]
  /**
   * How far the character may jump now (owner, 2026-11-30: Foundry's Jump action), in feet, across and straight up, a running
   * start taken as had; null where it cannot jump at all (5e: Prone, or with no Speed).
   */
  jumps(state: State): JumpReach | null
  /**
   * The character jumps `distance` feet, across or (`high`) straight up: the movement that costs it, in the system's own
   * measure, and a cost of the system's it spends as well (5e: a Leap's Bonus Action); or why it may not, on its turn by the
   * movement it has left and the costs it has not spent (`turn`; null in real time). A jump only so many of which a turn allows
   * is counted here (5e: the Jump spell's leap).
   */
  jump(
    state: State, distance: number, high: boolean, turn: { left: number; unspent: readonly string[] } | null,
  ): { cost: number; spends?: string } | { refused: string }
  /** What mounting or dismounting costs the character, in the system's measure of movement (5e: half its Speed). */
  mountCost(state: State): number
  /** Why the character may not ride a creature, by their states; null where it may (5e: one at least a size larger than it). */
  rides(rider: State, mount: State): string | null
  /** Whether a creature of a stat block is trained to accept a rider, as the system's own mounts are (5e: the Mounts table). */
  trainedMount(statBlock: string | null): boolean
  /**
   * A rider is shaken on its mount (`Unseating`): whether it comes off, and what that does to it, for the game log (5e: a DC 10
   * Dexterity save, or it falls off Prone).
   */
  unseated(rider: State, rng: Rng, how: Unseating): { off: boolean; logged: Logged[] }
  /** It lands from a jump in Difficult Terrain, and takes what that does to it (5e: a DC 10 Dexterity (Acrobatics) check, or Prone). */
  landed(state: State, rng: Rng): Logged[]
  /**
   * It leaps over a low obstacle, clutter or a prop: whether it clears it, by a check where the world's settings ask for one (5e: a DC
   * 10 Strength (Athletics) check, at the Game Master's option), and that check for the game log.
   */
  clears(state: State, rng: Rng, settings: Readonly<Record<string, string>>): { cleared: boolean; logged: Logged[] }
  /**
   * How the character moves, in words for its player, with its Speed for each way it can move from
   * where it stands (`here`), and on its turn what movement it has left the way it moves now.
   */
  describe(state: State, here?: readonly MovementAction[], left?: number | null): string[]
}
