/** A member's files (shared/constants/files.ts), as plain functions of their names and paths. */
import { FILE_KINDS, FILE_MAX_DEPTH, FILE_SEGMENT, FILE_TYPES, STAND_IN_LINK, type FileKind } from '../constants/files.ts'

/** A path's names, `maps/day.webp` as two; none for the member's folder itself; null for a path that is no path of names. */
export function fileSegments(path: string): string[] | null {
  const names = path.split('/').filter(Boolean)
  return names.length <= FILE_MAX_DEPTH && names.every(name => FILE_SEGMENT.test(name)) ? names : null
}

/** The type a file of this name is kept as, by its ending; null for one that is not kept. */
export function fileTypeOf(name: string): string | null {
  const ending = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  return Object.entries(FILE_TYPES).find(([, endings]) => endings.includes(ending))?.[0] ?? null
}

/** Whether a file of this name is of a kind a File Picker asks for. */
export const isFileKind = (name: string, kind: FileKind): boolean => (FILE_KINDS[kind] as readonly string[]).includes(fileTypeOf(name) ?? '')

/** A link's path as it is written in a link: each name as a link writes it. */
export const linkPathOf = (names: readonly string[]): string => names.map(encodeURIComponent).join('/')

/** The name of the file a link reads, as its member named it; null for no file's link. */
export function fileNameOf(link: string): string | null {
  if (!isFileLink(link)) return null
  const path = link.slice(0, link.indexOf('?'))
  return decodeURIComponent(path.slice(path.lastIndexOf('/') + 1))
}

/** Whether a value is a member's file's link, of a kind if one is asked for, by its ending. */
export function isFileLink(value: unknown, kind: FileKind = 'any'): value is string {
  if (typeof value !== 'string' || !STAND_IN_LINK.test(value)) return false
  const path = value.slice(0, value.indexOf('?'))
  return isFileKind(path.slice(path.lastIndexOf('/') + 1), kind)
}

/**
 * A name a member's file may have, made from one a device gave it: what a name may not hold becomes a hyphen, it starts
 * with a letter or a digit, and it keeps its ending within the most a name may be long.
 */
export function tidyFileName(given: string): string {
  const cleaned = given.normalize('NFKD').replace(/[^A-Za-z0-9 ._()-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '')
  const dot = cleaned.lastIndexOf('.')
  const [stem, ending] = dot > 0 ? [cleaned.slice(0, dot), cleaned.slice(dot).toLowerCase()] : [cleaned, '']
  return `${(stem || 'file').slice(0, 100 - ending.length)}${ending}`
}
