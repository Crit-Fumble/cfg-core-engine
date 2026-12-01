/**
 * Where a world's documents are kept, as Foundry keeps a world's Actors and Folders: the world's Group actors among them
 * (groups.ts). A game keeps them where it likes (PlayTable in files); with nowhere given, they are kept in memory alone.
 */
import type { Collection, Folder, WorldDocument } from '../models/documents.ts'

/** A world's documents of a collection, or its folders. */
export type Kept = Collection | 'folders'

export interface DocumentStore {
  /** A world's documents of a collection. */
  all(world: string, collection: Kept): WorldDocument[]
  folders(world: string): Folder[]
  /** Keeps a document, new or changed, by its `_id`. */
  put(world: string, collection: Kept, document: WorldDocument): WorldDocument
  remove(world: string, collection: Kept, id: string): void
}

export class MemoryDocuments implements DocumentStore {
  readonly #kept = new Map<string, Map<string, WorldDocument>>()

  all(world: string, collection: Kept): WorldDocument[] {
    return [...this.#of(world, collection).values()]
  }

  folders(world: string): Folder[] {
    return this.all(world, 'folders') as unknown as Folder[]
  }

  put(world: string, collection: Kept, document: WorldDocument): WorldDocument {
    this.#of(world, collection).set(document._id, document)
    return document
  }

  remove(world: string, collection: Kept, id: string): void {
    this.#of(world, collection).delete(id)
  }

  #of(world: string, collection: Kept): Map<string, WorldDocument> {
    const key = `${world}/${collection}`
    const known = this.#kept.get(key) ?? new Map<string, WorldDocument>()
    this.#kept.set(key, known)
    return known
  }
}
