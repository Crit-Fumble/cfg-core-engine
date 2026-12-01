import assert from 'node:assert/strict'
import { test } from 'node:test'
import { testMap } from '../src/testing/maps.ts'
import { History } from '../src/world/kept.ts'
import { ofType } from '../src/testing/system.ts'
import { ROOM, contentOf, makeWorld } from '../src/testing/world.ts'

/** A second world, the Yard, beside the test world's Room. */
const YARD = testMap({ id: 'yard', world: 'other', name: 'Yard', legend: { '.': 'floor', '#': 'wall' }, rows: ['#####', '#...#', '#####'] })
/** One who directs the test world and plays in the other. */
const DIRECTS_TEST = { gm: true, admin: false, reach: { test: 'gamemaster', other: 'player' } } as const

test('what one who directs a world does to another world goes by their role there: no role given, no rest granted', () => {
  const { world, join } = makeWorld(contentOf(ROOM, YARD))
  const bo = join('bo', { world: 'other', scene: 'yard' })
  const gm = join('gm', DIRECTS_TEST)
  gm.say({ t: 'role.give', id: bo.id, role: 'gamemaster' })
  assert.equal(ofType(gm.inbox, 'notice').at(-1)?.text, 'Only a Game Master or an Assistant GM changes roles.')
  assert.equal(world.seats.roleOf(bo.id), 'player', 'Bo is a Player in the Yard still')
  const ada = join('ada')
  gm.say({ t: 'role.give', id: ada.id, role: 'trusted' })
  assert.equal(world.seats.roleOf(ada.id), 'trusted', 'in their own world, they give it')
  gm.say({ t: 'rest', id: bo.id, kind: 'long' })
  assert.ok(!ofType(bo.inbox, 'log').some(line => line.id === bo.id && /rest/.test(line.text)), 'nor rest one of another world')
})

test('a chat message is changed only by its author or one who directs its world; clearing a log clears that world\'s alone', () => {
  const { join } = makeWorld(contentOf(ROOM, YARD), {}, undefined, undefined, [4])
  const bo = join('bo', { world: 'other', scene: 'yard' })
  const gm = join('gm', DIRECTS_TEST)
  bo.say({ t: 'chat', text: '/r 1d6', rollMode: 'publicroll' })
  const said = ofType(bo.inbox, 'chat').at(-1)?.message
  assert.ok(said, 'Bo said it')
  gm.say({ t: 'chat.delete', id: said.id })
  assert.ok(!ofType(bo.inbox, 'chat.deleted').length, 'one who directs another world deletes nothing of the Yard\'s')
  const history = new History([], () => undefined)
  const line = { t: 'log', id: 'x', text: 'waves.' } as const
  history.remember({ world: 'test', id: 'room', level: 0 }, line)
  history.remember({ world: 'other', id: 'yard', level: 0 }, line)
  history.clear('test')
  assert.deepEqual([history.on({ world: 'test', id: 'room', level: 0 }).length, history.on({ world: 'other', id: 'yard', level: 0 }).length], [0, 1])
})
