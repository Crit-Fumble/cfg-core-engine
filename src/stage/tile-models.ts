/**
 * The 3D models Tiles are drawn as (utils/models.ts), each loaded once for the page and shared by every Tile of it.
 * A member's model is read as bytes, never more than the most one may be, and checked before anything loads it, so it is
 * drawn only when it holds all it needs within the caps; the catalog's are the app's own files, loaded as they are. The
 * catalog's models are listed from the packs the game ships (tools/kenney.ts writes their index).
 */
import type { Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MODEL_MOST_BYTES } from '../constants/files.ts'
import { MODEL_TOO_LARGE, isCatalogModel, modelRefusal } from '../utils/models.ts'
import { appUrl } from '../dom/url.ts'

/** A Tile's model as loaded: the model, or why it is drawn as a box instead. */
type TileModel = { model: Object3D } | { refused: string }
/** A pack of the catalog with its models, by name. */
export type CatalogPack = { folder: string; name: string; models: string[] }

const DID_NOT_LOAD = 'It did not load.'
const gltf = new GLTFLoader()
const models = new Map<string, Promise<TileModel>>()
let packs: Promise<CatalogPack[]> | null = null

/** A file's bytes, read no further than the most a model may be; why not, for one that is larger or does not load. */
async function bytesOf(url: string): Promise<Uint8Array | string> {
  // scan-ok fetch-url: the source is one of the two shapes isModelSource allows, both on this origin
  const response = await fetch(url).catch(() => null)
  if (!response?.ok || !response.body) return DID_NOT_LOAD
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MODEL_MOST_BYTES) {
      void reader.cancel()
      return MODEL_TOO_LARGE
    }
    parts.push(value)
  }
  const bytes = new Uint8Array(total)
  let at = 0
  for (const part of parts) {
    bytes.set(part, at)
    at += part.byteLength
  }
  return bytes
}

async function load(src: string): Promise<TileModel> {
  const url = appUrl(src).href
  if (isCatalogModel(src)) return gltf.loadAsync(url).then(loaded => ({ model: loaded.scene }), () => ({ refused: DID_NOT_LOAD }))
  const bytes = await bytesOf(url)
  if (typeof bytes === 'string') return { refused: bytes }
  const refused = modelRefusal(bytes)
  if (refused) return { refused }
  return gltf.parseAsync(bytes.buffer as ArrayBuffer, '').then(loaded => ({ model: loaded.scene }), () => ({ refused: DID_NOT_LOAD }))
}

/** A Tile's model, loaded once for the page. */
export function tileModel(src: string): Promise<TileModel> {
  let loading = models.get(src)
  if (!loading) {
    loading = load(src)
    models.set(src, loading)
  }
  return loading
}

/** The catalog's packs that hold models, with them; none in a copy of the game without the art. */
export function catalogPacks(): Promise<CatalogPack[]> {
  // scan-ok fetch-url: one fixed file of the client's own
  packs ??= fetch(appUrl('kenney/index.json').href)
    .then(response => (response.ok ? response.json() : []))
    .then((listed: (CatalogPack & { inGame: boolean })[]) =>
      listed.filter(pack => pack.inGame && pack.models.length).map(({ folder, name, models: names }) => ({ folder, name, models: names })))
    .catch(() => [])
  return packs
}

/** A catalog model's source, as a Tile holds it. */
export const catalogModelSource = (folder: string, model: string): string => `kenney/${folder}/models/${model}.glb`
