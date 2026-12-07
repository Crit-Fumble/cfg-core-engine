/**
 * What a character or a creature carries, as its Inventory shows it: each thing, how many, and where
 * it is now and may go (a hand, worn), as its game system says. Who drives it puts a thing in a place
 * or stows it (`equip` in types/protocol/protocol.ts), as fast as the system's rules allow; a thing that takes
 * a while (5e's armor) keeps it busy until it is done.
 */

/** A place a thing may go, by the system's id for it, with its label, and why it cannot go there now, if it cannot. */
export type GearPlaceView = { id: string; label: string; unavailable?: string }

/**
 * A thing carried: its name, how many, what it is in a few words, where it is now (none for stowed), and where it may go;
 * and whether it is a weapon, which the game system's attack is taken with once it is in hand, or worn (armor, a shield),
 * as using it from the hotbar uses it (owner, 2026-11-29).
 */
export type GearItemView = { name: string; count: number; about: string; at: string[]; places: GearPlaceView[]; kind?: 'weapon' | 'worn' }

/** Everything carried, and what it is busy putting on or taking off, with the rounds that takes still, if anything. */
export type GearView = { items: GearItemView[]; busy: { text: string; item: string; roundsLeft: number } | null }
