/**
 * The 3D models a Tile may be drawn as (constants/files.ts): one of a member's `.glb` files, or one of the catalog's;
 * and the check a member's model is given before anything loads it, read from the file's own glTF header and JSON chunk:
 * that it is a glTF 2 binary, holds every buffer and picture inside itself (a `data:` link at most), and is within the
 * caps. The catalog's own models are the app's files, loaded as they are.
 */
import { SPRITE_PICTURE } from '../constants/sprites.ts'
import { CATALOG_MODEL, MODEL_MOST_BYTES, MODEL_MOST_TRIANGLES } from '../constants/files.ts'
import { isFileLink } from './files.ts'

/** Whether a Tile's source is a model of the catalog. */
export const isCatalogModel = (src: string): boolean => CATALOG_MODEL.test(src)

/** Whether a Tile's source is a 3D model: a member's, or the catalog's. */
export const isModelSource = (src: string): boolean => isCatalogModel(src) || isFileLink(src, 'model')

/** Whether a Tile or a prop may be drawn from a source: a member's picture or model, or a model of the catalog. */
export const isArtSource = (src: unknown): src is string =>
  isFileLink(src, 'image') || (typeof src === 'string' && (isModelSource(src) || SPRITE_PICTURE.test(src)))

/** What a Tile is drawn from, named as a builder reads it: its file's name, or its catalog model's. */
export function tileSourceName(src: string): string {
  const path = src.split('?')[0] ?? src
  const name = path.slice(path.lastIndexOf('/') + 1)
  return decodeURIComponent(isCatalogModel(src) ? name.replace(/\.glb$/, '') : name)
}

const GLB_MAGIC = 0x46546c67
const GLB_VERSION = 2
const JSON_CHUNK = 0x4e4f534a
const HEADER_BYTES = 12
const CHUNK_HEADER_BYTES = 8
const MB = 1024 * 1024
/** glTF's primitive modes: triangles, a strip and a fan; every other mode draws points or lines. */
const MODE = { triangles: 4, strip: 5, fan: 6 } as const

type Json = Record<string, unknown>
const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** The triangles one primitive draws, from the count of its indices, or of its points when it has none. */
function trianglesOf(primitive: unknown, accessors: unknown[]): number {
  if (!isJson(primitive)) return 0
  const mode = primitive.mode ?? MODE.triangles
  const at = primitive.indices ?? (isJson(primitive.attributes) ? primitive.attributes.POSITION : undefined)
  const accessor = typeof at === 'number' ? accessors[at] : undefined
  const count = isJson(accessor) && typeof accessor.count === 'number' && Number.isFinite(accessor.count) ? Math.max(0, accessor.count) : 0
  if (mode === MODE.triangles) return Math.floor(count / 3)
  return mode === MODE.strip || mode === MODE.fan ? Math.max(0, count - 2) : 0
}

/** Why a member's model past the most bytes one may be is not loaded. */
export const MODEL_TOO_LARGE = `It is larger than ${MODEL_MOST_BYTES / MB} MB.`

/** Why a member's model is not loaded, from its bytes; null for one within every cap that holds all it needs. */
export function modelRefusal(bytes: Uint8Array): string | null {
  if (bytes.byteLength > MODEL_MOST_BYTES) return MODEL_TOO_LARGE
  const notGlb = 'It is not a glTF 2 binary (.glb) file.'
  if (bytes.byteLength < HEADER_BYTES + CHUNK_HEADER_BYTES) return notGlb
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(4, true) !== GLB_VERSION) return notGlb
  const length = view.getUint32(HEADER_BYTES, true)
  const start = HEADER_BYTES + CHUNK_HEADER_BYTES
  if (view.getUint32(HEADER_BYTES + 4, true) !== JSON_CHUNK || start + length > bytes.byteLength) return notGlb
  let json: unknown
  try {
    json = JSON.parse(new TextDecoder().decode(bytes.subarray(start, start + length)))
  } catch {
    return notGlb
  }
  if (!isJson(json)) return notGlb
  const outside = [...listOf(json.buffers), ...listOf(json.images)].some(each => isJson(each) && each.uri !== undefined
    && (typeof each.uri !== 'string' || !each.uri.startsWith('data:')))
  if (outside) return 'It points to files outside itself, which are never loaded.'
  // Each node that draws a mesh draws all of its triangles once more.
  const accessors = listOf(json.accessors)
  const meshes = listOf(json.meshes).map(mesh =>
    (isJson(mesh) ? listOf(mesh.primitives) : []).reduce<number>((sum, each) => sum + trianglesOf(each, accessors), 0))
  const triangles = listOf(json.nodes).reduce<number>((sum, node) => sum + (isJson(node) && typeof node.mesh === 'number' ? (meshes[node.mesh] ?? 0) : 0), 0)
  if (triangles > MODEL_MOST_TRIANGLES) return `It has more than ${MODEL_MOST_TRIANGLES.toLocaleString('en-US')} triangles.`
  return null
}
