import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ClientMessage } from '../types/protocol/protocol.ts'
import { parseClientMessage } from './ws-messages.ts'

/** One of every message a client sends, so a message the protocol gains and the check forgets is caught here. */
const EVERY_KIND: { [T in ClientMessage['t']]: Extract<ClientMessage, { t: T }> } = {
  'hello': { t: 'hello', v: 2, token: 'a-token-of-the-right-shape', enter: { mode: 'gm', world: 'dungeon-nexus', scene: 'cellar' } },
  'move': { t: 'move', x: 3, y: 4, facing: 2, elevation: 5 },
  'movement': { t: 'movement', action: 'fly' },
  'jump': { t: 'jump', to: { x: 4, y: 2 } },
  'mount': { t: 'mount', id: 'test/room/horse' },
  'dismount': { t: 'dismount' },
  'steed': { t: 'steed', verb: 'dash' },
  'select': { t: 'select', cost: 'action', verb: 'dash' },
  'target': { t: 'target', id: null },
  'equip': { t: 'equip', id: 'someone', item: 'Greatsword', place: 'both' },
  'encounter.end': { t: 'encounter.end' },
  'encounter.resume': { t: 'encounter.resume' },
  combat: { t: 'combat', id: 'test/hall/wolf', on: true },
  hidden: { t: 'hidden', id: 'nexus/cellar/rat', hidden: true },
  reset: { t: 'reset', what: 'scene', id: 'crypt~delvers' },
  'combat.surprised': { t: 'combat.surprised', id: 'test/hall/wolf', on: false },
  'encounter.begin': { t: 'encounter.begin' },
  chat: { t: 'chat', text: '/gmr 1d20 # sneaking', rollMode: 'publicroll' },
  rollMode: { t: 'rollMode', mode: 'gmroll' },
  'chat.clear': { t: 'chat.clear' },
  'table.draw': { t: 'table.draw', id: 'aB3dE5gH7jK9mN1p' },
  'journal.show': { t: 'journal.show', id: 'aB3dE5gH7jK9mN1p', to: null, grant: true },
  'playlist.play': { t: 'playlist.play', id: 'aB3dE5gH7jK9mN1p', sound: null },
  'playlist.stop': { t: 'playlist.stop', id: 'aB3dE5gH7jK9mN1p', sound: 'cD3dE5gH7jK9mN1p' },
  'playlist.skip': { t: 'playlist.skip', id: 'aB3dE5gH7jK9mN1p' },
  'cards.deal': { t: 'cards.deal', deck: 'aB3dE5gH7jK9mN1p', to: ['cD3dE5gH7jK9mN1p'], count: 5, how: 'top' },
  'cards.draw': { t: 'cards.draw', hand: 'cD3dE5gH7jK9mN1p', deck: 'aB3dE5gH7jK9mN1p', count: 1, how: 'random' },
  'cards.pass': { t: 'cards.pass', from: 'cD3dE5gH7jK9mN1p', to: 'eF3dE5gH7jK9mN1p', cards: ['gH3dE5gH7jK9mN1p'] },
  'cards.shuffle': { t: 'cards.shuffle', id: 'aB3dE5gH7jK9mN1p' },
  'cards.reset': { t: 'cards.reset', id: 'aB3dE5gH7jK9mN1p' },
  'cards.flip': { t: 'cards.flip', id: 'cD3dE5gH7jK9mN1p', card: 'gH3dE5gH7jK9mN1p' },
  'playlist.ended': { t: 'playlist.ended', id: 'aB3dE5gH7jK9mN1p', sound: 'cD3dE5gH7jK9mN1p', at: 1000 },
  'chat.delete': { t: 'chat.delete', id: 'a-message' },
  'chat.reveal': { t: 'chat.reveal', id: 'a-message' },
  'chat.private': { t: 'chat.private', id: 'a-message' },
  'fog.reset': { t: 'fog.reset' },
  'template.place': { t: 'template.place', template: { t: 'cone', x: 2.5, y: 3, distance: 15, direction: 90 } },
  'template.remove': { t: 'template.remove', id: 'template-1' },
  'template.clear': { t: 'template.clear' },
  flag: { t: 'flag', name: 'met-the-sentry', on: true },
  variable: { t: 'variable', name: 'visits', value: null },
  'call.answer': { t: 'call.answer', id: 'a-call', answer: 1, text: 'The gate creaks open.' },
  'event.control': { t: 'event.control', holder: 'region:yard/yard/gate', event: 'event-1', do: 'hold' },
  'improvised.check': { t: 'improvised.check', id: 'some-action', check: 'Perception', dc: 15 },
  sheet: { t: 'sheet', id: 'ada-character' },
  bar: { t: 'bar', id: 'ada-character', bar: 'HP', value: 4 },
  give: { t: 'give', id: 'ada-character', item: 'Torch', count: -1 },
  'item.drop': { t: 'item.drop', item: { name: 'Torch', count: 2 }, to: { at: { x: 3, y: 4 } }, from: 'ada-character' },
  'revive': { t: 'revive', id: 'someone' },
  'turn.end': { t: 'turn.end' },
  'reaction.answer': { t: 'reaction.answer', id: 'reaction-1', take: true },
  reactions: { t: 'reactions', mode: 'auto' },
  'group.leave': { t: 'group.leave' },
  'group.split': { t: 'group.split' },
  'road.back': { t: 'road.back' },
  'road.encounter': { t: 'road.encounter', id: 'someone' },
  'choice.mode': { t: 'choice.mode', choice: 'luck', mode: 'always' },
  'encounter.order': { t: 'encounter.order', ids: ['a', 'b'] },
  'rest': { t: 'rest', id: 'someone', kind: 'long' },
  'status': { t: 'status', id: 'test/arena/goblin', status: 'prone', on: true },
  'say': { t: 'say', text: 'Well met.' },
  'act': { t: 'act', text: 'I try to pry the barrel open.' },
  'resolve': { t: 'resolve', id: 'an-action', text: 'The lid comes off with a crack.' },
  'role.give': { t: 'role.give', id: 'someone', role: 'trusted' },
  'go': { t: 'go', world: 'dungeon-nexus', scene: 'cellar', level: -1 },
  'use': { t: 'use', way: 'lift', level: -2 },
  'control': { t: 'control', id: 'dungeon-nexus/cellar/rat' },
  'place': { t: 'place', id: 'dungeon-nexus/cellar/rat', x: 2, y: 7 },
  'go.to': { t: 'go.to', id: 'dungeon-nexus/cellar/rat', x: 4, y: 7 },
  'follow': { t: 'follow', id: 'dungeon-nexus/cellar/rat', leader: null },
  'command': { t: 'command', id: 'dungeon-nexus/cellar/rat', on: true },
  'intent': { t: 'intent', actor: 'dungeon-nexus/cellar/rat', intent: { do: 'say', text: 'Squeak.' } },
}

test('the socket accepts every message the protocol defines', () => {
  for (const message of Object.values(EVERY_KIND)) assert.deepEqual(parseClientMessage(JSON.stringify(message)), message, message.t)
  assert.deepEqual(parseClientMessage(JSON.stringify({ t: 'control', id: null })), { t: 'control', id: null }, 'letting go')
  assert.deepEqual(parseClientMessage(JSON.stringify({ t: 'movement', action: null })), { t: 'movement', action: null }, 'preferring no way')
})

test('the socket drops what is not a message, or not one of the right shape', () => {
  const bad = [
    '{', '[]', '{"t":"teleport"}', '{"t":"role.give","id":"x","role":"overlord"}', '{"t":"move","x":1.5,"y":0,"facing":0}',
    '{"t":"hello","v":2,"token":"a-token","enter":{"mode":"god","world":"w","scene":"s"}}', '{"t":"hello","v":2,"token":"a-token"}',
    '{"t":"use","way":"lift","level":0.5}', '{"t":"go","world":"w","scene":"s","level":99}', '{"t":"movement","action":"teleport"}',
    '{"t":"jump","to":{"x":1.5,"y":2}}',
    '{"t":"call.answer","id":"c","answer":4}', '{"t":"event.control","holder":"h","do":"delete"}',
  ]
  for (const text of bad) {
    assert.equal(parseClientMessage(text), null, text)
  }
})
