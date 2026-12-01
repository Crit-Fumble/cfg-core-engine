/** Ids as Foundry makes them: sixteen letters and digits. */
import { createHash, randomInt } from 'node:crypto'

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** The same Foundry id every time for the same seed, for a document a pack ships, so a link to it outlasts a restart. */
export function stableId(seed: string): string {
  const bytes = createHash('sha256').update(seed).digest()
  return Array.from({ length: 16 }, (_, at) => LETTERS[bytes[at]! % LETTERS.length]).join('')
}

/** A new Foundry id, random. */
export function newId(): string {
  return Array.from({ length: 16 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
}
