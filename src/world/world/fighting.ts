/**
 * Fighting, made for the world (world.ts) from its wiring (wiring.ts): verbs, encounters, turns and reactions, a fight
 * begun by hand, what one who directs the scene changes by hand, the items on the map, and the choices a verb asks for.
 */
import { SETTING } from '../../config/settings.ts'
import type { EventTrigger } from '../../types/events.ts'
import { thingHolderId } from '../areas.ts'
import { ByHand } from '../by-hand.ts'
import { urgedBy } from '../events/events.ts'
import { Fights } from '../fights/fights.ts'
import { Loot } from '../loot.ts'
import { Muster } from '../muster.ts'
import { Prompts } from '../prompts.ts'
import { templatePoint } from '../templates.ts'
import type { Wiring } from './wiring.ts'

export function fightsFor(wiring: Wiring): Fights {
  const { world, system, rng, now, send, players, player, sendPace, log } = wiring
  const forGm = (id: string, text: string): void => {
    const asking = world.seats.player(id)
    if (asking) world.improvised.ask(asking, text)
  }
  return new Fights({
    system, rng, now, send, players, player, log, sendPace, forGm, rested: each => world.mounts.rested(each),
    creatures: world.creatures,
    tellPlace: (place, message) => world.messages.tellPlace(place, message),
    shift: (place, id, to) => world.mounts.shoved(id, () => world.steps.shift(place, id, to, true, true)),
    riders: () => world.mounts.settle(),
    setting: (place, key) => world.scenes.settingsOn(place)[key] ?? '',
    settings: place => world.scenes.settingsOn(place),
    sees: (place, viewer, target) => world.vision.seesFrom(place, viewer, target),
    refreshSight: each => world.vision.refresh(each),
    used: (place, thing, interaction, by) => {
      const holder = world.areas.holder(thingHolderId(place.map, thing))
      const named = (trigger: EventTrigger): boolean => trigger.on === 'used' && (trigger.interaction ?? interaction) === interaction
      return holder !== null && world.events.fire(holder, 'used', world.seats.player(by.id) ?? null, named) > 0
    },
    locked: (place, thing) => world.events.flags.selfFlag(thingHolderId(place.map, thing), 'locked'),
    playedBy: each => world.away.playedBy(each),
    turnStarted: fighter => {
      world.areas.turnStarts(fighter.id)
      world.creatures.turnStarts(fighter.id)
    },
    time: worldId => world.clocks.time(worldId),
    resolve: (fighter, run, done) => world.prompts.resolve(fighter, run, done),
    asking: fighter => world.prompts.waiting(fighter),
    templatePoint: (playerId, place) => templatePoint(world.templates.newestOf(playerId, place)),
    influenced: (fighter, urged) => {
      // Its events decide what comes of an urging (owner, 2026-11-27); with none, a success waits for a Game Master to say.
      const holder = world.creatures.holder(urged.id)
      if (holder && world.events.fire(holder, 'influenced', world.seats.player(fighter.id) ?? null, trigger => urgedBy(trigger, urged))) return
      const how = urged.way.toLowerCase()
      if (urged.success) forGm(fighter.id, `${urged.name} is urged with ${how} (${urged.total}) and does as urged: what it does is yours to say.`)
    },
  })
}

export function musterFor(wiring: Wiring): Muster {
  const { world, send, players, paceOf } = wiring
  return new Muster({ fights: () => world.fights, players, send, paceOf })
}

export function byHandFor(wiring: Wiring): ByHand {
  const { world, system, send, player, paceOf } = wiring
  return new ByHand({ system, fights: () => world.fights, player, send, paceOf })
}

export function lootFor(wiring: Wiring): Loot {
  const { world, system, send } = wiring
  return new Loot({
    system, things: world.fights.things, present: place => world.fights.present(place), send,
    carry: (fighter, item, count, said) => world.byHand.carry(fighter, item, count, said),
    log: (fighter, line) => world.fights.log(fighter, line),
    offer: place => world.fights.present(place).forEach(each => world.fights.verbs.send(each.fighter)),
  })
}

export function promptsFor(wiring: Wiring): Prompts {
  const { world, system, rng, now, send } = wiring
  return new Prompts({
    system, rng, now, send,
    fighters: () => wiring.presence().fighters(),
    askerOf: fighter => {
      const each = world.seats.player(fighter.id)
      return each && !each.away ? each.id : null
    },
    modeOf: (fighter, choice) => world.seats.player(fighter.id)?.choices[choice] ?? null,
    isCharacter: fighter => world.seats.player(fighter.id) !== undefined,
    placeOf: fighter => (world.seats.player(fighter.id) ?? world.creatures.fighting(fighter.id))?.place ?? null,
    timeOf: place => Number(world.scenes.settingsOn(place)[SETTING.reactionTime] ?? 0) * 1000,
    nameOf: fighter => world.seats.player(fighter.id)?.character?.name ?? world.creatures.fighting(fighter.id)?.name ?? 'someone',
  })
}
