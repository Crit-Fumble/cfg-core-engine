/**
 * A member's files, as the platform keeps them for each member against their storage quota (owner,
 * 2026-11-28): the kinds of file kept, each by its type and the endings its name may have, how large
 * one may be, how deep its folders go, and what a folder or a file may be named. These are the
 * platform's own rules for a member's files. PlayTable keeps no uploads of its own and has no limit
 * of its own: a picture, a sound or a model a member uses is one of their files, and what uses it
 * holds its link, as a Foundry document holds a file's address.
 *
 * A 3D model (`glb`) is PlayTable's addition to the platform's kinds.
 */
export const FILE_TYPES: Readonly<Record<string, readonly string[]>> = {
  'image/png': ['png'], 'image/jpeg': ['jpg', 'jpeg'], 'image/webp': ['webp'], 'image/gif': ['gif'], 'image/avif': ['avif'],
  'audio/mpeg': ['mp3'], 'audio/ogg': ['ogg', 'oga', 'opus'], 'audio/wav': ['wav'], 'audio/flac': ['flac'], 'audio/webm': ['weba'],
  'video/mp4': ['mp4', 'm4v'], 'video/webm': ['webm'],
  'application/pdf': ['pdf'],
  'model/gltf-binary': ['glb'],
}

/** The most one file may be; the member's quota is the real limit. */
export const FILE_MAX_BYTES = 100 * 1024 * 1024
/** How many names a file's path may hold, its own included. */
export const FILE_MAX_DEPTH = 8
/**
 * A folder's or a file's name: letters, digits, space, `.`, `_`, `-`, `(`, `)`, starting with a letter or a digit. Narrow
 * on purpose: the name is part of a signed link, so it reads one way only, and it is never `.`, `..`, empty or a path.
 */
export const FILE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,99}$/

/** What a File Picker may be asked for, as Foundry's is asked for a type, and the types of file each takes. */
export const FILE_KINDS = {
  image: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'],
  audio: ['audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/flac', 'audio/webm'],
  video: ['video/mp4', 'video/webm'],
  pdf: ['application/pdf'],
  model: ['model/gltf-binary'],
  /** What a Tile may be drawn from: a picture, or a 3D model. */
  tile: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'model/gltf-binary'],
  any: Object.keys(FILE_TYPES),
} as const satisfies Record<string, readonly string[]>
export type FileKind = keyof typeof FILE_KINDS

/**
 * A member's file's link where PlayTable stands in for the platform: `files/`, the member's folder, the file's path with
 * each name written as a link writes it, and the signature that lets whoever holds the link read that one file.
 */
export const STAND_IN_LINK = /^files\/[A-Za-z0-9_-]{1,200}(?:\/[A-Za-z0-9][A-Za-z0-9%._()-]{0,299}){1,8}\?s=[0-9a-f]{64}$/

/**
 * The most a 3D model a Tile is drawn as may be, as the owner set (2026-11-28): its bytes and its triangles. A member's model
 * past either, or one that points to files outside itself, is drawn as a box, so it cannot slow other members' browsers or
 * make them fetch from anywhere else.
 */
export const MODEL_MOST_BYTES = 20 * 1024 * 1024
export const MODEL_MOST_TRIANGLES = 200_000
/** A model of the catalog PlayTable ships, by its path among the app's own files: a pack's folder, and the model's name. */
export const CATALOG_MODEL = /^kenney\/[a-z0-9-]{1,60}\/models\/[a-z0-9-]{1,60}\.glb$/
