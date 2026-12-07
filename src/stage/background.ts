/**
 * A level's background picture (owner, 2026-11-28: as a Foundry level's), laid flat over the level's
 * whole box as Foundry fills a scene with its background, under the grid, and seen only on the squares
 * that are drawn, as the ground is. It is lit as the ground is, and until it loads the ground shows its
 * own color.
 */
import { BufferGeometry, Float32BufferAttribute, MeshLambertMaterial, SRGBColorSpace, TextureLoader, type Texture } from 'three'
import type { GameMap } from '../types/map/map.ts'
import { mapSize } from '../utils/map.ts'
import { appUrl } from '../dom/url.ts'

export type Background = { geometry: BufferGeometry; material: MeshLambertMaterial; dispose(): void }

/**
 * The background of a map's level over its drawn squares (`squares`, one flat shape on the ground), the picture's corners on
 * the corners of the level's box; `loaded` is told once the picture is there to draw. Null for a level with none.
 */
export function backgroundOf(map: GameMap, squares: BufferGeometry, loaded: () => void): Background | null {
  if (!map.background) return null
  const { width, height } = mapSize(map)
  const geometry = squares.clone()
  const corners = geometry.getAttribute('position')
  const uvs: number[] = []
  // North at the top of the picture: x across from its left, the rows down from its top.
  for (let at = 0; at < corners.count; at++) uvs.push(corners.getX(at) / width, 1 - corners.getZ(at) / height)
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  const material = new MeshLambertMaterial({ color: map.tiles[map.ground]?.color ?? 0xffffff })
  let texture: Texture | null = null
  let gone = false
  new TextureLoader().load(appUrl(map.background.src).href, made => {
    if (gone) return void made.dispose()
    made.colorSpace = SRGBColorSpace
    texture = made
    material.map = made
    material.color.set(0xffffff)
    material.needsUpdate = true
    loaded()
  })
  return {
    geometry, material,
    dispose() {
      gone = true
      texture?.dispose()
      geometry.dispose()
      material.dispose()
    },
  }
}
