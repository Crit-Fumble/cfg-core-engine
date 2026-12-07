import assert from 'node:assert/strict'
import { test } from 'node:test'
import { testMap } from '../testing/maps.ts'
import { ofType } from '../testing/system.ts'
import { contentOf, makeWorld, SOUTH } from '../testing/world.ts'

const ROWS = ['#####', '#...#', '#...#', '#...#', '#####']
/** A crypt everyone may start in, an instance (owner, 2026-11-29), with a ghoul in it. */
const CRYPT = {
  ...testMap({ id: 'crypt', legend: { '.': 'floor', '#': 'wall' }, rows: ROWS }), instance: true,
  creatures: [{ id: 'ghoul', name: 'Ghoul', kind: 'monster' as const, x: 3, y: 3, facing: SOUTH, speed: 30, events: [] }],
}
const DELVERS = { key: 'delvers', name: 'The Delvers' }
const TOURISTS = { key: 'tourists', name: 'The Tourists' }

test('an instanced scene is played in a copy for each party: its members meet there, another party has its own, its creatures its own', () => {
  const { world, join } = makeWorld(contentOf(CRYPT))
  const ada = join('ada', { copy: DELVERS })
  const bo = join('bo', { copy: DELVERS })
  const cy = join('cy', { copy: TOURISTS })
  const where = (id: string) => world.seats.player(id)!.place
  assert.equal(where(ada.id), where(bo.id), 'the Delvers share a copy')
  assert.notEqual(where(ada.id), where(cy.id), 'the Tourists have their own')
  assert.deepEqual([where(ada.id).map.id, where(cy.id).map.id], ['crypt~delvers', 'crypt~tourists'])
  const zone = ofType(ada.inbox, 'zone').at(-1)!
  assert.deepEqual([zone.scene, zone.copy], ['crypt', { id: 'crypt~delvers', name: 'The Delvers' }], 'to the player it is the crypt, named by its copy')
  const ghoul = (inbox: typeof ada.inbox) => ofType(inbox, 'zone').at(-1)?.actors.filter(each => each.name === 'Ghoul').map(each => each.id)
  assert.deepEqual([ghoul(ada.inbox), ghoul(cy.inbox)], [['test/crypt~delvers/ghoul'], ['test/crypt~tourists/ghoul']], 'each copy\'s ghoul is its own')
  assert.deepEqual(world.scenes.copies('test').map(each => [each.scene, each.copy, each.name]).sort(), [
    ['crypt', 'delvers', 'The Delvers'], ['crypt', 'tourists', 'The Tourists'],
  ])
  assert.equal(world.onScene('test', 'crypt'), true, 'anyone in a copy is on the scene')
})

test('a Game Master goes into a copy in play, never one there is not, and to the scene as built by its own id', () => {
  const { world, join } = makeWorld(contentOf(CRYPT))
  join('ada', { copy: DELVERS })
  const gm = join('gm', { gm: true })
  const at = () => world.seats.player(gm.id)!.place.map.id
  assert.equal(at(), 'crypt', 'one who directs comes to the scene as built')
  gm.say({ t: 'go', world: 'test', scene: 'crypt~nobody' })
  assert.equal(at(), 'crypt', 'no copy is made by going')
  gm.say({ t: 'go', world: 'test', scene: 'crypt~delvers' })
  assert.equal(at(), 'crypt~delvers')
  assert.equal(ofType(gm.inbox, 'zone').at(-1)?.copy?.name, 'The Delvers')
})

test('a copy is kept with play, and comes back as it was left', () => {
  const { world, join } = makeWorld(contentOf(CRYPT))
  const ada = join('ada', { copy: DELVERS })
  world.disconnect(ada.id)
  const kept = world.keep()
  assert.equal(kept.characters['ada-character']?.where?.scene, 'crypt~delvers')
  assert.ok(Object.keys(kept.creatures).includes('test/crypt~delvers/ghoul'))
  const again = makeWorld(contentOf(CRYPT), {}, kept)
  const back = again.join('ada', { copy: DELVERS })
  assert.equal(again.world.seats.player(back.id)!.place.map.id, 'crypt~delvers')
})

test('a way into an instanced scene takes a character into its party\'s copy', () => {
  const room = testMap({ id: 'room', legend: { '.': 'floor', '#': 'wall' }, rows: ROWS })
  const { world, join } = makeWorld(contentOf(room, CRYPT))
  const ada = join('ada', { scene: 'room', copy: DELVERS })
  world.travel.transfer(world.seats.player(ada.id)!, { world: 'test', scene: 'crypt', level: 0, at: null }, null)
  assert.equal(world.seats.player(ada.id)!.place.map.id, 'crypt~delvers')
})

/** The crypt as one everyone shares, with a chest in it as well as its ghoul. */
function sharedCrypt() {
  const chest = { id: 'chest', tile: 'chest', x: 1.5, y: 1.5 }
  const crypt = { ...CRYPT, instance: false, things: [chest], levels: CRYPT.levels.map(level => ({ ...level, things: [chest] })) }
  return makeWorld(contentOf(crypt))
}

test('one who directs a world resets a creature killed, or a thing taken, back as its scene places it', () => {
  const { world, join } = sharedCrypt()
  const ada = join('ada')
  const gm = join('gm', { gm: true })
  const place = world.seats.player(ada.id)!.place
  world.creatures.remove('test/crypt/ghoul')
  world.fights.things.change(place, 'chest', null)
  assert.equal(world.creatures.fighting('test/crypt/ghoul'), null)
  ada.say({ t: 'reset', what: 'creature', id: 'test/crypt/ghoul' })
  assert.equal(world.creatures.fighting('test/crypt/ghoul'), null, 'a Player resets nothing')
  gm.say({ t: 'reset', what: 'creature', id: 'test/crypt/ghoul' })
  assert.ok(world.creatures.fighting('test/crypt/ghoul'), 'the ghoul is back')
  assert.equal(ofType(gm.inbox, 'notice').at(-1)?.text, 'Back as it was built.')
  gm.say({ t: 'reset', what: 'thing', id: 'chest' })
  assert.deepEqual(world.fights.things.changes(place), [])
  assert.ok(place.map.things.some(thing => thing.id === 'chest'), 'the chest is on the map again')
  assert.ok(ofType(ada.inbox, 'zone').at(-1)?.actors.some(actor => actor.id === 'test/crypt/ghoul'), 'and everyone there is shown it')
})

test('a scene\'s reset puts its creatures and things back; an instanced copy nobody is in goes from play; a world\'s forgets its flags', () => {
  const instanced = makeWorld(contentOf(CRYPT))
  const ada = instanced.join('ada', { copy: DELVERS })
  instanced.world.disconnect(ada.id)
  const gm = instanced.join('gm', { gm: true })
  gm.say({ t: 'reset', what: 'scene', id: 'crypt~delvers' })
  assert.ok(instanced.world.scenes.copies('test').some(each => each.copy === 'delvers'), 'Ada\'s character is there, away: kept, fresh')
  instanced.world.remove('ada-character')
  gm.say({ t: 'reset', what: 'scene', id: 'crypt~delvers' })
  assert.deepEqual(instanced.world.scenes.copies('test'), [], 'with nobody in it, it goes')

  const { world, join } = sharedCrypt()
  const keeper = join('gm', { gm: true })
  world.creatures.remove('test/crypt/ghoul')
  world.events.flags.setFlag('test', 'alarm', true)
  world.events.flags.setFlag('elsewhere', 'alarm', true)
  keeper.say({ t: 'reset', what: 'world' })
  assert.ok(world.creatures.fighting('test/crypt/ghoul'))
  assert.deepEqual([world.events.flags.flag('test', 'alarm'), world.events.flags.flag('elsewhere', 'alarm')], [false, true], 'its own flags alone')
})
