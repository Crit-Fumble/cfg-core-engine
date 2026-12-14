import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Thing } from '../types/map/map.ts'
import { token } from './schemas/tokens.ts'
import { thingOfToken, tokenOfThing } from './props.ts'

test('a container\'s hoard is kept on its prop\'s token under PlayTable\'s flags, checked as table ids, and read back', () => {
  const chest: Thing = { id: 'chest', tile: 'chest', x: 2.5, y: 1.5, container: true, items: [{ name: 'Stick', count: 2 }], hoard: ['gems', 'gems'] }
  const kept = tokenOfThing(chest, null, 'Chest')
  assert.deepEqual(kept.flags?.playtable.hoard, ['gems', 'gems'])
  assert.ok(token.safeParse(kept).success, 'a scene file takes it')
  assert.deepEqual(thingOfToken(kept, null).hoard, ['gems', 'gems'])
  assert.equal(tokenOfThing({ ...chest, hoard: undefined }, null, 'Chest').flags?.playtable.hoard, undefined, 'none for none')
  const odd = { ...kept, flags: { playtable: { ...kept.flags!.playtable, hoard: ['../gems'] } } }
  assert.equal(token.safeParse(odd).success, false, 'a table is named by its id alone')
})
