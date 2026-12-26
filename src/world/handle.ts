/**
 * What a player at a table asks of its world once they are in: who may ask it, and which of the
 * world's services does it (world.ts). One who directs the scene and
 * plays a character for its away player moves it, selects for it and takes it through ways as that
 * character; whatever else they ask is their own. What only one who directs the scene may ask is
 * refused here, quietly, and the service refuses it again, so each layer checks its caller. What the
 * engine does not do, a game may (`more`), as PlayTable plays its rollable tables, playlists and cards.
 */
import type { ClientMessage } from '../types/protocol/protocol.ts'
import { directs } from '../utils/roles.ts'
import type { Player } from './places.ts'
import type { World } from './world/world.ts'

/**
 * What only one who directs the scene may ask: to put one in combat, begin a fight, end one or go on with a held one, bring a
 * character back, set a status, put one on a square or send a creature walking to one, hide a creature or show it, read a character's
 * sheet, change one by hand, call for a check, clear the chat, set the table's flags and variables, answer an event's call, or run,
 * hold or reset events, or start an encounter on the way.
 */
const DIRECTING: ReadonlySet<ClientMessage['t']> = new Set([
  'combat', 'combat.surprised', 'encounter.begin', 'encounter.end', 'encounter.resume', 'revive', 'status', 'place', 'sheet', 'bar', 'give',
  'improvised.check', 'chat.clear', 'flag', 'variable', 'call.answer', 'event.control', 'go.to', 'hidden', 'reset', 'road.encounter',
])

/** What a game does of what a player asks that the engine does not, for a player who is here. */
export type MoreHandled<W extends World> = (world: W, player: Player, message: ClientMessage) => void

/** Does what a player at a table asks, if they may, their choices as play goes made as each said, unasked outside a verb (prompts.ts). */
export function handle<W extends World>(world: W, playerId: string, message: ClientMessage, more?: MoreHandled<W>): void {
  world.decided(() => handleNow(world, playerId, message, more))
}

function handleNow<W extends World>(world: W, playerId: string, message: ClientMessage, more?: MoreHandled<W>): void {
  const player = world.seats.player(playerId)
  if (!player || player.away) return
  if (DIRECTING.has(message.t) && !directs(player.role)) return
  const { seats, scenes, away, steps, heights, travel, fights, muster, byHand, creatures, chat, chatLog, messages, improvised, events } = world
  // How one who directs the scene moves the character they play for its away player is that character's.
  const actor = away.playedBy(player) ?? player
  switch (message.t) {
    case 'move':
      steps.move(actor, { x: message.x, y: message.y }, message.facing, message.elevation)
      break
    case 'movement':
      if (!creatures.driving.preferAs(actor, message.action)) heights.prefer(actor, message.action)
      break
    case 'mount':
      world.mounts.mount(actor, message.id)
      break
    case 'dismount':
      world.mounts.dismount(actor)
      break
    case 'steed':
      world.mounts.steed(actor, message.verb)
      break
    case 'jump':
      if (!creatures.driving.leapAs(actor, message.to)) steps.leap(actor, message.to)
      break
    case 'select':
      steps.select(actor, message.cost, message.verb)
      break
    case 'use':
      travel.use(actor, message.way, message.level)
      break
    case 'target': {
      const fighter = fights.fighterOf(player)
      if (fighter) fights.verbs.aim(fighter, message.id, message.add === true)
      break
    }
    case 'equip':
      fights.equip(player, message.id, message.item, message.place)
      break
    case 'combat':
      muster.toggle(player, message.id, message.on)
      break
    case 'hidden':
      creatures.setHidden(player, message.id, message.hidden)
      break
    case 'combat.surprised':
      muster.surprise(player, message.id, message.on)
      break
    case 'encounter.begin':
      muster.begin(player)
      break
    case 'sheet':
      byHand.showSheet(player, message.id)
      break
    case 'bar':
      byHand.setBar(player, message.id, message.bar, message.value)
      break
    case 'give':
      byHand.give(player, message.id, message.item, message.count)
      break
    case 'item.drop':
      world.loot.drop(player, message.item, message.to, message.from)
      break
    case 'encounter.end':
      fights.endEncounter(player.place)
      break
    case 'encounter.resume':
      fights.combat.goOn(player)
      break
    case 'revive':
      byHand.revive(player, message.id)
      break
    case 'turn.end':
      fights.combat.endTurn(player)
      break
    case 'encounter.order':
      fights.combat.reorder(player, message.ids)
      break
    case 'reaction.answer':
      fights.combat.reactions.answer(player.id, message.id, message.take)
      world.prompts.answer(player.id, message.id, message.take)
      break
    case 'group.leave':
      world.riding.stepOff(player)
      break
    case 'group.split':
      world.riding.split(player)
      break
    case 'road.back':
      world.roads.back(player)
      break
    case 'road.encounter':
      world.roads.start(player, message.id)
      break
    case 'reactions':
      seats.takeReactions(player, message.mode)
      break
    case 'choice.mode':
      seats.makeChoice(player, message.choice, message.mode)
      break
    case 'rest':
      fights.rest(player, seats.player(message.id), message.kind)
      break
    case 'status':
      fights.setStatus(player, message.id, message.status, message.on)
      break
    case 'say':
      chat.say(player, message.text)
      break
    case 'chat':
      chat.command(player, message.text, message.rollMode)
      break
    case 'rollMode':
      seats.rollIn(player, message.mode)
      break
    case 'flag':
      events.flags.setFlag(player.place.map.world, message.name, message.on)
      break
    case 'variable':
      events.flags.setVariable(player.place.map.world, message.name, message.value)
      break
    case 'call.answer': {
      const refused = events.answer(player, message.id, message.answer, message.text)
      if (refused) away.deliver(player.id, { t: 'notice', text: refused })
      break
    }
    case 'event.control': {
      const holder = events.holderOf(message.holder)
      const refused = holder ? events.control(player, holder, message.event ?? null, message.do) : 'That is no longer here.'
      if (refused) away.deliver(player.id, { t: 'notice', text: refused })
      break
    }
    case 'template.place':
      world.templates.place(player, message.template)
      break
    case 'template.remove':
      world.templates.remove(player, message.id)
      break
    case 'template.clear':
      // A Game Master's alone, as Foundry's Clear Templates is.
      if (player.role === 'gamemaster') world.templates.clear(player)
      break
    case 'fog.reset':
      // A Game Master's alone, as Foundry's Lighting Controls are.
      if (player.role !== 'gamemaster') break
      world.vision.resetFog(player.place.map.world, player.place.map.id)
      away.deliver(player.id, { t: 'notice', text: `The fog of war on ${player.place.map.name} is reset.` })
      break
    case 'chat.clear':
      // The game log goes with the chat, as everything in Foundry's chat log is a chat message.
      messages.clear(player.place.map.world)
      chatLog.clear(player.place.map.world)
      break
    case 'chat.delete': case 'chat.reveal': case 'chat.private':
      chatLog.change(player, message.id, message.t === 'chat.delete' ? 'delete' : message.t === 'chat.reveal' ? 'reveal' : 'private')
      break
    case 'act':
      improvised.act(player, message.text)
      break
    case 'improvised.check':
      improvised.check(player, message.id, message.check, message.dc)
      break
    case 'resolve':
      improvised.resolve(player, message.id, message.text)
      break
    case 'role.give':
      seats.giveRole(player, message.id, message.role)
      break
    case 'go':
      // One who came in as a Game Master goes from scene to scene of the worlds they direct; a character goes by walking.
      if (player.mode === 'gm' && directs(player.reach.get(message.world) ?? 'player')) scenes.go(player, message.world, message.scene, message.level)
      break
    case 'place':
      steps.put(player, message.id, { x: message.x, y: message.y })
      break
    case 'control': {
      // A character's id is its away player's, to play for them; any other id is a creature's, or null lets go.
      const other = message.id === null ? undefined : seats.player(message.id)
      if (other) away.playFor(player, other)
      else {
        away.letGo(player)
        creatures.followers.control(player, message.id)
      }
      fights.show(player)
      break
    }
    case 'follow': {
      const leader = message.leader === null ? null : seats.player(message.leader)
      if (leader !== undefined) creatures.followers.follow(player, message.id, leader)
      break
    }
    case 'command':
      creatures.followers.command(player, message.id, message.on)
      fights.plans.offer(player, message.id)
      break
    case 'intent':
      fights.plans.intent(player, message.actor, message.intent)
      break
    case 'reset': {
      // Only in the world one directs: a creature's is the one its id names; anything else the world they are in.
      const id = message.id ?? ''
      const where = message.what === 'creature' ? id.split('/')[0]! : player.place.map.world
      if (!directs(player.reach.get(where) ?? 'player')) break
      const { resets } = world
      const done = message.what === 'creature' ? resets.creature(id)
        : message.what === 'thing' ? (resets.thing(player.place, id), true)
          : message.what === 'scene' ? resets.scene(where, id)
            : (resets.world(where), true)
      away.deliver(player.id, { t: 'notice', text: done ? 'Back as it was built.' : 'There is nothing in play to reset.' })
      break
    }
    case 'go.to':
      creatures.followers.goTo(player, message.id, { x: message.x, y: message.y })
      break
    default:
      more?.(world, player, message)
  }
}
