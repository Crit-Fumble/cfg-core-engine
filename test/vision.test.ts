import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GameMap, PlacedLight } from '../src/models/map.ts'
import { testMap } from '../src/testing/maps.ts'
import { DARK, DIM } from '../src/utils/light.ts'
import type { ActorView } from '../src/models/protocol.ts'
import type { Place } from '../src/world/places.ts'
import { Vision } from '../src/world/vision.ts'
import { ofType, testSystem, type Inbox } from '../src/testing/system.ts'
import { GM, SOUTH, contentOf, makeWorld } from '../src/testing/world.ts'

/**
 * A dark hall, characters arriving at its west end: a rat three squares east, by a torch on the wall if
 * one is put there, and a bat ten squares down the hall in the dark; and past a wall, an alcove with a mouse.
 */
function hall(lights: PlacedLight[] = []): GameMap {
  const map = testMap({
    id: 'hall', legend: { '.': 'floor', '#': 'wall' }, rows: ['##############', '#.....####...#', '#............#', '##############'], spawn: { x: 1, y: 2 },
  })
  const creatures = [
    { id: 'rat', name: 'Rat', kind: 'animal' as const, x: 4, y: 2, facing: SOUTH, speed: 30, events: [] },
    { id: 'bat', name: 'Bat', kind: 'animal' as const, x: 11, y: 2, facing: SOUTH, speed: 30, events: [] },
    // Deep enough in the alcove that no line from the hall's west end reaches any point of its square.
    { id: 'mouse', name: 'Mouse', kind: 'animal' as const, x: 11, y: 1, facing: SOUTH, speed: 30, events: [] },
  ]
  const dark = { light: 'dark' as const, lights, creatures }
  return { ...map, ...dark, levels: map.levels.map(level => ({ ...level, ...dark })) }
}
const seenIds = (inbox: Inbox): string[] => (ofType(inbox, 'zone').at(-1)?.actors ?? []).map(actor => actor.id).filter(id => id.startsWith('test/')).sort()
const sightAt = (inbox: Inbox, x: number, y: number): string => {
  const sight = ofType(inbox, 'sight').at(-1)!
  return sight.cells[y * sight.width + x]!
}

test('in the dark, a player is sent only those their character sees: by a light, by Darkvision, never past a wall; one who directs sees all', () => {
  const torch = { id: 'torch', x: 4, y: 1, bright: 5, dim: 10 }
  const { world, join } = makeWorld(contentOf(hall([torch])))
  const ada = join('ada')
  const elf = join('elf', { state: { darkvision: 60 } })
  const gm = join('gm', GM)
  assert.deepEqual(seenIds(ada.inbox), ['test/hall/rat'], 'the rat by the torch; the bat is in the dark')
  assert.deepEqual(seenIds(elf.inbox), ['test/hall/bat', 'test/hall/rat'], 'Darkvision sees the bat; nobody sees through the wall')
  assert.deepEqual(seenIds(gm.inbox), ['test/hall/bat', 'test/hall/mouse', 'test/hall/rat'])
  world.tick()
  const seen = [sightAt(ada.inbox, 4, 2), sightAt(ada.inbox, 5, 2), sightAt(ada.inbox, 6, 2), sightAt(ada.inbox, 11, 2), sightAt(ada.inbox, 11, 1)]
  assert.deepEqual(seen, ['3', '3', '2', '0', '0'], 'the torch\'s square of Bright Light reaches the diagonal too')
  assert.equal(sightAt(elf.inbox, 11, 2), '2', 'Darkvision sees Darkness as Dim Light')
  assert.equal(ofType(gm.inbox, 'sight').length, 0, 'one who directs sees everything')
})

test('a torch carried lights the way; those coming into sight are added and those leaving it taken away, and what was explored is kept', () => {
  const { world, join, wait } = makeWorld(contentOf(hall()))
  const ada = join('ada', { state: { torch: true } })
  assert.deepEqual(seenIds(ada.inbox), ['test/hall/rat'], 'her torch reaches eight squares: the rat, not the bat')
  for (const x of [2, 3, 4, 5, 6, 7]) {
    ada.step(x, 2, 2)
    wait(1000)
    world.tick()
  }
  assert.ok(ofType(ada.inbox, 'actor.add').some(added => added.actor.id === 'test/hall/bat'), 'walking on with the torch, she sees the bat')
  for (const x of [6, 5, 4, 3, 2, 1]) {
    ada.step(x, 2, 6)
    wait(1000)
    world.tick()
  }
  assert.ok(ofType(ada.inbox, 'actor.remove').some(removed => removed.id === 'test/hall/bat'), 'walking away, the bat is lost in the dark')
  assert.equal(sightAt(ada.inbox, 10, 2), '1', 'where she has been is explored, though not seen now')
  const kept = world.keep().explored?.[ada.id]
  assert.ok(kept && Object.values(kept)[0]?.includes('f'), 'the table keeps what she explored')
  // A Game Master resets the fog of war, as Foundry's Lighting Controls do: what she explored is forgotten, what she sees kept.
  const gm = join('gm', GM)
  ada.say({ t: 'fog.reset' })
  world.tick()
  assert.equal(sightAt(ada.inbox, 10, 2), '1', 'a player may not reset it')
  gm.say({ t: 'fog.reset' })
  world.tick()
  assert.equal(sightAt(ada.inbox, 10, 2), '0', 'where she has been is unexplored again')
  assert.notEqual(sightAt(ada.inbox, 2, 2), '0', 'where she sees now is seen')
  assert.match(ofType(gm.inbox, 'notice').at(-1)?.text ?? '', /fog of war on .* is reset/)
})

test('in the dark, a hostile creature without Darkvision does not notice a character, who may hide in plain view; a torch gives her away', () => {
  const darkArena = (): GameMap => {
    const map = testMap({ id: 'arena', legend: { '.': 'floor', '#': 'wall' }, rows: ['############', '#..........#', '#..........#', '############'] })
    const goblin = { id: 'goblin', name: 'Goblin', kind: 'monster' as const, x: 9, y: 1, facing: SOUTH, speed: 30, events: [] }
    const dark = { light: 'dark' as const, creatures: [goblin] }
    return { ...map, ...dark, levels: map.levels.map(level => ({ ...level, ...dark })) }
  }
  const unlit = makeWorld(contentOf(darkArena()))
  const ada = unlit.join('ada')
  unlit.run(2)
  assert.equal(ofType(ada.inbox, 'encounter').some(each => each.encounter !== null), false, 'the goblin does not see her in the dark')
  ada.say({ t: 'select', cost: 'go', verb: 'hide' })
  assert.equal(ofType(ada.inbox, 'notice').some(each => each.text === 'A foe sees you.'), false, 'she may hide where it cannot see her')
  const torchlit = makeWorld(contentOf(darkArena()))
  const bo = torchlit.join('bo', { state: { torch: true } })
  torchlit.run(2)
  assert.ok(ofType(bo.inbox, 'encounter').some(each => each.encounter !== null), 'her torch gives her away, and the fight is on')
})

/** The hall in Bright Light. */
const litHall = (): GameMap => {
  const map = hall()
  return { ...map, light: 'bright', levels: map.levels.map(level => ({ ...level, light: 'bright' as const })) }
}

test('a Blinded character sees nothing but those who follow it; one Invisible is seen by nobody without the senses for it', () => {
  const { join } = makeWorld(contentOf(litHall()))
  const ada = join('ada', { state: { blind: true } })
  assert.deepEqual(seenIds(ada.inbox), [], 'Blinded, she sees not even the rat beside her in the light')
  const bo = join('bo', { state: { invisible: true } })
  const cy = join('cy')
  const others = (ofType(cy.inbox, 'zone').at(-1)?.actors ?? []).map(actor => actor.id)
  assert.equal(others.includes(bo.id), false, 'Bo, Invisible, is not shown to Cy')
  assert.ok(others.includes(ada.id), 'Ada is')
})

test('the rules ask how one sees by its own senses, not those of another on its square; and the Invisible are unseen to them', () => {
  const at = { x: 1, y: 2 }
  const onLevel = [
    { view: { id: 'elf' } as ActorView, at, space: { at, size: 1 }, state: { darkvision: 60 } },
    { view: { id: 'ada' } as ActorView, at, space: { at, size: 1 }, state: {} },
    { view: { id: 'ghost' } as ActorView, at: { x: 3, y: 2 }, space: { at: { x: 3, y: 2 }, size: 1 }, state: { invisible: true } },
  ]
  const vision = new Vision({
    system: testSystem(), players: () => [], player: () => undefined, onLevel: () => onLevel, followers: () => [], deliver: () => {}, shown: () => {},
  })
  const place = { map: hall() } as Place
  const rat = { id: 'rat', at: { x: 4, y: 2 } }
  assert.equal(vision.seesFrom(place, { id: 'elf', at }, rat), DIM, 'the elf sees the rat in the dark, dimly')
  assert.equal(vision.seesFrom(place, { id: 'ada', at }, rat), DARK, 'Ada, beside her, does not')
  assert.equal(vision.seesFrom(place, { id: 'elf', at }, { id: 'ghost', at: { x: 3, y: 2 } }), DARK, 'nor does Darkvision see the Invisible')
  // One whose space is 2 by 2 from the alcove's 10, 1 is seen by its squares in the hall (owner, 2026-11-28: any square seen).
  assert.equal(vision.seesFrom(place, { id: 'elf', at }, { at: { x: 11, y: 1 }, size: 1 }), DARK, 'the control: deep in the alcove')
  assert.equal(vision.seesFrom(place, { id: 'elf', at }, { at: { x: 10, y: 1 }, size: 2 }), DIM)
})

test('a square a wall cuts is told point by point: seen where a line reaches, explored or not elsewhere, and kept so', () => {
  const { world, join } = makeWorld(contentOf(litHall()))
  const ada = join('ada')
  world.tick()
  const sight = ofType(ada.inbox, 'sight').at(-1)!
  const parts = new Map((sight.parts ?? '').split(',').filter(Boolean).map(each => each.split(':') as [string, string]))
  // Past the alcove's wall, at the hall's north side: the square at its east end, its south points seen, its north ones not.
  const mouth = parts.get(String(1 * sight.width + 12))
  assert.ok(mouth?.includes('3') && mouth.includes('0'), `seen in part: ${mouth}`)
  assert.equal(mouth, '0000000000003333')
  assert.equal(sight.cells[1 * sight.width + 12], '3', 'the square is as well seen as its best point')
  const kept = world.keep().explored?.[ada.id] ?? {}
  assert.ok(Object.values(kept).some(points => points.length === sight.width * sight.height * 4), 'kept four hex digits a square')
})

test('a creature a Game Master hides is told to those who direct the scene alone, faint for them, until shown again; the table keeps it', () => {
  const torch = { id: 'torch', x: 4, y: 1, bright: 5, dim: 10 }
  const { world, join } = makeWorld(contentOf(hall([torch])))
  const ada = join('ada')
  const gm = join('gm', GM)
  assert.deepEqual(seenIds(ada.inbox), ['test/hall/rat'])
  ada.say({ t: 'hidden', id: 'test/hall/rat', hidden: true })
  world.tick()
  assert.equal(ofType(ada.inbox, 'actor.remove').length, 0, 'only one who directs the scene hides one')
  gm.say({ t: 'hidden', id: 'test/hall/rat', hidden: true })
  assert.equal(ofType(gm.inbox, 'actor.add').at(-1)?.actor.hidden, true, 'the Game Master sees it, hidden')
  world.tick()
  assert.deepEqual(ofType(ada.inbox, 'actor.remove').map(gone => gone.id), ['test/hall/rat'], 'the player is told it is gone from sight')
  assert.equal(ofType(ada.inbox, 'actor.add').some(added => added.actor.hidden), false, 'and never told of it hidden')
  const kept = world.keep().creatures['test/hall/rat']
  assert.ok(kept && 'hidden' in kept && kept.hidden === true, 'the table keeps it hidden')
  gm.say({ t: 'hidden', id: 'test/hall/rat', hidden: false })
  world.tick()
  assert.equal(ofType(ada.inbox, 'actor.add').at(-1)?.actor.id, 'test/hall/rat', 'shown again, she sees it by the torch')
})

test('a creature its map hides starts hidden, and a player coming in is not told of it', () => {
  const map = hall([{ id: 'torch', x: 4, y: 1, bright: 5, dim: 10 }])
  const hidden = { ...map, creatures: map.creatures.map(each => (each.id === 'rat' ? { ...each, hidden: true } : each)) }
  const { join } = makeWorld(contentOf({ ...hidden, levels: hidden.levels.map(level => ({ ...level, creatures: hidden.creatures })) }))
  assert.deepEqual(seenIds(join('ada').inbox), [])
  assert.deepEqual(seenIds(join('gm', GM).inbox), ['test/hall/bat', 'test/hall/mouse', 'test/hall/rat'])
})
