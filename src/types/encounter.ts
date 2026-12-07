/**
 * An encounter: a fight on a map, as Foundry's Encounter Tracker shows one. Everyone on the map is told
 * its order, highest Initiative first, its round, and whose turn it is, as they change.
 */

/** Whose side a fighter is on: the party's (players' characters and creatures friendly to them), a hostile creature's, or neither. */
export type Side = 'party' | 'hostile' | 'neutral'

/**
 * One in an encounter's order: its actor id, its name, the Initiative it rolled, its side, whether it is down, whether it
 * was surprised, and whether it is a player's character, whose players order it among those tied with it.
 */
export type CombatantView = { id: string; name: string; initiative: number; side: Side; down: boolean; surprised?: boolean; character?: boolean }

/**
 * An encounter as the tracker shows it: its round, its order, whose turn it is by actor id, the
 * milliseconds left on that turn's timer (null for none), those waiting to join as the next round
 * begins, and whether it is held: its table kept it, and it waits for everyone in it to come back or
 * for one who directs the scene to go on with it.
 */
/** One put in combat by one who directs the scene, before the fight begins: its actor id, its name, and whether it is surprised. */
export type MusterView = { id: string; name: string; surprised: boolean }

export type EncounterView = {
  round: number; order: CombatantView[]; turn: string | null; msLeft: number | null; waiting: { id: string; name: string }[]; held?: true
}
