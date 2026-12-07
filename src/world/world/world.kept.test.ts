import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Thing } from '../../types/map/map.ts'
import { testMap } from '../../testing/maps.ts'
import { floorKey } from '../../utils/map.ts'
import { NOTHING_KEPT } from '../../config/kept.ts'
import type { TableKept } from '../../types/kept.ts'
import type { World } from './world.ts'
import { handle, ofType, testSystem, type TestState } from '../../testing/system.ts'
import { contentOf, EAST, hallWithCreatures, LOOK, makeWorld, ROOM, SOUTH } from '../../testing/world.ts'

const ROOM_CONTENT = contentOf(ROOM)
const ADA = 'ada-character'

/** What a world keeps, read back as its store would give it: through JSON. */
const stored = (kept: TableKept): TableKept => JSON.parse(JSON.stringify(kept)) as TableKept

test('a table keeps where each character was left and how it is, and a world made from that brings them back so', () => {
  const first = makeWorld(ROOM_CONTENT)
  const ada = first.join('ada', { state: { rests: 3 } })
  ada.step(2, 1, EAST)
  const kept = stored(first.world.keep())
  const here = { world: 'test', scene: 'room', level: 0, at: { x: 2, y: 1 }, facing: EAST }
  assert.deepEqual(kept.characters[ADA]?.where, here, 'where it is now, though still here')
  assert.equal((kept.characters[ADA]?.state as TestState).rests, 3)

  const again = makeWorld(ROOM_CONTENT, {}, kept)
  const back = again.join('ada', { state: { rests: 0 } })
  assert.deepEqual(again.world.at(back.id), { x: 2, y: 1, facing: EAST })
  assert.equal((again.world.keep().characters[ADA]?.state as TestState).rests, 3, 'as tired as it was left, not as it comes in')
  const bo = again.join('bo')
  assert.deepEqual(again.world.at(bo.id), { x: 1, y: 1, facing: 0 }, 'one never here before arrives at the spawn')
})

test('a character whose sheet changed since its table kept it comes in afresh from its sheet, where it was left', () => {
  const come = (world: World, sheet: string, rests: number): string | null => world.connect(
    { userId: 'ada', admin: false }, { mode: 'player', world: 'test', scene: 'room' },
    { character: ADA, name: 'Ada', look: LOOK, state: { ...testSystem().movement.newcomer(), rests }, sheet },
  )
  const first = makeWorld(ROOM_CONTENT)
  handle(first.world, come(first.world, 'one', 3)!, { t: 'move', x: 2, y: 1, facing: EAST })
  const kept = stored(first.world.keep())
  assert.equal(kept.characters[ADA]?.sheet, 'one')
  const same = makeWorld(ROOM_CONTENT, {}, kept)
  come(same.world, 'one', 0)
  assert.equal((same.world.keep().characters[ADA]?.state as TestState).rests, 3, 'the same sheet: as it was left')
  const changed = makeWorld(ROOM_CONTENT, {}, kept)
  const back = come(changed.world, 'two', 0)!
  assert.equal((changed.world.keep().characters[ADA]?.state as TestState).rests, 0, 'a changed sheet: afresh from it')
  assert.deepEqual(changed.world.at(back), { x: 2, y: 1, facing: EAST })
})

test('a character left on a square now walled, or on a scene there is not, comes back on the nearest open square, or on its Starting Scene', () => {
  const kept = (where: TableKept['characters'][string]['where']): TableKept => ({
    ...NOTHING_KEPT, characters: { [ADA]: { state: { ...testSystem().movement.newcomer() }, where } },
  })
  const walled = makeWorld(ROOM_CONTENT, {}, kept({ world: 'test', scene: 'room', level: 0, at: { x: 2, y: 2 }, facing: SOUTH }))
  const ada = walled.join('ada')
  assert.notDeepEqual(walled.world.at(ada.id), { x: 2, y: 2, facing: SOUTH })
  assert.equal(walled.world.at(ada.id)?.facing, SOUTH)
  const gone = makeWorld(ROOM_CONTENT, {}, kept({ world: 'test', scene: 'nowhere', level: 0, at: { x: 2, y: 1 }, facing: SOUTH }))
  assert.deepEqual(gone.world.at(gone.join('ada').id), { x: 1, y: 1, facing: 0 })
})

test('a table keeps its creatures as they are and where they stand, and those gone stay gone', () => {
  const { world, hall } = hallWithCreatures()
  const kept = stored(world.keep())
  const wolf = kept.creatures['test/hall/wolf']
  assert.ok(wolf && 'state' in wolf)
  assert.deepEqual(wolf.where, { world: 'test', scene: 'hall', level: 0, at: { x: 7, y: 1 }, facing: SOUTH })

  const moved: TableKept = {
    ...kept,
    creatures: {
      'test/hall/wolf': { ...wolf, state: { ...(wolf.state as TestState), hp: 2 }, where: { ...wolf.where, at: { x: 3, y: 2 } } },
      'test/hall/keeper': { gone: true },
    },
  }
  const again = makeWorld(contentOf(hall), {}, moved)
  assert.deepEqual(again.world.creatureAt('test/hall/wolf'), { x: 3, y: 2, facing: SOUTH })
  assert.equal(again.world.creatureAt('test/hall/keeper'), null)
  const after = again.world.keep()
  assert.deepEqual(after.creatures['test/hall/keeper'], { gone: true })
  const still = after.creatures['test/hall/wolf']
  assert.equal(still && 'state' in still ? (still.state as TestState).hp : null, 2)

  // Turned on its map since its table kept it, it faces as the map says, where play left it.
  const turnedHall = { ...hall, creatures: hall.creatures.map(each => (each.id === 'wolf' ? { ...each, facing: EAST } : each)) }
  const turned = makeWorld(contentOf(turnedHall), {}, moved)
  assert.deepEqual(turned.world.creatureAt('test/hall/wolf'), { x: 3, y: 2, facing: EAST })

  const walled = makeWorld(contentOf(hall), {}, { ...moved, creatures: { 'test/hall/wolf': { ...wolf, where: { ...wolf.where, at: { x: 0, y: 0 } } } } })
  assert.deepEqual(walled.world.creatureAt('test/hall/wolf'), { x: 1, y: 1, facing: SOUTH }, 'left where a wall is now, it stands on the nearest open square')
})

test('a table keeps what became of its things', () => {
  const things: Thing[] = [{ id: 'chest', tile: 'chest', x: 2.5, y: 1.5 }]
  const map = testMap({ id: 'corridor', legend: { '.': 'floor', '#': 'wall' }, rows: ['#######', '#.....#', '#######'] })
  const content = contentOf({ ...map, things, levels: map.levels.map(level => ({ ...level, things })) })
  const kept: TableKept = { ...NOTHING_KEPT, things: { [floorKey('test', 'corridor', 0)]: { chest: 'open-chest' } } }
  const { world, join } = makeWorld(content, {}, kept)
  assert.deepEqual(ofType(join('ada').inbox, 'zone').at(-1)?.things, [{ id: 'chest', tile: 'open-chest' }])
  assert.deepEqual(world.keep().things, kept.things)
})

test('a table keeps the last lines of chat and game log on each level, named, and gives them to one who comes in there', () => {
  const first = makeWorld(ROOM_CONTENT)
  const ada = first.join('ada')
  ada.say({ t: 'say', text: 'Anyone here?' })
  const gm = first.join('gm', { gm: true })
  handle(first.world, gm.id, { t: 'say', text: 'Only the wind.' })
  const kept = stored(first.world.keep())
  assert.deepEqual(kept.log.map(line => line.message), [
    { t: 'said', id: ada.id, name: 'ada\'s character', text: 'Anyone here?' },
    { t: 'said', id: gm.id, name: 'Game Master', text: 'Only the wind.' },
  ])

  const again = makeWorld(ROOM_CONTENT, {}, kept)
  const bo = again.join('bo')
  again.world.messages.sendHistory(bo.id)
  assert.deepEqual(ofType(bo.inbox, 'history'), [{ t: 'history', lines: kept.log.map(line => line.message) }])
  const elsewhere = makeWorld(ROOM_CONTENT, {}, { ...kept, log: kept.log.map(line => ({ ...line, scene: 'hall' })) })
  const cy = elsewhere.join('cy')
  elsewhere.world.messages.sendHistory(cy.id)
  assert.deepEqual(ofType(cy.inbox, 'history'), [], 'nothing said on another scene')
})
