import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Thing } from '../types/map/map.ts'
import type { WorldDocument } from '../types/documents.ts'
import { TEST_TILES } from '../testing/maps.ts'
import { token } from './schemas/tokens.ts'
import { propSheet, propsPack, propUuid, thingOfToken, tokenOfThing } from './props.ts'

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

test('the pack has a prop for each thing as it stands closed, and its sheet lists what its tile comes with', () => {
  const pack = propsPack(TEST_TILES)
  const gates = pack.documents.filter(doc => doc.name === 'Gate')
  assert.deepEqual(gates.map(doc => `Compendium.${pack.id}.Actor.${doc._id}`), [propUuid('gate')], 'none for the open one')
  assert.deepEqual(propSheet(gates[0]!, TEST_TILES).sections.map(section => section.items), [undefined, ['Open', 'Close'], ['open', 'close']])
})

test('a thing whose every action was taken away keeps none, though its tile or its Actor comes with some', () => {
  const playtable = { tile: 'gate', interactions: [{ id: 'kick', name: 'Kick', kind: 'utilize' }] }
  const actor = { _id: 'worldGate0000001', name: 'Old Gate', type: 'playtable.prop', flags: { playtable } } as unknown as WorldDocument
  const gate: Thing = { id: 'gate', tile: 'gate', x: 2.5, y: 1.5 }
  const back = (thing: Thing, through: WorldDocument | null): Thing => thingOfToken(token.parse(tokenOfThing(thing, through, 'Gate')), through)
  for (const through of [null, actor]) assert.deepEqual(back({ ...gate, interactions: [], events: [] }, through).interactions, [])
  assert.equal(back(gate, null).interactions, undefined, 'one never changed does what its tile comes with, whatever that is')
  assert.deepEqual(back(gate, actor).interactions?.map(each => each.name), ['Kick'])
  const opens: Thing['interactions'] = [{ id: 'open', name: 'Open', kind: 'interact', when: 'closed' }]
  assert.deepEqual(back({ ...gate, interactions: opens }, null).interactions, opens, 'with the state each is for')
})
