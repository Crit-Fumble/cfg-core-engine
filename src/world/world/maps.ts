/**
 * The maps, made for the world (world.ts) from its wiring (wiring.ts): every level of every scene as a place, a scene set
 * back as it began, the templates drawn on one, what a character sees there, and the zone a player is sent of it.
 */
import { Resets } from '../resets.ts'
import { Scenes } from '../scenes.ts'
import { Templates } from '../templates.ts'
import { Vision } from '../vision.ts'
import { Zones } from '../zones.ts'
import type { Wiring } from './wiring.ts'

export function zonesFor(wiring: Wiring): Zones {
  const { world, placesOf, sendPace } = wiring
  return new Zones({
    seats: () => world.seats, creatures: () => world.creatures, fights: () => world.fights, scenes: () => world.scenes, vision: () => world.vision,
    away: () => world.away, muster: () => world.muster, events: () => world.events, areas: () => world.areas, improvised: () => world.improvised,
    templates: () => world.templates, groups: () => world.groups, riding: () => world.riding, placesOf, sendPace,
    shown: each => wiring.zoneShown(each),
  })
}

export function scenesFor(wiring: Wiring): Scenes {
  const { world, options, kept, system, players, others, placesOf, sendZone } = wiring
  return new Scenes({
    content: options.content, system, players, others, placesOf, sendZone,
    settings: worldId => options.settings?.(worldId) ?? {},
    creatures: () => world.creatures, fights: () => world.fights, heights: () => world.heights,
    letGo: each => world.away.letGo(each),
  }, kept.things)
}

export function resetsFor(wiring: Wiring): Resets {
  const { world, system, players, sendZone } = wiring
  return new Resets({
    grid: system.grid, scenes: () => world.scenes, creatures: () => world.creatures, fights: () => world.fights, events: () => world.events,
    players, sendZone,
  })
}

export function templatesFor(wiring: Wiring): Templates {
  const { world, kept } = wiring
  return new Templates({
    tellLevel: (place, message) => world.messages.tellPlace(place, message),
    tell: (each, message) => world.away.deliver(each.id, message),
    onScene: (worldId, scene) => [...world.seats.players()].filter(each => each.place.map.world === worldId && each.place.map.id === scene),
  }, kept.templates)
}

export function visionFor(wiring: Wiring): Vision {
  const { world, kept, system, players, player } = wiring
  return new Vision({
    system, players, player,
    onLevel: place => wiring.presence().onLevel(place),
    followers: each => world.creatures.followers.followersOf(each).map(follower => follower.id),
    deliver: (playerId, message) => world.away.deliver(playerId, message),
    hiddenFrom: (each, id) => world.fights.hiddenFrom(each, id),
    shown: each => world.fights.show(each),
  }, kept.explored)
}
