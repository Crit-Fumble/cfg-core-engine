import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ofType, type Inbox } from '../testing/system.ts'
import { GM, GOBLIN, ROUND_MS, arena } from '../testing/world.ts'

/** Whom a player has been sent of a map, by id and where each was last said to stand: what a browser that hides nothing would show. */
function shown(inbox: Inbox): Map<string, string> {
  const stands = new Map<string, string>()
  for (const message of inbox) {
    if (message.t === 'zone') stands.clear()
    const actors = message.t === 'zone' ? message.actors : message.t === 'actor.add' ? [message.actor] : message.t === 'actor.move' ? [message] : []
    for (const { id, x, y } of actors) stands.set(id, `${x}, ${y}`)
    if (message.t === 'actor.remove') stands.delete(message.id)
  }
  return stands
}

/** The arena, its goblin hiding behind the wall, played by the Game Master; a player beyond it, and one looking on with no character, made a Player as they looked. */
function goblinHidden() {
  const table = arena()
  const gm = table.join('gm', GM)
  gm.say({ t: 'control', id: GOBLIN })
  gm.say({ t: 'place', id: GOBLIN, x: 8, y: 4 })
  const ada = table.join('ada')
  gm.say({ t: 'place', id: ada.id, x: 3, y: 4 })
  const onlooker = table.join('eve', { ...GM, admin: false, reach: { test: 'gamemaster' } })
  gm.say({ t: 'role.give', id: onlooker.id, role: 'player' })
  assert.equal(table.world.seats.roleOf(onlooker.id), 'player')
  assert.equal(shown(onlooker.inbox).get(GOBLIN), '8, 4', 'before it hides, one looking on sees it')
  gm.say({ t: 'select', cost: 'go', verb: 'hide' })
  table.run(ROUND_MS / 1000)
  return { ...table, gm, ada, onlooker }
}

test('a foe that hides is told to no player, in plain sight or wherever it goes, until it is found; one who directs sees it faint', () => {
  const { run, gm, ada, onlooker, join } = goblinHidden()
  gm.say({ t: 'place', id: GOBLIN, x: 5, y: 2 })
  run(1)
  gm.say({ t: 'place', id: GOBLIN, x: 6, y: 2 })
  run(1)
  assert.equal(shown(gm.inbox).get(GOBLIN), '6, 2')
  assert.equal(ofType(gm.inbox, 'actor.hidden').at(-1)?.hidden, 'faint')
  const late = join('bo')
  for (const [who, { inbox }] of Object.entries({ ada, onlooker, late })) {
    assert.equal(shown(inbox).has(GOBLIN), false, `${who} is not shown it`)
    assert.equal(JSON.stringify(inbox).includes('"x":5,"y":2') || JSON.stringify(inbox).includes('"x":6,"y":2'), false, `nor told where it is: ${who}`)
  }
  assert.deepEqual(ofType(onlooker.inbox, 'actor.remove').map(each => each.id), [GOBLIN], 'gone as it hid')
  gm.say({ t: 'place', id: ada.id, x: 4, y: 2 })
  ada.say({ t: 'select', cost: 'go', verb: 'search' })
  run(ROUND_MS / 1000)
  for (const [who, { inbox }] of Object.entries({ ada, onlooker, late })) assert.equal(shown(inbox).get(GOBLIN), '6, 2', `found, ${who} is shown it where it stands`)
})

test('one in a player\'s sight as it hides is gone for them at once, and back as it speaks aloud, a creature as a character does', () => {
  const { gm, onlooker } = goblinHidden()
  assert.equal(shown(onlooker.inbox).has(GOBLIN), false)
  const before = onlooker.inbox.length
  gm.say({ t: 'say', text: 'Over here!' })
  assert.equal(shown(onlooker.inbox).get(GOBLIN), '8, 4', 'with no tick of the clock between')
  assert.equal(onlooker.inbox.slice(before).some(message => message.t === 'actor.hidden' && message.hidden !== null), false)
})
