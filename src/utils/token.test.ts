import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RING_COLORS } from '../config/token.ts'
import { drawnStyle } from './token.ts'

test('a token\'s ring is on by default for a 1-Bit Pack actor and off for any other picture, as Foundry\'s; its settings win', () => {
  const sprite = 'kenney/1-bit-pack/actors/horse.png'
  assert.deepEqual(drawnStyle(sprite, undefined), { scale: 1, ring: true, ringColor: RING_COLORS.ring, background: RING_COLORS.background, subject: 1 })
  assert.equal(drawnStyle('files/u/me/hero.png', undefined).ring, false, 'a picture with its own outline stands as it is')
  assert.deepEqual(drawnStyle(sprite, { scale: 1.5, ring: { enabled: false } }), { ...drawnStyle(sprite, undefined), scale: 1.5, ring: false })
  const colored = drawnStyle('files/u/me/hero.png', { ring: { enabled: true, colors: { ring: '#ff0000' }, subject: { scale: 0.8 } } })
  assert.deepEqual([colored.ring, colored.ringColor, colored.background, colored.subject], [true, '#ff0000', RING_COLORS.background, 0.8])
})
