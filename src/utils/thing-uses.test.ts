import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Interaction } from '../types/map/map.ts'
import { TEST_TILES } from '../testing/maps.ts'
import { eventsOf, interactionsOf, isShut, thingState, usesNow } from './thing-uses.ts'

const names = (uses: readonly Interaction[]): string[] => uses.map(each => each.name)

test('a thing does what its tile comes with, as it stands: a closed gate opens, an open one closes', () => {
  const [closed, open] = [{ tile: 'gate' }, { tile: 'gate-open' }]
  assert.deepEqual([thingState(closed, TEST_TILES), thingState(open, TEST_TILES)], ['closed', 'open'])
  assert.deepEqual(names(interactionsOf(closed, TEST_TILES)), ['Open', 'Close'], 'it comes with both')
  assert.deepEqual([names(usesNow(closed, TEST_TILES)), names(usesNow(open, TEST_TILES))], [['Open'], ['Close']])
  assert.deepEqual(eventsOf(closed, TEST_TILES).map(each => each.id), ['open', 'close'])
  assert.deepEqual(interactionsOf({ tile: 'chest' }, TEST_TILES), [], 'a tile that comes with nothing')
  assert.deepEqual(interactionsOf({ tile: 'no-such-tile' }, TEST_TILES), [])
})

test('a thing\'s own replace what its tile comes with, each list apart, and an empty one leaves nothing', () => {
  const kick: Interaction = { id: 'kick', name: 'Kick', kind: 'utilize' }
  assert.deepEqual(names(usesNow({ tile: 'gate', interactions: [kick] }, TEST_TILES)), ['Kick'])
  assert.deepEqual(names(usesNow({ tile: 'gate-open', interactions: [kick] }, TEST_TILES)), ['Kick'], 'one that names no state is offered in both')
  assert.deepEqual(usesNow({ tile: 'gate', interactions: [] }, TEST_TILES), [])
  assert.deepEqual(eventsOf({ tile: 'gate', events: [] }, TEST_TILES), [])
})

test('a box is shut until it is opened, but not one with no way to open it', () => {
  assert.equal(isShut({ tile: 'box' }, TEST_TILES), true)
  assert.equal(isShut({ tile: 'box-open' }, TEST_TILES), false)
  assert.equal(isShut({ tile: 'box', interactions: [] }, TEST_TILES), false)
  assert.equal(isShut({ tile: 'chest' }, TEST_TILES), false)
})
