import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CreatureDef } from '../src/models/creature.ts'
import { testMap } from '../src/testing/maps.ts'
import { TURN_STEP_MS } from '../src/world/turns.ts'
import { ofType } from '../src/testing/system.ts'
import { EAST, GM, WALK_MS, WEST, contentOf, makeWorld, turnsUntil } from '../src/testing/world.ts'

const HORSE = 'test/stable/horse'
/** A stable with a large horse a Game Master made rideable at its middle, and a dog beside it, too small to ride; and more creatures. */
function stable(horse: Partial<CreatureDef> = {}, more: CreatureDef[] = []) {
  const map = testMap({ id: 'stable', legend: { '.': 'floor', '#': 'wall' }, rows: ['##########', '#........#', '#........#', '#........#', '##########'] })
  const creatures: CreatureDef[] = [
    { id: 'horse', name: 'Horse', kind: 'animal', x: 3, y: 1, facing: EAST, speed: 60, statBlock: 'large', rideable: true, events: [], ...horse },
    { id: 'dog', name: 'Dog', kind: 'animal', x: 7, y: 1, facing: EAST, speed: 40, rideable: true, events: [] },
    ...more,
  ]
  return makeWorld(contentOf({ ...map, creatures }))
}
const notices = (inbox: { t: string }[]) => ofType(inbox as never, 'notice').map(notice => notice.text)

test('a character beside a rideable creature larger than it mounts it, rides it where it steps, and gets down beside it', () => {
  const { world, join, wait } = stable()
  const ada = join('ada')
  const bo = join('bo')
  join('gm', GM).say({ t: 'place', id: ada.id, x: 2, y: 1 })
  assert.equal(ofType(ada.inbox, 'zone').at(-1)?.actors.find(each => each.id === HORSE)?.rideable, true, 'she is told it may be ridden')
  ada.say({ t: 'mount', id: HORSE })
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: EAST }, 'on its back')
  assert.equal(ofType(bo.inbox, 'actor.add').at(-1)?.actor.mount, HORSE, 'everyone sees her ride it')
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === ada.id && line.text === 'mounts Horse.'))
  assert.equal(ofType(ada.inbox, 'pace').at(-1)?.lines[0], 'Riding Horse.', 'she moves as it does')
  ada.step(4, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: EAST }, 'mounting took her movement: half her Speed')
  wait(3 * WALK_MS)
  ada.step(4, 1, EAST)
  assert.deepEqual([world.creatureAt(HORSE)?.x, world.at(ada.id)?.x], [4, 4], 'the horse steps, and she with it')
  assert.ok(ofType(bo.inbox, 'actor.move').some(move => move.id === ada.id && move.x === 4))
  wait(WALK_MS)
  ada.say({ t: 'dismount' })
  const down = world.at(ada.id)
  assert.ok(down && (down.x < 4 || down.x > 5 || down.y < 1 || down.y > 2), 'beside it, not on it')
  assert.ok(ofType(bo.inbox, 'log').some(line => line.id === ada.id && line.text === 'dismounts Horse.'))
  assert.equal(ofType(ada.inbox, 'pace').at(-1)?.lines[0], 'Walks a square in 1 s.')
})

test('nobody rides what is not theirs to ride or is too small; an untrained mount goes where it likes, and a Game Master moving it moves its rider', () => {
  const { world, join, wait } = stable({ rideable: false, trained: false })
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 6, y: 1 })
  ada.say({ t: 'mount', id: 'test/stable/dog' })
  assert.equal(notices(ada.inbox).at(-1), 'Too small to ride.')
  gm.say({ t: 'place', id: ada.id, x: 2, y: 1 })
  ada.say({ t: 'mount', id: HORSE })
  assert.equal(notices(ada.inbox).at(-1), 'Horse is not yours to ride.')
  gm.say({ t: 'follow', id: HORSE, leader: ada.id })
  ada.say({ t: 'mount', id: HORSE })
  assert.ok(ofType(ada.inbox, 'log').some(line => line.text === 'mounts Horse, which goes where it likes.'), 'her follower she may ride')
  wait(3 * WALK_MS)
  ada.step(4, 1, EAST)
  assert.equal(notices(ada.inbox).at(-1), 'Horse goes where it likes.')
  gm.say({ t: 'place', id: HORSE, x: 6, y: 2 })
  assert.deepEqual([world.at(ada.id)?.x, world.at(ada.id)?.y], [6, 2], 'carried along')
})

const GOBLIN = 'test/stable/goblin'
const goblin: CreatureDef = { id: 'goblin', name: 'Goblin', kind: 'monster', x: 1, y: 3, facing: WEST, speed: 30, events: [] }

test('in a fight a controlled mount shares its rider\'s Initiative and moves on her turn, at its own movement, taking only what she chooses for it', () => {
  const { world, join, wait } = stable({}, [goblin])
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 1 })
  // The horse is quick, its Initiative above the others'.
  ;(world.creatures.get(HORSE)!.fighter.state as { quick?: number }).quick = 15
  ada.say({ t: 'steed', verb: 'dash' })
  assert.equal(notices(ada.inbox).at(-1), 'You ride nothing.')
  for (const id of [ada.id, HORSE, GOBLIN]) gm.say({ t: 'combat', id, on: true })
  gm.say({ t: 'encounter.begin' })
  gm.say({ t: 'encounter.order', ids: [HORSE, GOBLIN, ada.id] })
  turnsUntil(ada.inbox, ada.id, { [HORSE]: gm, [GOBLIN]: gm })
  const turn = () => ofType(ada.inbox, 'turn').at(-1)?.turn
  const order = () => ofType(ada.inbox, 'encounter').at(-1)?.encounter?.order.map(one => one.id)
  ada.say({ t: 'mount', id: HORSE })
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'mounts Horse.'), 'mounting takes half her movement')
  assert.deepEqual(order(), [GOBLIN, ada.id, HORSE], 'its Initiative is hers now: right after her')
  assert.deepEqual(turn()?.ways.walk, { left: 6, square: 1 }, 'she is told the horse\'s movement, all of it: it moves even on the turn she mounts it')
  assert.deepEqual(turn()?.steed?.verbs.map(verb => verb.id), ['dash'], 'and the one verb a controlled mount takes')
  wait(3 * TURN_STEP_MS)
  for (let x = 4; x <= 5; x++) {
    ada.step(x, 1, EAST)
    wait(TURN_STEP_MS)
  }
  assert.deepEqual([world.creatureAt(HORSE)?.x, world.at(ada.id)?.x], [5, 5], 'it carries her two squares, short of the dog')
  assert.equal(turn()?.ways.walk?.left, 4)
  ada.say({ t: 'steed', verb: 'wave' })
  assert.equal(notices(ada.inbox).at(-1), 'Your mount cannot do that now.')
  ada.say({ t: 'steed', verb: 'dash' })
  assert.deepEqual([turn()?.ways.walk?.left, turn()?.steed?.selected], [10, { go: 'dash' }], 'its Dash, as much movement again')
  ada.say({ t: 'steed', verb: 'dash' })
  assert.equal(notices(ada.inbox).at(-1), 'Your Go is spent this turn.')
  ada.say({ t: 'turn.end' })
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter?.turn, GOBLIN, 'the horse takes no turn of its own')
  ada.step(4, 1, WEST)
  assert.equal(notices(ada.inbox).at(-1), 'Wait for your turn.')
  gm.say({ t: 'turn.end' })
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter?.turn, ada.id)
  assert.deepEqual([turn()?.ways.walk?.left, turn()?.steed?.selected], [6, {}], 'its turn starts afresh with hers')
  for (const x of [4, 3]) {
    ada.step(x, 1, WEST)
    wait(TURN_STEP_MS)
  }
  ada.say({ t: 'dismount' })
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'dismounts Horse.'))
  assert.deepEqual(order(), [HORSE, GOBLIN, ada.id], 'got down from, it goes back to the Initiative it rolled (owner, 2026-11-30)')
  assert.equal(turn()?.ways.walk?.left, 3, 'her own movement again, half of it spent getting down')
  assert.equal(turn()?.steed, undefined)
  wait(3 * TURN_STEP_MS)
  ada.say({ t: 'mount', id: HORSE })
  assert.equal(turn()?.ways.walk?.left, 4, 'mounted again on the same turn, it has what it had left, not a fresh turn\'s')
  wait(3 * TURN_STEP_MS)
  ada.say({ t: 'dismount' })
  assert.equal(notices(ada.inbox).at(-1), 'You have not enough movement left this turn.', 'her own movement is spent')
})

test('an effect about to move a mount shakes its rider first: she falls off beside it, or keeps her seat; one moving her pushes her off', () => {
  /** A stable with a rider on the horse, at 2, 1, in a fight begun by hand with one due west of its middle, whose turn it is. */
  const fight = (rider: { steady?: boolean }) => {
    const made = stable({ x: 2 })
    const ada = made.join('ada', { state: rider })
    const bo = made.join('bo')
    const gm = made.join('gm', GM)
    gm.say({ t: 'place', id: ada.id, x: 1, y: 1 })
    ada.say({ t: 'mount', id: HORSE })
    made.run(3)
    gm.say({ t: 'place', id: bo.id, x: 1, y: 2 })
    bo.say({ t: 'move', x: 1, y: 2, facing: EAST })
    for (const id of [ada.id, bo.id, HORSE]) gm.say({ t: 'combat', id, on: true })
    gm.say({ t: 'encounter.begin' })
    gm.say({ t: 'encounter.order', ids: [bo.id, ada.id, HORSE] })
    turnsUntil(bo.inbox, bo.id, { [ada.id]: ada, [HORSE]: gm })
    return { ...made, ada, bo, gm }
  }
  const shove = (by: { say(message: never): void }, id: string) => {
    by.say({ t: 'target', id } as never)
    by.say({ t: 'select', cost: 'go', verb: 'shove' } as never)
  }
  const { world, ada, bo } = fight({})
  shove(bo, HORSE)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'falls off.'), 'shaken before it goes')
  const fell = world.at(ada.id)
  assert.ok(fell && fell.x <= 4 && fell.y <= 3, 'beside where it stood')
  assert.equal(world.creatureAt(HORSE)?.x, 4, 'shoved two squares')
  assert.equal(ofType(bo.inbox, 'actor.add').at(-1)?.actor.mount, undefined, 'off it')
  // Steady, she keeps her seat, and goes with it; shoved herself, she is pushed off on her feet.
  const steady = fight({ steady: true })
  shove(steady.bo, HORSE)
  assert.ok(ofType(steady.ada.inbox, 'log').some(line => line.id === steady.ada.id && line.text === 'keeps its seat.'))
  assert.deepEqual([steady.world.creatureAt(HORSE)?.x, steady.world.at(steady.ada.id)?.x], [4, 4], 'carried along')
  steady.bo.say({ t: 'turn.end' })
  steady.ada.say({ t: 'turn.end' })
  steady.gm.say({ t: 'place', id: steady.bo.id, x: 3, y: 1 })
  steady.bo.say({ t: 'move', x: 3, y: 1, facing: EAST })
  shove(steady.bo, steady.ada.id)
  assert.ok(ofType(steady.ada.inbox, 'log').some(line => line.id === steady.ada.id && line.text === 'is pushed off Horse.'))
  assert.equal(ofType(steady.bo.inbox, 'actor.add').at(-1)?.actor.mount, undefined, 'off it, on her feet')
})

test('a rider knocked down, or whose mount is, is shaken once while it lies: she falls off, or keeps her seat', () => {
  const { world, join, run } = stable()
  const ada = join('ada', { state: { steady: true } })
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 1 })
  ada.say({ t: 'mount', id: HORSE })
  run(3)
  const horse = world.creatures.get(HORSE)!.fighter.state as { lying?: boolean }
  horse.lying = true
  world.fights.settle()
  world.fights.settle()
  const kept = ofType(ada.inbox, 'log').filter(line => line.id === ada.id && line.text === 'keeps its seat.')
  assert.equal(kept.length, 1, 'shaken once while it lies there')
  assert.equal(ofType(gm.inbox, 'actor.add').at(-1)?.actor.mount, HORSE, 'still on it')
  horse.lying = false
  world.fights.settle()
  gm.say({ t: 'bar', id: ada.id, bar: 'HP', value: 0 })
  assert.equal(ofType(ada.inbox, 'log').filter(line => line.id === ada.id && line.text === 'keeps its seat.').length, 2, 'down, she is shaken again')
  gm.say({ t: 'bar', id: ada.id, bar: 'HP', value: 4 })
  world.fights.settle()
  ;(world.seats.player(ada.id)!.state as { steady?: boolean }).steady = false
  horse.lying = true
  world.fights.settle()
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'falls off.'), 'and as it falls too, unsteady now, she comes off')
})

test('in a fight an independent mount keeps its own place in the order and its own turn, its rider carried, not steering it', () => {
  const { join } = stable({ rideable: false, trained: false })
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 1 })
  gm.say({ t: 'follow', id: HORSE, leader: ada.id })
  ada.say({ t: 'mount', id: HORSE })
  for (const id of [ada.id, HORSE]) gm.say({ t: 'combat', id, on: true })
  gm.say({ t: 'encounter.begin' })
  gm.say({ t: 'encounter.order', ids: [HORSE, ada.id] })
  const encounter = () => ofType(ada.inbox, 'encounter').at(-1)?.encounter
  turnsUntil(ada.inbox, ada.id, { [HORSE]: gm })
  assert.deepEqual(encounter()?.order.map(one => one.id), [HORSE, ada.id], 'its Initiative is its own')
  assert.equal(ofType(ada.inbox, 'turn').at(-1)?.turn?.steed, undefined, 'she has no mount to steer')
  ada.step(4, 1, EAST)
  assert.equal(notices(ada.inbox).at(-1), 'Horse goes where it likes.')
  ada.say({ t: 'turn.end' })
  assert.equal(encounter()?.turn, HORSE, 'and its turn comes as its own')
})

test('ridden, a controlled mount takes no Reactions: a foe leaving its reach asks only its rider (owner, 2026-11-30)', () => {
  const { join } = stable({ disposition: 'friendly' }, [{ ...goblin, x: 2, y: 2 }])
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 1 })
  ada.say({ t: 'mount', id: HORSE })
  for (const id of [ada.id, HORSE, GOBLIN]) gm.say({ t: 'combat', id, on: true })
  gm.say({ t: 'encounter.begin' })
  gm.say({ t: 'control', id: GOBLIN })
  turnsUntil(ada.inbox, GOBLIN, { [ada.id]: ada })
  gm.step(1, 3, WEST)
  const asked = ofType(ada.inbox, 'reaction.ask').concat(ofType(gm.inbox, 'reaction.ask'))
  assert.deepEqual(asked.map(each => each.actor), [ada.id], 'its rider is asked; the horse under her is not')
  ada.say({ t: 'reaction.answer', id: asked[0]!.id, take: false })
  const horseAttacks = ofType(ada.inbox, 'log').filter(line => line.id === HORSE && line.text.includes('Opportunity Attack'))
  assert.equal(horseAttacks.length, 0, 'nor does it take one by itself')
})

test('a rider\'s rest rests the mount she rides, as though she got down for it (owner, 2026-11-30)', () => {
  const { world, join } = stable()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 1 })
  ada.say({ t: 'mount', id: HORSE })
  world.creatures.get(HORSE)!.riddenHard = 7200
  assert.equal(world.mounts.readiness(world.seats.player(ada.id)!), 'tired')
  gm.say({ t: 'rest', id: ada.id, kind: 'long' })
  assert.equal(world.mounts.readiness(world.seats.player(ada.id)!), 'ready')
})
