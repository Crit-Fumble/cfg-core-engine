/**
 * A token on a pawn, as a character stands on the map unless it is given a 3D figure: its token's
 * picture, cut round with a ring or standing as it is, as its style says, always turned to the camera, over a low base that holds its square,
 * a notch on the base's rim pointing the way it faces. A pawn on the move bobs. The picture loads from
 * its address; until it has, or when it cannot, the ring stands empty.
 */
import { CanvasTexture, ConeGeometry, CylinderGeometry, Group, Mesh, MeshLambertMaterial, SRGBColorSpace, Sprite, SpriteMaterial } from 'three'
import { drawnStyle } from '../utils/token.ts'
import { type DrawnStyle } from '../types/token.ts'
import type { Character } from './art.ts'

/**
 * A token is two thirds of its space across (owner, 2026-11-30), so the rest of the square it stands on shows round it, and
 * its base is as wide: radius and height in squares.
 */
const ACROSS = 2 / 3
const BASE = { radius: ACROSS / 2, height: 0.06, color: 0x2a1633 }
const NOTCH = { radius: 0.06, length: 0.12, color: 0xf4f1f8 }
/** The token's width, as its base's, and the gap between its foot and the base, in squares. */
const TOKEN = { across: ACROSS, gap: 0.02 }
const PIXELS = 256
const RING = { width: 12 }
const BOB = { height: 0.035, perSecond: 2 }
/** How clear a pixel of the token is left undrawn: a ring's soft edge stays, what is empty goes. */
const CLEAR = 0.1
/** The widest picture drawn as pixel art, its pixels kept square. */
const PIXEL_ART_MOST = 64

/**
 * The token's picture on a canvas, as its style draws it (models/token.ts): with its ring, cut round inside it over its
 * background, at the ring's subject scale; without, whole and as it is, nothing round it.
 */
function drawToken(canvas: HTMLCanvasElement, picture: HTMLImageElement | null, style: DrawnStyle): void {
  const pen = canvas.getContext('2d')
  if (!pen) return
  const middle = PIXELS / 2
  const inner = middle - RING.width
  pen.clearRect(0, 0, PIXELS, PIXELS)
  pen.save()
  if (style.ring) {
    pen.beginPath()
    pen.arc(middle, middle, inner, 0, Math.PI * 2)
    pen.clip()
    pen.fillStyle = style.background
    pen.fillRect(0, 0, PIXELS, PIXELS)
  }
  if (picture) {
    // Pixel art (the 1-Bit Pack's 2D actors, 16 pixels) stays crisp as it is drawn large.
    pen.imageSmoothingEnabled = picture.naturalWidth > PIXEL_ART_MOST
    // In a ring the picture covers the circle, its middle kept; without one it fits whole.
    const fit = style.ring ? Math.max : Math.min
    const scale = fit(PIXELS / picture.naturalWidth, PIXELS / picture.naturalHeight) * (style.ring ? style.subject : 1)
    const width = picture.naturalWidth * scale
    const height = picture.naturalHeight * scale
    pen.drawImage(picture, middle - width / 2, middle - height / 2, width, height)
  }
  pen.restore()
  if (!style.ring) return
  pen.beginPath()
  pen.arc(middle, middle, inner + RING.width / 2, 0, Math.PI * 2)
  pen.lineWidth = RING.width
  pen.strokeStyle = style.ringColor
  pen.stroke()
}

/** A pawn bearing the token at `picture`, an address, drawn in its style; an empty ring with none. */
export function pawn(picture: string | null, style: DrawnStyle = drawnStyle(null, { ring: { enabled: true } })): Character {
  const root = new Group()
  const base = new Mesh(new CylinderGeometry(BASE.radius, BASE.radius * 1.08, BASE.height, 32), new MeshLambertMaterial({ color: BASE.color }))
  base.position.y = BASE.height / 2
  // The notch points north, the way a pawn at rest faces; the map turns the pawn from there.
  const notch = new Mesh(new ConeGeometry(NOTCH.radius, NOTCH.length, 3), new MeshLambertMaterial({ color: NOTCH.color }))
  notch.rotation.x = -Math.PI / 2
  notch.position.set(0, BASE.height, -BASE.radius)
  const canvas = document.createElement('canvas')
  canvas.width = PIXELS
  canvas.height = PIXELS
  drawToken(canvas, null, style)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  // What is clear in the picture is left undrawn, so it hides nothing behind it, the grid's lines included (owner, 2026-11-30).
  const token = new Sprite(new SpriteMaterial({ map: texture, transparent: true, alphaTest: CLEAR }))
  // Scaled as the token says, it stands on its base all the same.
  const across = TOKEN.across * style.scale
  const at = BASE.height + across / 2 + TOKEN.gap
  token.scale.set(across, across, 1)
  token.position.y = at
  root.add(base, notch, token)
  if (picture) {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => {
      drawToken(canvas, image, style)
      texture.needsUpdate = true
    }
    image.src = picture
  }
  let moving = 0
  let time = 0
  return {
    root,
    move(squaresPerSecond) {
      moving = squaresPerSecond
    },
    update(seconds) {
      time += seconds
      const lift = moving > 0 ? Math.abs(Math.sin(time * Math.PI * BOB.perSecond)) * BOB.height : 0
      token.position.y = at + lift
    },
  }
}
