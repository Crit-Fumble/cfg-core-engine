import assert from 'node:assert/strict'
import { test } from 'node:test'
import { testMap } from '../src/testing/maps.ts'
import { ofType } from '../src/testing/system.ts'
import { EAST, GM, ROUND_MS, WALK_MS, contentOf, makeWorld } from '../src/testing/world.ts'

/** A room with a chasm 10 feet deep two squares wide across its middle, and no level below; characters arrive at its west side. */
const ROOM = testMap({
  id: 'room', legend: { '.': 'floor', '#': 'wall', 'v': 'chasm' },
  rows: ['#########', '#...vv..#', '#...vv..#', '#...vv..#', '#########'],
  spawn: { x: 3, y: 2 },
})

test('nobody walks into a chasm; one put in it stands on its floor, walks along it, and climbs out up its side', () => {
  const { world, join, wait } = makeWorld(contentOf(ROOM))
  const ada = join('ada')
  ada.step(4, 2, EAST)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 2, facing: EAST }, 'stepping into it goes nowhere')
  join('gm', GM).say({ t: 'place', id: ada.id, x: 4, y: 2 })
  assert.equal(world.heightOf(ada.id), -10, 'put in it, on its floor')
  wait(WALK_MS)
  ada.say({ t: 'move', x: 5, y: 2, facing: EAST })
  wait(WALK_MS)
  assert.deepEqual([world.at(ada.id)?.x, world.heightOf(ada.id)], [5, -10], 'along its floor')
  // A step up its east side, a climb, and out onto the ground.
  ada.say({ t: 'move', x: 5, y: 2, facing: EAST, elevation: -5 })
  wait(2 * WALK_MS)
  assert.equal(ofType(ada.inbox, 'pace').at(-1)?.action, 'climb', 'up its side, climbing')
  ada.say({ t: 'move', x: 6, y: 2, facing: EAST })
  wait(WALK_MS)
  assert.deepEqual([world.at(ada.id)?.x, world.heightOf(ada.id), ofType(ada.inbox, 'pace').at(-1)?.action], [6, 0, 'walk'])
})

test('one who chooses to climb goes down into a chasm from beside it; a creature sent across it goes round it, or leaps it', () => {
  const { world, join, wait } = makeWorld(contentOf(ROOM))
  const ada = join('ada')
  ada.say({ t: 'movement', action: 'climb' })
  ada.say({ t: 'move', x: 4, y: 2, facing: EAST })
  wait(2 * WALK_MS)
  assert.deepEqual([world.at(ada.id)?.x, world.heightOf(ada.id)], [4, -5], 'a step down its side')
  // Walled round, the room's chasm is crossed only by a leap, as a creature sent over does with a run first.
  const goblin = { id: 'goblin', name: 'Goblin', kind: 'monster' as const, x: 1, y: 2, facing: EAST, speed: 30, events: [] }
  const crossing = makeWorld(contentOf({ ...ROOM, creatures: [goblin] }))
  crossing.join('gm', GM).say({ t: 'go.to', id: 'test/room/goblin', x: 7, y: 2 })
  for (let second = 0; second < 12 && crossing.world.creatureAt('test/room/goblin')?.x !== 7; second++) {
    crossing.wait(WALK_MS)
    crossing.world.tick()
  }
  assert.equal(crossing.world.creatureAt('test/room/goblin')?.x, 7)
  assert.equal(crossing.world.creatureHeight('test/room/goblin'), 0, 'never down in it')
})

test('one that can no longer fly over a chasm falls to its floor, as far down as it is', () => {
  const { world, join, wait } = makeWorld(contentOf(ROOM))
  const ada = join('ada', { state: { flies: true } })
  ada.step(4, 2, EAST)
  wait(WALK_MS)
  assert.deepEqual([world.at(ada.id)?.x, world.heightOf(ada.id)], [4, 0], 'flying over it')
  ;(world.seats.player(ada.id)!.state as { flies?: boolean }).flies = false
  ada.say({ t: 'movement', action: 'walk' })
  assert.equal(world.heightOf(ada.id), -10)
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: ada.id, text: 'falls 10 feet.' })
})

test('a creature or a character shoved into a chasm falls to its floor, and no shove pushes one up out of it', () => {
  const keeper = { id: 'keeper', name: 'Innkeeper', kind: 'npc' as const, x: 3, y: 1, facing: EAST, speed: 30, events: [] }
  const { world, join, run } = makeWorld(contentOf({ ...ROOM, creatures: [keeper] }))
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 1 })
  world.creatures.turn('test/room/keeper', 'friendly')
  ada.say({ t: 'move', x: 2, y: 1, facing: EAST })
  ada.say({ t: 'target', id: 'test/room/keeper' })
  ada.say({ t: 'select', cost: 'go', verb: 'shove' })
  run(ROUND_MS / 1000)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === 'test/room/keeper' && line.text === 'falls 10 feet.'))
  assert.deepEqual([world.creatureAt('test/room/keeper')?.x, world.creatureHeight('test/room/keeper')], [5, -10], 'and along its floor')
  // Bo, shoved in from the west, falls too.
  gm.say({ t: 'place', id: bo.id, x: 3, y: 3 })
  gm.say({ t: 'place', id: ada.id, x: 2, y: 3 })
  ada.say({ t: 'move', x: 2, y: 3, facing: EAST })
  ada.say({ t: 'target', id: bo.id })
  ada.say({ t: 'select', cost: 'go', verb: 'shove' })
  run(ROUND_MS / 1000)
  assert.deepEqual([world.at(bo.id)?.x, world.heightOf(bo.id)], [5, -10])
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === bo.id && line.text === 'falls 10 feet.'))
  // From its floor, the innkeeper is shoved east, up out of it: it stays.
  gm.say({ t: 'place', id: ada.id, x: 4, y: 1 })
  ada.say({ t: 'move', x: 4, y: 1, facing: EAST })
  ada.say({ t: 'target', id: 'test/room/keeper' })
  ada.say({ t: 'select', cost: 'go', verb: 'shove' })
  run(ROUND_MS / 1000)
  assert.deepEqual([world.creatureAt('test/room/keeper')?.x, world.creatureHeight('test/room/keeper')], [5, -10])
})
