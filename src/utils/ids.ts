/** Ids as Foundry makes them: sixteen letters and digits. */
import { createHash, randomInt } from 'node:crypto'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** The same Foundry id every time for the same seed, for a document a pack ships, so a link to it outlasts a restart. */
export function stableId(seed: string): string {
  const bytes = createHash('sha256').update(seed).digest()
  // scan-ok biased-random: a hash of a fixed name, not a random value, and changing it would break links already made
  return Array.from({ length: 16 }, (_, at) => LETTERS[bytes[at]! % LETTERS.length]).join('')
}

/** A new Foundry id, random. */
export function newId(): string {
  return Array.from({ length: 16 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
}
