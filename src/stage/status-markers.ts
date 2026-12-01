/**
 * A character's or a creature's conditions drawn over it, as Foundry draws a token's status effects (owner, 2026-11-29):
 * each condition's icon in a row above its head, always facing the camera, a little dark disc behind each so it reads on
 * any floor. They stand upright over the pawn whether it stands or lies.
 */
import { Group, SRGBColorSpace, Sprite, SpriteMaterial, TextureLoader, type Texture } from 'three'

/** How wide each marker is, and the gap between them, in squares. */
const MARKER = 0.3
const GAP = 0.04
/** How far over a pawn's height the row stands, in squares. */
const OVER = 0.25

const loader = new TextureLoader()
const textures = new Map<string, Texture>()

/** An icon's picture, loaded once and shared; `loaded` is told as it arrives, to draw a frame. */
function textureOf(icon: string, loaded: () => void): Texture {
  const known = textures.get(icon)
  if (known) return known
  const texture = loader.load(icon, loaded)
  texture.colorSpace = SRGBColorSpace
  textures.set(icon, texture)
  return texture
}

/** The row of markers for these icons' addresses over a pawn `height` squares tall; `loaded` as their pictures arrive. */
export function statusMarkers(icons: readonly string[], height: number, loaded: () => void): Group {
  const row = new Group()
  row.name = 'status-markers'
  const width = icons.length * MARKER + (icons.length - 1) * GAP
  icons.forEach((icon, index) => {
    const x = -width / 2 + MARKER / 2 + index * (MARKER + GAP)
    const disc = new Sprite(new SpriteMaterial({ color: 0x1b1325, transparent: true, opacity: 0.8, depthTest: false }))
    disc.scale.setScalar(MARKER * 1.15)
    disc.position.set(x, height + OVER, 0)
    disc.renderOrder = 10
    const mark = new Sprite(new SpriteMaterial({ map: textureOf(icon, loaded), transparent: true, depthTest: false }))
    mark.scale.setScalar(MARKER * 0.8)
    mark.position.set(x, height + OVER, 0)
    mark.renderOrder = 11
    row.add(disc, mark)
  })
  return row
}
