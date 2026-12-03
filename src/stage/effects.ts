/**
 * Visual effects an event plays for a moment on the map (owner, 2026-11-26: Warcraft III's Effects;
 * protocol `effect`): a burst of specks at a point, each kind its color and way of moving, sparks
 * flying out, flame and smoke rising, frost and mist spreading low, a flash of light swelling, all fading
 * as they go. One who prefers less motion sees each as a short glow that does not move.
 */
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Points, PointsMaterial, type Object3D } from 'three'
import type { VisualEffect } from '../models/events.ts'

type Look = { color: number; count: number; size: number; rise: number; spread: number; ms: number }

const LOOKS: Readonly<Record<VisualEffect, Look>> = {
  sparks: { color: 0xffd36b, count: 40, size: 0.12, rise: 0.8, spread: 1.4, ms: 900 },
  flame: { color: 0xff7a2f, count: 60, size: 0.2, rise: 1.6, spread: 0.5, ms: 1200 },
  smoke: { color: 0x9a9aa8, count: 50, size: 0.35, rise: 1.4, spread: 0.7, ms: 1800 },
  frost: { color: 0xbfe6ff, count: 60, size: 0.14, rise: 0.2, spread: 1.6, ms: 1400 },
  flash: { color: 0xffffff, count: 30, size: 0.5, rise: 0.4, spread: 0.6, ms: 500 },
  mist: { color: 0xd8e4f0, count: 70, size: 0.4, rise: 0.1, spread: 2.2, ms: 2200 },
}

/** How many effects have been played, each shown under a name of its own. */
let played = 0

/**
 * Plays an effect at a point of the map: `show` puts the specks there under a name of their own (or
 * takes them away with null), asked again each frame to draw them.
 */
export function playEffect(
  effect: VisualEffect, at: { x: number; y: number }, showExtra: (name: string, object: Object3D | null) => void, still = false,
): void {
  const look = LOOKS[effect]
  const name = `effect-${++played}`
  const show = (object: Object3D | null): void => showExtra(name, object)
  const ways: number[] = []
  const positions = new Float32Array(look.count * 3)
  for (let speck = 0; speck < look.count; speck++) {
    // scan-ok math-random: where a speck of light flies, nothing secret
    const turn = Math.random() * Math.PI * 2
    // scan-ok math-random: where a speck of light flies, nothing secret
    const out = Math.random() * look.spread
    // scan-ok math-random: where a speck of light flies, nothing secret
    ways.push(Math.cos(turn) * out, look.rise * (0.5 + Math.random() / 2), Math.sin(turn) * out)
  }
  const shape = new BufferGeometry()
  shape.setAttribute('position', new Float32BufferAttribute(positions, 3))
  const skin = new PointsMaterial({ color: look.color, size: look.size, transparent: true, depthWrite: false, blending: AdditiveBlending })
  const specks = new Points(shape, skin)
  specks.position.set(at.x, 0.3, at.y)
  specks.raycast = () => {}
  const started = performance.now()
  const frame = (now: number): void => {
    const done = Math.min(1, (now - started) / look.ms)
    const moved = still ? 0 : done
    for (let speck = 0; speck < look.count; speck++) {
      positions[speck * 3] = ways[speck * 3]! * moved
      positions[speck * 3 + 1] = ways[speck * 3 + 1]! * moved
      positions[speck * 3 + 2] = ways[speck * 3 + 2]! * moved
    }
    shape.attributes.position!.needsUpdate = true
    skin.opacity = 1 - done
    if (done < 1) {
      show(specks)
      requestAnimationFrame(frame)
      return
    }
    show(null)
    shape.dispose()
    skin.dispose()
  }
  requestAnimationFrame(frame)
}
