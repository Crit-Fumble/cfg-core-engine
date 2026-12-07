import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CreatureDef } from '../types/creature.ts'
import { creatureOf, tokenOf } from './tokens.ts'

test('a creature\'s token settings are kept on its Foundry token, as its texture\'s scale and its ring, and read back', () => {
  const wolf: CreatureDef = {
    id: 'wolf', name: 'Wolf', kind: 'animal', x: 2, y: 3, facing: 0, speed: 40, events: [],
    style: { scale: 1.25, ring: { enabled: false, colors: { background: '#112233' } } },
  }
  const token = tokenOf(wolf, null)
  assert.deepEqual([token.texture, token.ring], [{ scaleX: 1.25, scaleY: 1.25 }, { enabled: false, colors: { background: '#112233' } }])
  assert.deepEqual(creatureOf(token, null).style, wolf.style)
  assert.equal(creatureOf(tokenOf({ ...wolf, style: undefined } as CreatureDef, null), null).style, undefined, 'none for none')
})
