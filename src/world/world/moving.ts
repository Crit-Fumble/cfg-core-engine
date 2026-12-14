/**
 * Moving, made for the world (world.ts) from its wiring (wiring.ts): journeys between scenes, riding and mounts, leaps,
 * heights, travel, each step, encounters on the way, and how each party and solo character travels.
 */
import { Groups } from '../groups.ts'
import { Heights } from '../heights.ts'
import { Journeys } from '../journeys.ts'
import { Leaps } from '../leaps.ts'
import { Mounts } from '../mounts.ts'
import { Riding } from '../riding.ts'
import { Roads } from '../roads.ts'
import { Steps } from '../steps.ts'
import { Travel } from '../travel.ts'
import type { Wiring } from './wiring.ts'

export function journeysFor(wiring: Wiring): Journeys {
  const { world, system, rng, players } = wiring
  return new Journeys({
    system, rng, players, groups: () => world.groups, creatures: () => world.creatures, heights: () => world.heights, fights: () => world.fights,
    mounts: () => world.mounts, befall: (fighter, lines) => wiring.befall(fighter, lines),
  })
}

export function mountsFor(wiring: Wiring): Mounts {
  const { world, system, rng, now, send, players, player, others, placesOf, sendPace, log, tellOthers } = wiring
  return new Mounts({
    system, rng, now, send, player, players, others, placesOf, tellOthers, log, sendPace,
    creatures: world.creatures, turns: world.fights.combat.turns,
    land: each => world.heights.land(each),
    selectedOf: each => world.fights.verbs.selectedOf(each),
    time: worldId => world.clocks.time(worldId),
    crossing: each => wiring.journeys().journeyMs(each) !== null,
    ridden: () => world.groups.refresh(),
  })
}

export function leapsFor(wiring: Wiring): Leaps {
  const { world, system, rng, now, send, others, placesOf } = wiring
  return new Leaps({
    system, rng, now, others, placesOf, send, turns: world.fights.combat.turns,
    settings: place => world.scenes.settingsOn(place),
    selectedOf: fighter => world.fights.verbs.selectedOf(fighter),
    log: (fighter, line) => world.fights.log(fighter, line),
    settle: () => world.fights.settle(),
    stepped: (id, place, from) => world.fights.stepped(id, place, from),
    moverOf: id => world.creatures.moverOf(id),
  })
}

export function heightsFor(wiring: Wiring): Heights {
  const { world, system, rng, send, placeAt, log, tellOthers } = wiring
  return new Heights({
    system, rng, log, send, tellOthers,
    settle: () => world.fights.settle(),
    levelBeside: (place, by) => placeAt(place.map.world, place.map.id, place.map.level + by),
    moveTo: (each, place, at, elevation) => world.travel.moveTo(each, place, at, elevation),
    selectedOf: each => world.fights.verbs.selectedOf(each),
    turnLeft: (each, way) => (world.fights.combat.turns.holds(each) ? world.fights.combat.turns.movement.left(each, way) ?? 0 : null),
    journey: each => wiring.journeys().journey(each),
    jumps: each => {
      const fighter = world.fights.fighterOf(each)
      return fighter && each.body ? world.leaps.reach(fighter, each.place) : null
    },
  })
}

export function travelFor(wiring: Wiring): Travel {
  const { world, options, system, send, others, placesOf, placeAt, sendZone, log, tellOthers } = wiring
  return new Travel({
    grid: system.grid, creatures: world.creatures, placeAt, others, placesOf, send, log, tellOthers, sendZone,
    placeFor: (each, worldId, scene, level) => world.scenes.placeFor(each, worldId, scene, level),
    scene: (worldId, scene) => world.scenes.scene(worldId, scene),
    land: each => world.heights.land(each),
    riders: each => (world.riding.refusal(each) === null ? world.riding.aboard(each) : []),
    carried: (each, worldId) => { if (each.character) options.carried?.(each.character.id, worldId) },
  })
}

export function ridingFor(wiring: Wiring): Riding {
  const { world, send, players, tellOthers } = wiring
  return new Riding({
    groups: () => world.groups, players, send, tellOthers, traveling: each => wiring.journeys().journeyMs(each) !== null,
    followed: each => world.mounts.follow(each), reshow: id => world.creatures.reshow(id),
  })
}

export function stepsFor(wiring: Wiring): Steps {
  const { world, system, now, send, player, others, placesOf, sendPace, tellOthers } = wiring
  return new Steps({
    system, now, send, player, others, placesOf, sendPace, tellOthers, journeyMs: (each, into) => wiring.journeys().journeyMs(each, into), riding: world.riding,
    journeyed: (each, ms) => wiring.journeys().journeyed(each, ms),
    onRoad: (each, ms) => world.roads.journeyed(each, ms),
    creatures: world.creatures, fights: world.fights, heights: world.heights, travel: world.travel, leaps: world.leaps, mounts: world.mounts,
  })
}

export function roadsFor(wiring: Wiring): Roads {
  const { world, now, send, players, player, log } = wiring
  return new Roads({
    now, send, players, player, log, scene: (worldId, scene) => world.scenes.scene(worldId, scene),
    traveling: each => wiring.journeys().journeyMs(each) !== null, aboard: each => world.riding.aboard(each),
    transfer: (each, landing) => world.travel.transfer(each, landing, null, false),
    fighting: each => world.fights.combat.inEncounter(each.place, each.id), show: each => world.groups.show(each),
    reset: (worldId, scene) => void world.resets.scene(worldId, scene),
  })
}

export function groupsFor(wiring: Wiring): Groups {
  const { world, options, system, players } = wiring
  return new Groups({
    system, players, documents: world.documents, worlds: () => options.content.worlds.keys(),
    deliver: (playerId, message) => world.away.deliver(playerId, message),
    rides: each => world.mounts.readiness(each),
    mountName: each => (each.mount ? world.creatures.get(each.mount)?.def.name ?? null : null),
  })
}
