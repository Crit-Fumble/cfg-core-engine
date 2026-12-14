/**
 * How a group travels (owner, 2026-11-29): a Group actor of a world, in the shape of the dnd5e system's `group` Actor, its
 * members' actors and its travel pace. A party has one in each world it plays in; a character playing solo, a group of one.
 */
import type { Ownership } from './documents.ts'

/** A pace a group may travel at, as its game system names it (5e: dnd5e's CONFIG.DND5E.travelPace). */
export type TravelPace = { id: string; label: string }

/** A Group actor as dnd5e keeps one, with what it stands for under PlayTable's flags: a party by its id, or a solo character by its. */
export type GroupDocument = {
  _id: string
  name: string
  type: 'group'
  img: string | null
  folder: string | null
  sort: number
  ownership: Ownership
  system: {
    description: { full: string; summary: string }
    members: { actor: string }[]
    primaryVehicle: string | null
    details: { xp: { value: number | null } }
    attributes: { travel: { pace: string; paces: Record<string, string>; speeds: Record<string, string>; time: number; units: 'mph' } }
  }
  /** With `rideHard`, whether those who may change it chose to ride hard (owner, 2026-11-30: the SRD's Travel Pace, mounted). */
  flags: { playtable: ({ party: string } | { solo: string }) & { rideHard?: boolean } }
}

/**
 * How the player's character travels in the world it is in, as they are told it: its Group actor there, by id and name; the
 * paces there are; the one set, and the one it travels at now with the member who holds it there; its members' names;
 * whether the group is a party's; whether they may set the pace; and whether they ride its token.
 */
export type TravelView = {
  group: string
  name: string
  paces: TravelPace[]
  pace: string
  moving: string
  /** Why it travels slower than the pace set, in words; null where it does not. */
  forcedBy: string | null
  members: string[]
  /** On a map travelers cross, the mounts its members there ride, inside its token (owner, 2026-11-30), by name. */
  mounts: string[]
  party: boolean
  canSet: boolean
  /** On a map travelers cross, whether the character rides its group's token (world/riding.ts). */
  riding: boolean
  /** Whether the character is away from the road in an encounter on the way, and may go back to the hex it left (world/roads.ts). */
  road: boolean
  /**
   * Riding hard, where the game system has it (owner, 2026-11-30): whether it was chosen, whether the group may now (every member
   * there mounted, no mount tired), and why not; null for a system without it.
   */
  hard: { on: boolean; may: boolean; why: string | null } | null
}
