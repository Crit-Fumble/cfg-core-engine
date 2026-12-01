import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { WorldDocument } from '../src/models/documents.ts'
import type { GroupDocument, TravelView } from '../src/models/travel.ts'
import { testMap } from '../src/testing/maps.ts'
import { ofType } from '../src/testing/system.ts'
import type { AtTable } from '../src/world/world.ts'
import { contentOf, GM, makeWorld, ROOM } from '../src/testing/world.ts'

const travelOf = (inbox: Parameters<typeof ofType>[0]): TravelView | null | undefined => ofType(inbox, 'travel').at(-1)?.travel
const groupsOf = (world: ReturnType<typeof makeWorld>['world'], id = 'test') =>
  world.documents.all(id, 'actors').filter(doc => doc.type === 'group') as unknown as (WorldDocument & GroupDocument)[]

test('a party has a Group actor in each world it plays in, as dnd5e keeps one, owned by its Game Masters and Assistant GMs', () => {
  const crypt = testMap({ id: 'crypt', world: 'elsewhere', legend: { '.': 'floor', '#': 'wall' }, rows: ['#####', '#...#', '#####'] })
  const { join, world } = makeWorld(contentOf(ROOM, crypt))
  const delvers = { id: 'delvers', name: 'The Delvers' }
  const ada = join('ada', { party: { ...delvers, role: 'game_master' } })
  const bo = join('bo', { party: { ...delvers, role: 'player' } })
  const gm = join('gm', GM)
  const [group] = groupsOf(world)
  assert.ok(group)
  const folder = world.documents.folders('test').find(each => each._id === group.folder)
  assert.deepEqual([folder?.name, folder?.type], ['Party', 'Actor'], 'in the world\'s Party folder')
  assert.deepEqual({ ...group, _id: '', folder: '' }, {
    _id: '', name: 'The Delvers', type: 'group', img: null, folder: '', sort: 0, ownership: { default: 0, ada: 3, bo: 2 },
    system: {
      description: { full: '', summary: '' }, members: [{ actor: 'ada-character' }, { actor: 'bo-character' }], primaryVehicle: null,
      details: { xp: { value: null } }, attributes: { travel: { pace: 'normal', paces: {}, speeds: {}, time: 8, units: 'mph' } },
    },
    flags: { playtable: { party: 'delvers' } },
  }, 'its Game Master owns it and a Player observes it')
  assert.deepEqual(travelOf(ada.inbox), {
    group: group._id, name: 'The Delvers', paces: [{ id: 'slow', label: 'Slow' }, { id: 'normal', label: 'Normal' }, { id: 'fast', label: 'Fast' }],
    pace: 'normal', moving: 'normal', forcedBy: null, members: ['ada\'s character', 'bo\'s character'], mounts: [], party: true, canSet: true, riding: false,
    hard: { on: false, may: false, why: 'Every member must ride a mount.' },
  })
  assert.equal(travelOf(bo.inbox)?.canSet, false)
  assert.equal(travelOf(gm.inbox), null, 'one who directs travels with nobody')
  // Its pace is changed as any Actor is, through the world's documents; everyone there is told.
  world.documents.put('test', 'actors', { ...group, system: { ...group.system, attributes: { travel: { ...group.system.attributes.travel, pace: 'fast' } } } })
  world.groups.refresh()
  assert.deepEqual([travelOf(ada.inbox)?.pace, travelOf(bo.inbox)?.moving], ['fast', 'fast'])
  const cy = join('cy', { party: { ...delvers, role: 'assistant_gm' }, world: 'elsewhere', scene: 'crypt' })
  const [there] = groupsOf(world, 'elsewhere')
  assert.deepEqual([there?.system.attributes.travel.pace, there?.ownership.cy, travelOf(cy.inbox)?.members], ['normal', 3, ['cy\'s character']],
    'another world has its own, its pace its own')
})

test('a solo player has a group of one; a slowed member holds the party to Slow; a deleted character leaves its groups', () => {
  const { join, world } = makeWorld()
  const party = { id: 'delvers', name: 'The Delvers', role: 'game_master' as const }
  const ada = join('ada', { party })
  join('bo', { party: { ...party, role: 'player' }, state: { walk: 2 } })
  const told = travelOf(ada.inbox)
  assert.deepEqual([told?.pace, told?.moving, told?.forcedBy], ['normal', 'slow', 'bo\'s character\'s Speed is half or less of normal'])
  const sol = join('sol')
  assert.deepEqual([travelOf(sol.inbox)?.name, travelOf(sol.inbox)?.members, travelOf(sol.inbox)?.party, travelOf(sol.inbox)?.canSet],
    ['sol\'s character', ['sol\'s character'], false, true])
  assert.equal(groupsOf(world).length, 2)
  world.remove('sol-character')
  world.remove('bo-character')
  assert.deepEqual(groupsOf(world).map(group => group.system.members), [[{ actor: 'ada-character' }]], 'its group of one goes; it leaves the party\'s')
})

test('a character\'s Actor changed through the world\'s documents is read over it in play', () => {
  const known = new Map<string, AtTable>()
  const { join, world } = makeWorld(undefined, {}, undefined, known)
  const ada = join('ada')
  const at = known.get('ada-character')!
  known.set('ada-character', { ...at, actor: { system: { attributes: { hp: { value: 4 } } }, items: [], effects: [] } })
  world.actorsChanged()
  assert.equal((world.seats.player(ada.id)!.state as { hp: number }).hp, 4, 'its Hit Points its owner set')
  assert.equal(ofType(ada.inbox, 'bars').at(-1)?.bars[0]?.value, 4, 'and its player is shown them')
})
