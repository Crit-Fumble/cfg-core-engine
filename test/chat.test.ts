import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChatView } from '../src/models/chat.ts'
import { ofType, type Inbox } from '../src/testing/system.ts'
import { testMap } from '../src/testing/maps.ts'
import { GM, contentOf, makeWorld, ROOM } from '../src/testing/world.ts'

const chats = (inbox: Inbox): ChatView[] => ofType(inbox, 'chat').map(each => each.message)
const last = (inbox: Inbox): ChatView | undefined => chats(inbox).at(-1)

test('a roll typed in chat rolls its formula with the speaker\'s roll data and its flavor, for everyone on the map', () => {
  const { join } = makeWorld(contentOf(ROOM), {}, undefined, undefined, [3, 5])
  const ada = join('ada')
  const bo = join('bo')
  ada.say({ t: 'chat', text: '/r 2d6 + @prof # Firebolt', rollMode: 'publicroll' })
  const roll = { label: 'Firebolt', formula: '2d6 + 2', faces: [3, 5], total: 10 }
  const { id, timestamp } = last(ada.inbox)!
  const seen = { id, timestamp, author: 'ada', name: 'ada\'s character', style: 'roll', text: '10', flavor: 'Firebolt', rolls: [roll] }
  assert.deepEqual(last(ada.inbox), { ...seen, own: true })
  assert.deepEqual(last(bo.inbox), seen)
  ada.say({ t: 'chat', text: '/r 2d', rollMode: 'publicroll' })
  assert.match(ofType(ada.inbox, 'notice').at(-1)?.text ?? '', /./, 'a formula that does not read is refused, and said why')
})

test('roll modes as Foundry\'s: a private roll those who direct and its author see, a blind one only those who direct, a self roll its author', () => {
  const { join } = makeWorld(contentOf(ROOM), {}, undefined, undefined, [11, 12, 13, 14])
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  const sees = (text: string, mode: 'publicroll' | 'gmroll' = 'publicroll') => {
    ada.say({ t: 'chat', text, rollMode: mode })
    return [ada, bo, gm].map(each => (last(each.inbox)?.hidden ? 'hidden' : last(each.inbox)?.text))
  }
  assert.deepEqual(sees('/gmr 1d20'), ['11', 'hidden', '11'])
  assert.deepEqual(sees('/br 1d20'), ['hidden', 'hidden', '12'])
  assert.equal(last(ada.inbox)?.blind, true)
  assert.deepEqual(sees('/sr 1d20'), ['13', 'hidden', 'hidden'])
  assert.deepEqual(sees('/r 1d20', 'gmroll'), ['14', 'hidden', '14'], '/r rolls in the member\'s roll mode')
  assert.equal(last(bo.inbox)?.rolls, undefined, 'a hidden roll carries no result')
})

test('a chat message\'s menu, as Foundry\'s: a private roll revealed and a public one made private, and one deleted by its author or a GM', () => {
  const { join } = makeWorld(contentOf(ROOM), {}, undefined, undefined, [11, 12, 13])
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  ada.say({ t: 'chat', text: '/gmr 1d20', rollMode: 'publicroll' })
  const id = last(ada.inbox)!.id
  assert.equal(last(bo.inbox)?.hidden, true)
  bo.say({ t: 'chat.reveal', id })
  assert.equal(last(bo.inbox)?.hidden, true, 'Bo may not reveal another\'s roll')
  ada.say({ t: 'chat.reveal', id })
  assert.deepEqual([last(bo.inbox)?.id, last(bo.inbox)?.text, last(bo.inbox)?.mode], [id, '11', undefined], 'revealed by its author, to everyone')
  gm.say({ t: 'chat.private', id })
  assert.deepEqual([last(bo.inbox)?.hidden, last(gm.inbox)?.text], [true, '11'], 'made private to those who direct')
  ada.say({ t: 'chat', text: '/ooc Hello\nthere', rollMode: 'publicroll' })
  assert.equal(last(bo.inbox)?.text, 'Hello<br>there', 'its lines kept, as Foundry\'s chat keeps them')
  const hello = last(ada.inbox)!.id
  bo.say({ t: 'chat.delete', id: hello })
  assert.equal(ofType(ada.inbox, 'chat.deleted').length, 0, 'not by Bo')
  gm.say({ t: 'chat.delete', id: hello })
  assert.deepEqual(ofType(bo.inbox, 'chat.deleted').at(-1), { t: 'chat.deleted', id: hello }, 'a GM deletes it for everyone')
})

test('a whisper reaches only those it is to, by their name or their character\'s; /gm, /players and /reply', () => {
  const { join } = makeWorld()
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  const told = (inbox: Inbox) => chats(inbox).map(each => each.text)
  ada.say({ t: 'chat', text: '/w [bo\'s character] meet me later', rollMode: 'publicroll' })
  assert.deepEqual([told(ada.inbox), told(bo.inbox), told(gm.inbox)], [['meet me later'], ['meet me later'], []])
  assert.deepEqual(last(bo.inbox)?.whisper, ['bo\'s character'])
  ada.say({ t: 'chat', text: '/gm I pocket the ring', rollMode: 'publicroll' })
  assert.deepEqual([told(bo.inbox).length, told(gm.inbox)], [1, ['I pocket the ring']])
  gm.say({ t: 'chat', text: '/reply Noted.', rollMode: 'publicroll' })
  assert.deepEqual(told(ada.inbox).at(-1), 'Noted.', '/reply answers the last whisper')
  assert.equal(told(bo.inbox).length, 1)
  gm.say({ t: 'chat', text: '/players Roll Initiative soon.', rollMode: 'publicroll' })
  assert.deepEqual([told(ada.inbox).at(-1), told(bo.inbox).at(-1)], ['Roll Initiative soon.', 'Roll Initiative soon.'])
  ada.say({ t: 'chat', text: '/w nobody hello', rollMode: 'publicroll' })
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'Nobody at the table goes by that name to whisper to.' })
})

test('words said in character are heard aloud; /ooc and a Game Master\'s words with no character are out of it; /em emotes; others are refused', () => {
  const { join } = makeWorld()
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'chat', text: 'Hello there', rollMode: 'publicroll' })
  assert.deepEqual(ofType(gm.inbox, 'said').at(-1), { t: 'said', id: ada.id, text: 'Hello there' })
  ada.say({ t: 'chat', text: '/ooc brb', rollMode: 'publicroll' })
  assert.deepEqual([last(gm.inbox)?.style, last(gm.inbox)?.text], ['ooc', 'brb'])
  gm.say({ t: 'chat', text: 'Welcome, all.', rollMode: 'publicroll' })
  assert.deepEqual([last(ada.inbox)?.style, last(ada.inbox)?.name], ['ooc', 'Game Master'])
  ada.say({ t: 'chat', text: '/em bows low.', rollMode: 'publicroll' })
  assert.deepEqual([last(gm.inbox)?.style, last(gm.inbox)?.text], ['emote', 'ada\'s character bows low.'])
  gm.say({ t: 'chat', text: '/em nods.', rollMode: 'publicroll' })
  assert.deepEqual(ofType(gm.inbox, 'notice').at(-1), { t: 'notice', text: 'You have no character to emote as.' })
  ada.say({ t: 'chat', text: '/teleport home', rollMode: 'publicroll' })
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: '/teleport is not a chat command.' })
})

test('the table keeps its chat, and one who comes back is shown what they may see of it', () => {
  const { world, join } = makeWorld(contentOf(ROOM), {}, undefined, undefined, [7])
  const ada = join('ada')
  join('gm', GM)
  ada.say({ t: 'chat', text: '/gmr 1d20 # sneak', rollMode: 'publicroll' })
  const kept = world.keep()
  assert.equal(kept.chat?.length, 1)
  const again = makeWorld(contentOf(ROOM), {}, kept)
  const bo = again.join('bo')
  again.world.chatLog.sendHistory(again.world.seats.player(bo.id)!)
  assert.deepEqual(ofType(bo.inbox, 'history').at(-1)?.lines.map(line => line.t === 'chat' && line.message.hidden), [true])
  const gm = again.join('another-gm', GM)
  again.world.chatLog.sendHistory(again.world.seats.player(gm.id)!)
  assert.deepEqual(ofType(gm.inbox, 'history').at(-1)?.lines.map(line => line.t === 'chat' && line.message.text), ['7'], 'whoever directs sees it whole')
})

test('chat is the table\'s, as Foundry\'s is the world\'s: one on another map is told what is said out of character and rolled, not what is said aloud', () => {
  const yard = testMap({ id: 'yard', legend: { '.': 'floor', '#': 'wall' }, rows: ['#####', '#...#', '#####'] })
  const { join } = makeWorld(contentOf(ROOM, yard), {}, undefined, undefined, [9])
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'go', world: 'test', scene: 'yard' })
  ada.say({ t: 'chat', text: 'Is anyone there?', rollMode: 'publicroll' })
  ada.say({ t: 'chat', text: '/ooc back in five', rollMode: 'publicroll' })
  ada.say({ t: 'chat', text: '/r 1d20', rollMode: 'publicroll' })
  assert.equal(ofType(gm.inbox, 'said').length, 0, 'words said aloud stay on their map')
  assert.deepEqual(chats(gm.inbox).map(each => each.text), ['back in five', '9'])
})

test('an inline roll in what is said is rolled as it is said, its total in bold and its formula after it', () => {
  const { join } = makeWorld(contentOf(ROOM), {}, undefined, undefined, [4, 6, 2])
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'chat', text: 'I swing for [[2d6 + @prof]]!', rollMode: 'publicroll' })
  assert.deepEqual(ofType(gm.inbox, 'said').at(-1)?.text, 'I swing for <strong>12</strong> (2d6 + @prof)!')
  ada.say({ t: 'chat', text: '/ooc that was [[1d4]], and [[2d]] stays', rollMode: 'publicroll' })
  assert.equal(last(gm.inbox)?.text, 'that was <strong>2</strong> (1d4), and [[2d]] stays')
})

test('the rules\' rolls for what a member drives are made in their roll mode, as Foundry shows them; a Game Master clears the log', () => {
  const { join, world } = makeWorld()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'rollMode', mode: 'gmroll' })
  const fighter = world.fights.fighterOf(world.seats.player(ada.id)!)!
  const roll = { label: 'Check', formula: '1d20', faces: [15], total: 15 }
  ada.say({ t: 'rollMode', mode: 'blindroll' })
  world.fights.log(fighter, { text: 'listens.', rolls: [roll] })
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: ada.id, text: '', mode: 'blindroll', by: 'ada', hidden: true }, 'blind: not hers')
  assert.deepEqual(ofType(gm.inbox, 'log').at(-1)?.rolls, [roll], 'the Game Master sees it')
  gm.say({ t: 'chat.clear' })
  assert.equal(ofType(ada.inbox, 'chat.cleared').length, 1, 'a Game Master clears the log for everyone')
  ada.say({ t: 'chat.clear' })
  assert.equal(ofType(ada.inbox, 'chat.cleared').length, 1, 'a player clears nothing')
  assert.deepEqual(world.keep().log, [])
})

test('/p speaks to the party wherever its members play, in or out of character, and nobody else; a solo player is told why not; a clear keeps it', () => {
  const crypt = testMap({ id: 'crypt', world: 'elsewhere', legend: { '.': 'floor', '#': 'wall' }, rows: ['#####', '#...#', '#####'] })
  const { join, world } = makeWorld(contentOf(ROOM, crypt))
  const delvers = { id: 'delvers', name: 'The Delvers', role: 'player' as const }
  const ada = join('ada', { party: delvers })
  const bo = join('bo', { party: delvers, world: 'elsewhere', scene: 'crypt' })
  const cy = join('cy')
  const gm = join('gm', GM)
  ada.say({ t: 'chat', text: '/p meet at the crypt', rollMode: 'publicroll' })
  const said = (view?: ChatView) => [view?.party, view?.style, view?.name, view?.text]
  assert.deepEqual(said(last(ada.inbox)), ['The Delvers', 'ic', 'ada\'s character', 'meet at the crypt'], 'in character, as words in the world')
  assert.deepEqual(said(last(bo.inbox)), said(last(ada.inbox)), 'a member in another world hears it')
  assert.equal(ofType(ada.inbox, 'said').length, 0, 'it is not said aloud on the map')
  bo.say({ t: 'chat', text: '/p /ooc brb, dinner', rollMode: 'publicroll' })
  assert.deepEqual(said(last(ada.inbox)), ['The Delvers', 'ooc', 'bo\'s character', 'brb, dinner'], 'by the member\'s name, the test\'s none')
  bo.say({ t: 'chat', text: '/party /em nods.', rollMode: 'publicroll' })
  assert.deepEqual(said(last(ada.inbox)), ['The Delvers', 'emote', 'bo\'s character', 'bo\'s character nods.'])
  bo.say({ t: 'chat', text: '/p /r 1d20', rollMode: 'publicroll' })
  assert.match(ofType(bo.inbox, 'notice').at(-1)?.text ?? '', /\/ic, \/ooc or \/em/)
  assert.equal(chats(cy.inbox).length + chats(gm.inbox).length, 0, 'nobody outside the party does, a Game Master of the world included')
  cy.say({ t: 'chat', text: '/party anyone?', rollMode: 'publicroll' })
  assert.match(ofType(cy.inbox, 'notice').at(-1)?.text ?? '', /no party/)
  gm.say({ t: 'chat.clear' })
  const dee = join('dee', { party: delvers, world: 'elsewhere', scene: 'crypt' })
  world.chatLog.sendHistory(world.seats.player(dee.id)!)
  const kept = ofType(dee.inbox, 'history').at(-1)?.lines.map(line => line.t === 'chat' && line.message.text)
  assert.deepEqual(kept, ['meet at the crypt', 'brb, dinner', 'bo\'s character nods.'], 'a clear keeps it')
})
