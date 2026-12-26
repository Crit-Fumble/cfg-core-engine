import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ofType } from '../../testing/system.ts'
import { GM, WALK_MS, NORTH, EAST, SOUTH, WEST, hallWithCreatures } from '../../testing/world.ts'

/** A creature's look as the 2D actor of that name, on a pawn. */
/** A creature's look with no stat block: its kind's DCSS tile, standing on a pawn. */
const kindLook = (path: string) => ({ portrait: '', token: `dcss/mon/${path}`, figure: 'pawn', body: '', skin: '' })

test('a map\'s creatures are on it for everyone, named, where they start', () => {
  const { join } = hallWithCreatures()
  const ada = join('ada')
  assert.deepEqual(ofType(ada.inbox, 'zone')[0]?.actors.slice(1), [
    { id: 'test/hall/wolf', x: 7, y: 1, facing: SOUTH, name: 'Gray wolf', kind: 'animal', disposition: 'neutral', look: kindLook('animals/jackal.png') },
    { id: 'test/hall/keeper', x: 1, y: 4, facing: NORTH, name: 'Innkeeper', kind: 'npc', disposition: 'neutral', look: kindLook('human.png') },
  ], 'each stands as its kind\'s 2D actor, with no stat block')
})

test('a creature\'s disposition is the one its Game Master set, or else its kind\'s: a monster is hostile', () => {
  const { world, join, hall } = hallWithCreatures()
  world.replaceMap({ ...hall, rev: 2, creatures: [{ ...hall.creatures[0]!, kind: 'monster' }, { ...hall.creatures[1]!, disposition: 'friendly' }] })
  const ada = join('ada')
  assert.deepEqual(ofType(ada.inbox, 'zone')[0]?.actors.slice(1).map(actor => actor.disposition), ['hostile', 'friendly'])
})

test('a creature\'s rules set off when a character comes near or says the words, and what it does goes in the game log', () => {
  const { world, join, wait } = hallWithCreatures()
  const ada = join('ada')
  ada.say({ t: 'say', text: 'Hello?' })
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: 'test/hall/keeper', name: 'Innkeeper', text: 'says, "Welcome, traveler."' })

  world.tick()
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text === 'growls.'), false, 'the wolf is 6 squares off')
  for (const [x, facing] of [[2, EAST], [3, EAST], [4, EAST]] as const) {
    ada.step(x, 1, facing)
    wait(WALK_MS)
    world.tick()
  }
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: 'test/hall/wolf', name: 'Gray wolf', text: 'growls.' }, 'within 3 squares, once')
  for (let tick = 0; tick < 40; tick++) {
    wait(100)
    world.tick()
  }
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 5, y: 1, facing: WEST }, 'it walked up beside her at its Speed, and stopped')
  assert.equal(ofType(ada.inbox, 'actor.move').filter(move => move.id === 'test/hall/wolf')[0]?.ms, 750, 'Speed 40 is three quarters of a second a square')
  assert.equal(ofType(ada.inbox, 'log').filter(line => line.text === 'growls.').length, 1, 'staying near does not set it off again')
})

test('a Game Master takes a creature over: its steps and words are theirs, and its behavior waits until they let go', () => {
  const { world, join, wait } = hallWithCreatures()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'control', id: 'test/hall/wolf' })
  assert.deepEqual(ofType(gm.inbox, 'controlling').at(-1), { t: 'controlling', id: 'test/hall/wolf' })
  assert.deepEqual(ofType(gm.inbox, 'pace').at(-1), {
    t: 'pace', walkMs: 750, hurriedMs: null, lines: ['Playing Gray wolf (Animal).', 'Walks a square in 0.75 s.', 'Climbing here.'],
    action: 'walk', prefer: null,
    ways: { walk: { walkMs: 750, hurriedMs: null }, climb: { walkMs: 1500, hurriedMs: null }, swim: { walkMs: 1500, hurriedMs: null } },
    jump: { long: 15, high: 5 },
  })
  ada.say({ t: 'control', id: 'test/hall/wolf' })
  assert.equal(ofType(ada.inbox, 'controlling').length, 0, 'a player takes over nothing')

  gm.step(6, 1, WEST)
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 6, y: 1, facing: WEST })
  assert.deepEqual(ofType(ada.inbox, 'actor.move').at(-1), { t: 'actor.move', id: 'test/hall/wolf', x: 6, y: 1, facing: WEST, ms: 750 })
  gm.say({ t: 'say', text: 'Grr.' })
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: 'test/hall/wolf', name: 'Gray wolf', text: 'says, "Grr."' })

  ada.step(2, 1, EAST)
  wait(WALK_MS)
  ada.step(3, 1, EAST)
  world.tick()
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text === 'growls.'), false, 'its own rules wait while it is played')
  gm.say({ t: 'control', id: null })
  assert.deepEqual(ofType(gm.inbox, 'controlling').at(-1), { t: 'controlling', id: null })
  world.tick()
  assert.equal(ofType(ada.inbox, 'log').at(-1)?.text, 'growls.', 'let go, it notices her')
})

test('a map saved again keeps its creatures as play left them, whoever plays one still playing it; one it drops is gone, one it gains comes', () => {
  const { world, join, hall } = hallWithCreatures()
  const gm = join('gm', GM)
  gm.say({ t: 'control', id: 'test/hall/wolf' })
  gm.step(6, 1, WEST)
  world.replaceMap({ ...hall, rev: 2 })
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 6, y: 1, facing: WEST }, 'where it stood')
  assert.deepEqual(ofType(gm.inbox, 'controlling').at(-1), { t: 'controlling', id: 'test/hall/wolf' })
  const wall = (rows: readonly string[]): string[] => rows.map((row, y) => (y === 1 ? '#####.##.#' : row))
  const walled = { ...hall, rev: 3, rows: wall(hall.rows), levels: hall.levels.map(level => ({ ...level, rows: wall(level.rows) })) }
  world.replaceMap(walled)
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 5, y: 1, facing: WEST }, 'a wall where it stood puts it on the nearest open square')
  world.replaceMap({ ...hall, rev: 4, creatures: hall.creatures.filter(each => each.id !== 'wolf') })
  assert.equal(world.creatureAt('test/hall/wolf'), null, 'a creature taken off the map is gone')
  assert.deepEqual(ofType(gm.inbox, 'controlling').at(-1), { t: 'controlling', id: null }, 'and let go')
  world.replaceMap({ ...hall, rev: 5 })
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 7, y: 1, facing: SOUTH }, 'one the map gains comes where it starts')

  // Turned or moved in the builder, it stands as the map now says, as a Foundry token moved does.
  gm.say({ t: 'place', id: 'test/hall/wolf', x: 3, y: 3 })
  const turned = hall.creatures.map(each => (each.id === 'wolf' ? { ...each, facing: WEST } : each))
  world.replaceMap({ ...hall, rev: 6, creatures: turned })
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 3, y: 3, facing: WEST }, 'turned where it stands')
  world.replaceMap({ ...hall, rev: 7, creatures: turned.map(each => (each.id === 'wolf' ? { ...each, x: 5, y: 2 } : each)) })
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 5, y: 2, facing: WEST }, 'moved to its new square')
})

test('a Game Master puts a character or a creature on any open square at once, through walls; nobody else may, and a wall is no place', () => {
  const { world, join } = hallWithCreatures()
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: 'test/hall/wolf', x: 2, y: 3 })
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 2, y: 3, facing: SOUTH })
  assert.deepEqual(ofType(ada.inbox, 'actor.move').at(-1), { t: 'actor.move', id: 'test/hall/wolf', x: 2, y: 3, facing: SOUTH, ms: 0 })

  gm.say({ t: 'place', id: ada.id, x: 8, y: 4 })
  assert.deepEqual(ofType(ada.inbox, 'position').at(-1), { t: 'position', x: 8, y: 4, facing: NORTH }, 'her character stands there')
  assert.deepEqual(ofType(bo.inbox, 'actor.move').at(-1), { t: 'actor.move', id: ada.id, x: 8, y: 4, facing: NORTH, ms: 0 })

  gm.say({ t: 'place', id: ada.id, x: 0, y: 0 })
  assert.deepEqual(ofType(gm.inbox, 'notice').at(-1), { t: 'notice', text: 'Nothing can stand there.' })
  const stays = { t: 'actor.move', id: ada.id, x: 8, y: 4, facing: NORTH, ms: 0 }
  assert.deepEqual(ofType(gm.inbox, 'actor.move').at(-1), stays, 'it stays, and the Game Master sees where')

  const before = ofType(ada.inbox, 'actor.move').length
  bo.say({ t: 'place', id: 'test/hall/wolf', x: 5, y: 1 })
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 2, y: 3, facing: SOUTH }, 'a player puts nothing anywhere')
  assert.equal(ofType(ada.inbox, 'actor.move').length, before)
})

test('a Game Master gives a player a follower, which walks after their character and takes the way it takes', () => {
  const { world, join, wait } = hallWithCreatures()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'follow', id: 'test/hall/keeper', leader: ada.id })
  assert.deepEqual(ofType(ada.inbox, 'followers').at(-1), { t: 'followers', followers: [{ id: 'test/hall/keeper', name: 'Innkeeper', kind: 'npc' }] })
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: 'test/hall/keeper', name: 'Innkeeper', text: 'follows ada\'s character.' })
  assert.equal(ofType(ada.inbox, 'actor.add').at(-1)?.actor.leader, ada.id, 'everyone there sees whom it follows')
  for (const [x, facing] of [[2, EAST], [3, EAST], [4, EAST]] as const) {
    ada.step(x, 1, facing)
    wait(WALK_MS)
    world.tick()
  }
  for (let tick = 0; tick < 60; tick++) {
    wait(100)
    world.tick()
  }
  const keeper = world.creatureAt('test/hall/keeper')
  assert.ok(keeper && Math.max(Math.abs(keeper.x - 4), Math.abs(keeper.y - 1)) <= 1, `it walked up beside her, to ${JSON.stringify(keeper)}`)
})

test('a member may drive a creature that follows their character, or any on a map whose scenes they direct, while they are here', () => {
  const { world, join } = hallWithCreatures()
  const [ada, gm] = [join('ada'), join('gm', GM)]
  gm.say({ t: 'follow', id: 'test/hall/keeper', leader: ada.id })
  assert.equal(world.creatureFor('ada', 'test/hall/keeper')?.id, 'test/hall/keeper')
  assert.equal(world.creatureFor('ada', 'test/hall/wolf'), null, 'one that does not follow her')
  assert.equal(world.creatureFor('gm', 'test/hall/wolf')?.id, 'test/hall/wolf')
  assert.equal(world.creatureFor('gm', 'test/hall/nobody'), null)
  world.disconnect(gm.id)
  assert.equal(world.creatureFor('gm', 'test/hall/wolf'), null, 'nor one away')
})

test('a player hires only a hireable creature that follows nobody, from beside it', () => {
  const { world, join, hall, wait } = hallWithCreatures()
  world.replaceMap({ ...hall, rev: 2, creatures: hall.creatures.map(each => (each.id === 'keeper' ? { ...each, hireable: true } : each)) })
  const ada = join('ada')
  ada.say({ t: 'follow', id: 'test/hall/wolf', leader: ada.id })
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'Gray wolf is not for hire.' })
  ada.say({ t: 'follow', id: 'test/hall/keeper', leader: ada.id })
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'Stand beside Innkeeper to hire them.' })
  ada.step(1, 2, SOUTH)
  world.tick()
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'Stand beside Innkeeper to hire them.' }, 'a square still between them')
  wait(WALK_MS)
  ada.step(1, 3, SOUTH)
  ada.say({ t: 'follow', id: 'test/hall/keeper', leader: ada.id })
  assert.deepEqual(ofType(ada.inbox, 'followers').at(-1)?.followers.map(each => each.id), ['test/hall/keeper'])
  const bo = join('bo')
  bo.say({ t: 'follow', id: 'test/hall/keeper', leader: bo.id })
  assert.deepEqual(ofType(bo.inbox, 'notice').at(-1), { t: 'notice', text: 'Innkeeper is not for hire.' }, 'it follows someone already')
})

test('a follower goes back where it belongs once let go or once its character is no more, stays with it while its player is away, ' +
  'and is kept through its map being saved', () => {
  const { world, join, hall } = hallWithCreatures()
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  gm.say({ t: 'follow', id: 'test/hall/keeper', leader: ada.id })
  ada.say({ t: 'control', id: 'test/hall/keeper' })
  assert.deepEqual(ofType(ada.inbox, 'controlling').at(-1), { t: 'controlling', id: 'test/hall/keeper' }, 'its player drives it')
  bo.say({ t: 'control', id: 'test/hall/keeper' })
  assert.equal(ofType(bo.inbox, 'controlling').length, 0, 'nobody else does')
  ada.step(2, 4, EAST)
  assert.deepEqual(world.creatureAt('test/hall/keeper'), { x: 2, y: 4, facing: EAST })
  ada.say({ t: 'control', id: null })
  world.replaceMap({ ...hall, rev: 2 })
  assert.deepEqual(world.creatureAt('test/hall/keeper'), { x: 2, y: 4, facing: EAST }, 'saving its map keeps it where it is')
  bo.say({ t: 'follow', id: 'test/hall/keeper', leader: null })
  assert.equal(ofType(ada.inbox, 'followers').at(-1)?.followers.length, 1, 'only its player or a Game Master lets it go')
  ada.say({ t: 'follow', id: 'test/hall/keeper', leader: null })
  assert.deepEqual(ofType(ada.inbox, 'followers').at(-1), { t: 'followers', followers: [] })
  assert.equal(ofType(ada.inbox, 'log').at(-1)?.text, 'goes its own way.')
  gm.say({ t: 'follow', id: 'test/hall/wolf', leader: bo.id })
  world.disconnect(bo.id)
  assert.equal(ofType(ada.inbox, 'actor.add').at(-1)?.actor.leader, bo.id, 'its player away, the wolf still follows their character')
  world.remove(bo.id)
  assert.equal(ofType(ada.inbox, 'actor.add').at(-1)?.actor.leader, undefined, 'the character deleted, the wolf follows nobody')
})

test('one who directs sends a creature walking to a square, as a double-click walks the one driven; a player may not', () => {
  const { world, join, wait } = hallWithCreatures()
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'go.to', id: 'test/hall/wolf', x: 2, y: 2 })
  gm.say({ t: 'go.to', id: 'test/hall/keeper', x: 4, y: 4 })
  for (let tick = 0; tick < 40; tick++) {
    wait(100)
    world.tick()
  }
  assert.deepEqual(world.creatureAt('test/hall/keeper'), { x: 4, y: 4, facing: EAST }, 'it walked there')
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 7, y: 1, facing: SOUTH }, 'a player sends no creature anywhere')
})

test('one who directs commands a creature: a step that asks sends them a cue, and their intents steer it', () => {
  const { world, join, hall, wait } = hallWithCreatures()
  const asks = {
    id: 'asks', name: 'Asks',
    pages: [{ conditions: [], trigger: { on: 'near' as const, within: 3 }, commands: [{ do: 'ask' as const, text: 'Someone comes near.' }] }],
  }
  world.replaceMap({ ...hall, rev: 2, creatures: hall.creatures.map(each => (each.id === 'wolf' ? { ...each, events: [asks] } : each)) })
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'command', id: 'test/hall/wolf', on: true })
  assert.equal(ofType(ada.inbox, 'commanding').length, 0, 'a player commands nothing')
  gm.say({ t: 'command', id: 'test/hall/wolf', on: true })
  assert.deepEqual(ofType(gm.inbox, 'commanding').at(-1), { t: 'commanding', ids: ['test/hall/wolf'] })
  for (const [x, facing] of [[2, EAST], [3, EAST], [4, EAST]] as const) {
    ada.step(x, 1, facing)
    wait(WALK_MS)
    world.tick()
  }
  assert.deepEqual(ofType(gm.inbox, 'cue'), [{ t: 'cue', actor: 'test/hall/wolf', why: 'Someone comes near.', by: ada.id }], 'woken once, by the rule')
  gm.say({ t: 'intent', actor: 'test/hall/wolf', intent: { do: 'say', text: 'Grr.' } })
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: 'test/hall/wolf', name: 'Gray wolf', text: 'says, "Grr."' })
  gm.say({ t: 'intent', actor: 'test/hall/wolf', intent: { do: 'approach', target: ada.id } })
  for (let tick = 0; tick < 40; tick++) {
    wait(100)
    world.tick()
  }
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 5, y: 1, facing: WEST }, 'it walked up beside her')
  ada.say({ t: 'intent', actor: 'test/hall/wolf', intent: { do: 'go-home' } })
  wait(2000)
  world.tick()
  assert.deepEqual(world.creatureAt('test/hall/wolf'), { x: 5, y: 1, facing: WEST }, 'nobody else steers it')
  for (let said = 0; said < 5; said++) gm.say({ t: 'intent', actor: 'test/hall/wolf', intent: { do: 'emote', text: 'paces.' } })
  assert.deepEqual(ofType(gm.inbox, 'notice').at(-1), { t: 'notice', text: 'Gray wolf is talking too fast.' }, 'held to the limit a player\'s words are')
})

test('a creature and a character the game system draws smaller are told so on the map, and one drawn at full size is told nothing', async () => {
  const { testMap } = await import('../../testing/maps.ts')
  const { contentOf, makeWorld } = await import('../../testing/world.ts')
  const room = {
    ...testMap({ id: 'room', legend: { '.': 'floor' }, rows: ['.....', '.....'] }),
    creatures: [
      { id: 'kobold', name: 'Kobold', kind: 'monster' as const, x: 3, y: 1, facing: WEST, speed: 30, events: [], statBlock: 'small' },
      { id: 'guard', name: 'Guard', kind: 'monster' as const, x: 4, y: 1, facing: WEST, speed: 30, events: [] },
    ],
  }
  const { join } = makeWorld(contentOf(room))
  const pip = join('pip', { state: { small: true } })
  const actors = ofType(pip.inbox, 'zone').at(-1)!.actors
  const drawn = (id: string): number | undefined => actors.find(actor => actor.id === id)?.drawn
  assert.equal(drawn('test/room/kobold'), 0.75)
  assert.equal(drawn('test/room/guard'), undefined)
  assert.equal(drawn(pip.id), 0.75, 'a character, from its sheet')
})

test('a Large creature stands where its whole space fits, fills its squares, and squeezes through a doorway one square wide, slowly', async () => {
  const { testMap } = await import('../../testing/maps.ts')
  const { contentOf, makeWorld } = await import('../../testing/world.ts')
  // Two rooms joined by a doorway one square wide at 4, 2, and an ogre set down where its space takes a wall, so nudged.
  const room = {
    ...testMap({ id: 'room', legend: { '.': 'floor', '#': 'wall' }, rows: ['##########', '#...#....#', '#.......##', '#...#....#', '##########'] }),
    creatures: [{ id: 'ogre', name: 'Ogre', kind: 'monster' as const, x: 7, y: 3, facing: WEST, speed: 40, events: [], statBlock: 'large' }],
  }
  const { world, join, wait } = makeWorld(contentOf(room))
  const gm = join('gm', GM)
  const ogre = ofType(gm.inbox, 'zone')[0]!.actors.find(actor => actor.id === 'test/room/ogre')!
  assert.equal(ogre.size, 2, 'told it is two squares across')
  assert.deepEqual([ogre.x, ogre.y], [6, 2], 'nudged to the nearest square its space fits: at 7, 3 it took a wall')
  gm.say({ t: 'control', id: 'test/room/ogre' })
  const ada = join('ada')
  const moves = (): number[] => ofType(ada.inbox, 'actor.move').filter(move => move.id === 'test/room/ogre').map(move => move.ms)
  const middle = (): unknown => world.creatures.holder('test/room/ogre')?.at
  assert.deepEqual(middle(), { x: 7, y: 3 }, 'standing free, the middle of its four squares')
  for (const [x, y] of [[5, 2], [4, 2], [3, 2], [2, 2]] as const) {
    gm.step(x, y, WEST)
    wait(2000)
    // In the doorway it takes up only the squares it is squeezed into (owner, 2026-11-28), as many as fit: the doorway's and the
    // one east of it, not the wall south of them; its events play from the middle of those.
    if (x === 4) assert.deepEqual(middle(), { x: 5, y: 2.5 })
  }
  assert.deepEqual(world.creatureAt('test/room/ogre'), { x: 2, y: 2, facing: WEST }, 'through the doorway, whose south square is wall')
  const [open, into, through, out] = moves()
  assert.deepEqual([into, through, out], [open! * 2, open! * 2, open], 'squeezed into the doorway and through it as Difficult Terrain, then free')
})
