/**
 * A world's documents (models/documents.ts): their collections, the name Foundry gives the kind each
 * holds, who may make each, by Foundry's default permissions (CONST.USER_PERMISSIONS: ACTOR_CREATE,
 * ITEM_CREATE, CARDS_CREATE and PLAYLIST_CREATE are an Assistant GM's, JOURNAL_CREATE a Trusted
 * Player's; a Game Master makes rollable tables; anyone makes a macro), Foundry's ownership levels,
 * and the limits a document is held to.
 */
import type { Collection } from '../models/documents.ts'
import type { Role } from '../models/role.ts'

export const COLLECTIONS = ['actors', 'items', 'journal', 'macros', 'tables', 'cards', 'playlists'] as const satisfies readonly Collection[]

/** The kind of document each collection holds, as Foundry names it, which a folder's `type` names too. */
export const DOCUMENT_NAME: Readonly<Record<Collection, string>> = {
  actors: 'Actor', items: 'Item', journal: 'JournalEntry', macros: 'Macro', tables: 'RollTable', cards: 'Cards', playlists: 'Playlist',
}

/** A document of each collection, in words. */
export const DOCUMENT_NOUN: Readonly<Record<Collection, string>> = {
  actors: 'actor', items: 'item', journal: 'journal entry', macros: 'macro', tables: 'rollable table', cards: 'card stack', playlists: 'playlist',
}

/** The least role that makes a document of each collection. */
export const CREATE_ROLE: Readonly<Record<Collection, Role>> = {
  actors: 'assistant', items: 'assistant', journal: 'trusted', macros: 'player', tables: 'assistant', cards: 'assistant', playlists: 'assistant',
}

export const OWNERSHIP = { inherit: -1, none: 0, limited: 1, observer: 2, owner: 3 } as const

/** Who else may see or change a document the engine's forms make: Foundry's `default` level, cut to three choices. */
export const SHARINGS = [OWNERSHIP.none, OWNERSHIP.observer, OWNERSHIP.owner] as const

export const SHARING_LABEL: Readonly<Record<number, string>> = {
  [OWNERSHIP.none]: 'Only its owners and the Game Masters',
  [OWNERSHIP.limited]: 'Everyone sees its name',
  [OWNERSHIP.observer]: 'Everyone may read it',
  [OWNERSHIP.owner]: 'Everyone may change it',
}

/** What a chat macro's command starts with to be done on the act line rather than said. */
export const ACT_COMMAND = '/act '

/** How deep folders nest, as Foundry's `CONST.FOLDER_MAX_DEPTH`. */
export const FOLDER_MAX_DEPTH = 4

export const DOCUMENT_LIMITS = {
  name: 255,
  /** The most a document may hold, as JSON. */
  bytes: 4_000_000,
  /** The most documents of one collection a world keeps. */
  perWorld: 20_000,
  /** The most members a document's ownership names. */
  owners: 200,
  /** The most documents, and bytes of them as JSON, a member who does not direct a world owns in it, of every collection. */
  memberDocuments: 500,
  memberBytes: 25_000_000,
} as const
