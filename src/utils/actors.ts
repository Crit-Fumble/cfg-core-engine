/**
 * A world Actor read as a creature is made from it (owner, 2026-11-28), from the shape Foundry's system of the same
 * rules keeps an `npc` in: its kind by its creature type (a beast an animal, a humanoid or one with no type a person,
 * any other a monster), its Speeds, and the stat block the rules play it by; and Foundry's token dispositions, which a
 * token keeps as numbers. Plain functions, for the server reading a scene's tokens and the browser placing one.
 */
import type { CreatureKind } from '../models/creature.ts'
import type { Disposition } from '../models/disposition.ts'
import type { WorldDocument } from '../models/documents.ts'
import type { OwnSpeeds } from '../models/movement.ts'

type Bag = Record<string, unknown>
const bag = (value: unknown): Bag => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Bag) : {})
const feet = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)

/** A Speed with none said, as the engine's creatures have always walked. */
const DEFAULT_WALK = 30
const OWN_WAYS = ['climb', 'swim', 'fly', 'burrow'] as const

/** Foundry's token dispositions (`CONST.TOKEN_DISPOSITIONS`), by their numbers, and back. */
export const DISPOSITION_NUMBER: Readonly<Record<Disposition, number>> = { secret: -2, hostile: -1, neutral: 0, friendly: 1 }
export const dispositionOf = (value: unknown): Disposition | null =>
  (Object.entries(DISPOSITION_NUMBER).find(([, number]) => number === value)?.[0] as Disposition | undefined) ?? null

/** The kind of creature a 5e creature type makes. */
function kindOfType(type: string): CreatureKind {
  const lower = type.toLowerCase()
  return lower === 'beast' ? 'animal' : lower === '' || lower === 'humanoid' ? 'npc' : 'monster'
}

/** An Actor's kind, by its creature type. */
export const actorKind = (actor: WorldDocument): CreatureKind => {
  const type = bag(bag(bag(actor.system).details).type).value
  return kindOfType(typeof type === 'string' ? type : '')
}

/** Speeds as Foundry's 5e system keeps them (`system.attributes.movement`): its Speed, and those of its own ways. */
export function movementOf(movement: unknown): { speed: number; speeds: OwnSpeeds } {
  const kept = bag(movement)
  const speeds: OwnSpeeds = {}
  for (const way of OWN_WAYS) if (feet(kept[way])) speeds[way] = feet(kept[way])
  return { speed: feet(kept.walk) || DEFAULT_WALK, speeds }
}

/** An Actor's Speeds. */
export const actorMovement = (actor: WorldDocument): { speed: number; speeds: OwnSpeeds } => movementOf(bag(bag(actor.system).attributes).movement)

/** The stat block an Actor is played by, as its pack keeps it under `flags.playtable`; null for none. */
export const actorStatBlock = (actor: WorldDocument): string | null => {
  const kept = bag(bag(actor.flags).playtable).statBlock
  return typeof kept === 'string' ? kept : null
}

/** The pack Actor an Actor was brought in from, by Foundry's UUID; null for one made in the world. */
export const actorSource = (actor: WorldDocument): string | null => {
  const kept = bag(actor._stats).compendiumSource
  return typeof kept === 'string' ? kept : null
}
