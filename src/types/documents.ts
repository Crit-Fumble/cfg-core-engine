/**
 * A world's documents, in FoundryVTT's own shapes (docs/foundry-formats.md): actors, items, journal
 * entries, macros, rollable tables, card stacks and playlists, and the folders that sort them. Each
 * is Foundry's JSON for it with its embedded documents nested in it, as Foundry exports one. The
 * engine reads the shared envelope and what it draws, and keeps the rest as it came. Who may see and
 * change one is Foundry's ownership: a level for everyone (`default`), and one for a member that
 * stands in place of it.
 */
import type { SheetView } from './creation.ts'

export type Collection = 'actors' | 'items' | 'journal' | 'macros' | 'tables' | 'cards' | 'playlists'

/** Foundry's ownership levels: inherit -1, none 0, limited 1, observer 2, owner 3, by `default` and by member. */
export type Ownership = { default?: number } & Record<string, number | undefined>

/** A world document as Foundry stores it: the shared envelope, and the rest as the document has it. */
export type WorldDocument = {
  _id: string
  name: string
  type?: string
  img?: string | null
  system?: Record<string, unknown>
  flags?: Record<string, unknown>
  folder?: string | null
  sort?: number
  ownership?: Ownership
  [field: string]: unknown
}

/** A folder a directory's documents sort into, by the kind of document it holds (Foundry's document name). */
export type Folder = { _id: string; name: string; type: string; folder: string | null; sort: number; color?: string | null }

/** A document as a directory lists it, with the member's level on it and whether they may change it. */
export type DocumentSummary = { _id: string; name: string; type?: string; folder: string | null; sort: number; level: number; editable: boolean }

/** A world's documents of one collection that a member may see, its folders, and whether they may make one. */
export type DirectoryResponse = {
  canCreate: boolean; documents: DocumentSummary[]; folders: Folder[]
  /** Whether the member keeps the directory's folders and sets who owns its documents: a Game Master or an Assistant GM, as Foundry's isGM. */
  canManage: boolean
}

/** A folder as it is made or changed: its name, the kind of document it holds, the folder it is in, its color and where it sorts. */
export type FolderChange = { name: string; type: string; folder?: string | null; color?: string | null; sort?: number }

/**
 * One document as a member may see it: whole from observer up, at limited its name and type alone;
 * the member's level and whether they may change it; and the game system's sheet of it, when the
 * system reads documents of its kind.
 */
export type DocumentResponse = { document: WorldDocument; level: number; editable: boolean; sheet: SheetView | null }

/** A journal entry's page: Foundry's text page holds HTML (`format` 1) or Markdown (2). */
export type JournalPage = {
  _id: string
  name: string
  type: string
  sort?: number
  text?: { format?: number; content?: string; markdown?: string }
  src?: string | null
  image?: { caption?: string }
  ownership?: Ownership
  [field: string]: unknown
}

export type JournalEntry = WorldDocument & { pages: JournalPage[] }

/** A macro: a chat macro's command is typed as on the chat line; a script macro is code, which the engine never runs. */
export type Macro = WorldDocument & { type: 'chat' | 'script'; command: string; author?: string; scope?: string }
