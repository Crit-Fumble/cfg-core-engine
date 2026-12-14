import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GameMap } from '../types/map/map.ts'
import { testMap } from '../testing/maps.ts'
import { ofType } from '../testing/system.ts'
import { contentOf, EAST, GM, makeWorld, ROOM } from '../testing/world.ts'

/** A moor of mile-wide hexes with a bog in it, where an hour's journey rolls the tables for encounters on the way. */
const MOOR: GameMap = {
  ...testMap({ id: 'moor', legend: { '.': 'floor', 'b': 'bog' }, rows: ['......', '....b.', '......'] }),
  grid: { type: 'hex' as const, distance: 1, units: 'mi' as const },
  encounters: { tables: ['wilds'], countries: { swamp: ['bog-folk'] } },
}
const HOUR_MS = 3_600_000
const PARTY = { id: 'delvers', name: 'The Delvers' }

/** A party of two riding its token across the moor, the room the scene its encounters come in, and the tables each roll asked. */
function partyOnTheMoor(room: GameMap = ROOM, drawn: string | null = 'room') {
  const made = makeWorld(contentOf(MOOR, room))
  const rolled: (readonly string[])[] = []
  made.world.roads.roller = (_player, tables) => {
    rolled.push(tables)
    return drawn
  }
  const copy = room.instance ? { key: 'delvers', name: 'The Delvers' } : undefined
  const ada = made.join('ada', { party: { ...PARTY, role: 'game_master' }, ...(copy ? { copy } : {}) })
  const bo = made.join('bo', { party: { ...PARTY, role: 'player' }, ...(copy ? { copy } : {}) })
  return { ...made, rolled, ada, bo }
}

test('an hour\'s journey rolls the hex\'s tables: a Scene drawn takes everyone riding into it, each its own token where it arrives', () => {
  const { world, rolled, ada, bo } = partyOnTheMoor()
  const at = world.at(ada.id)
  ada.step(2, 1, EAST)
  assert.deepEqual(rolled, [['wilds']], 'one roll for the hour, on the map\'s tables')
  for (const each of [ada, bo]) {
    const player = world.seats.player(each.id)!
    assert.equal(player.place.map.id, 'room', 'each goes into the encounter\'s scene')
    assert.equal(player.riding, null, 'walking its own token')
    assert.deepEqual(player.road, { world: 'test', scene: 'moor', level: 0, at: { x: 2, y: 1 } }, 'and keeps the hex it left')
  }
  assert.notDeepEqual(world.at(ada.id), at)
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === ada.id && line.text === 'comes upon an encounter on the way.'))
  assert.equal(ofType(bo.inbox, 'travel').at(-1)?.travel?.road, true, 'and may go back on the road')
})

test('back on the road, the first back is the party\'s token on the hex it left and the rest board it', () => {
  const { world, ada, bo } = partyOnTheMoor()
  ada.step(2, 1, EAST)
  bo.say({ t: 'road.back' })
  const [a, b] = [world.seats.player(ada.id)!, world.seats.player(bo.id)!]
  assert.equal(b.place.map.id, 'moor')
  assert.deepEqual(world.at(bo.id), { ...world.at(bo.id), x: 2, y: 1 })
  assert.equal(b.riding?.name, 'The Delvers', 'the first back is the token')
  assert.equal(b.road, null)
  assert.equal(ofType(bo.inbox, 'travel').at(-1)?.travel?.road, false)
  ada.say({ t: 'road.back' })
  assert.equal(a.riding?.id, b.riding?.id, 'the next boards it')
  assert.deepEqual([world.at(ada.id)?.x, world.at(ada.id)?.y], [2, 1])
})

test('a country\'s own tables roll for its hexes in place of the map\'s; a roll that draws no scene leaves the token on its way', () => {
  const { world, rolled, ada, wait } = partyOnTheMoor(ROOM, null)
  ada.step(2, 1, EAST)
  wait(HOUR_MS)
  ada.step(3, 1, EAST)
  wait(4 * HOUR_MS)
  ada.step(4, 1, EAST)
  assert.deepEqual(rolled.slice(0, 2), [['wilds'], ['wilds']])
  assert.ok(rolled.slice(2).every(tables => tables[0] === 'bog-folk') && rolled.length > 2, JSON.stringify(rolled))
  assert.equal(world.seats.player(ada.id)?.place.map.id, 'moor')
})

test('one who directs the scene starts an encounter at any time; told why where none comes', () => {
  const { world, ada, bo, join } = partyOnTheMoor()
  const gm = join('gm', { ...GM, scene: 'room' })
  gm.say({ t: 'road.encounter', id: gm.id })
  assert.match(ofType(gm.inbox, 'notice').at(-1)?.text ?? '', /Only a token on a map travelers cross/)
  bo.say({ t: 'road.encounter', id: ada.id })
  assert.equal(world.seats.player(ada.id)?.place.map.id, 'moor', 'a player may not')
  world.roads.roller = () => null
  gm.say({ t: 'road.encounter', id: bo.id })
  assert.equal(ofType(gm.inbox, 'notice').at(-1)?.text, 'The tables drew no encounter scene.')
  world.roads.roller = () => 'room'
  gm.say({ t: 'road.encounter', id: bo.id })
  assert.deepEqual([ada, bo].map(each => world.seats.player(each.id)?.place.map.id), ['room', 'room'], 'the whole token goes')
})

test('nobody goes back on the road while a fight holds them, and the instanced copy they leave goes from play', () => {
  const { world, ada, bo, join } = partyOnTheMoor({ ...ROOM, instance: true })
  ada.step(2, 1, EAST)
  const copy = world.seats.player(ada.id)!.place.map.id
  assert.match(copy, /^room~/, 'into the party\'s copy')
  const gm = join('gm', { ...GM, scene: copy })
  for (const each of [ada, bo]) gm.say({ t: 'combat', id: each.id, on: true })
  gm.say({ t: 'encounter.begin' })
  bo.say({ t: 'road.back' })
  assert.equal(ofType(bo.inbox, 'notice').at(-1)?.text, 'Not while the fight goes on.')
  gm.say({ t: 'encounter.end' })
  bo.say({ t: 'road.back' })
  assert.equal(world.scenes.copies('test').length, 1, 'a copy anyone is in stays')
  gm.say({ t: 'go', world: 'test', scene: 'moor', level: 0 })
  ada.say({ t: 'road.back' })
  assert.deepEqual(world.scenes.copies('test'), [], 'the last one out, it goes')
})

test('a way on a hex takes everyone riding the token, each its own token where it comes out', () => {
  const linked: GameMap = { ...MOOR, encounters: undefined, ways: [{ id: 'barrow', kind: 'stairs', at: { x: 2, y: 1, level: 0 }, to: { scene: 'room' } }] }
  const { world, join } = makeWorld(contentOf(linked, ROOM))
  const ada = join('ada', { party: { ...PARTY, role: 'game_master' } })
  const bo = join('bo', { party: { ...PARTY, role: 'player' } })
  ada.step(2, 1, EAST)
  const [a, b] = [world.seats.player(ada.id)!, world.seats.player(bo.id)!]
  assert.deepEqual([a.place.map.id, b.place.map.id], ['room', 'room'])
  assert.deepEqual([a.riding, b.riding], [null, null], 'each its own token')
  assert.ok(ofType(bo.inbox, 'zone').at(-1)?.actors.some(each => each.id === ada.id && !each.group), 'seen there as one')
})
