/**
 * What happens on a world's maps with no player doing it, made for the world (world.ts) from its wiring (wiring.ts): its
 * creatures, its regions and scenes, what events do, and game time passing.
 */
import { covers } from '../../utils/footprint.ts'
import { directs } from '../../utils/roles.ts'
import { Areas } from '../areas.ts'
import { Clocks } from '../clocks.ts'
import { Creatures } from '../creatures/creatures.ts'
import { Events } from '../events/events.ts'
import { shownMove } from '../journeys.ts'
import type { Wiring } from './wiring.ts'

export function creaturesFor(wiring: Wiring): Creatures {
  const { world, kept, system, rng, now, send, players, player, others, placesOf, placeAt } = wiring
  return new Creatures({
    system, rng, now, send, players, player, placeAt,
    settings: place => world.scenes.settingsOn(place),
    tellPlace: (place, message, except) => {
      world.messages.tellPlace(place, shownMove(place.map, message), except)
      // Whoever rides a creature goes where it goes (mounts.ts).
      world.mounts.carried(message, except)
    },
    occupants: others,
    places: placesOf,
    stepped: (id, place, from) => world.fights.stepped(id, place, from),
    onTurns: fighter => world.fights.combat.turns.holds(fighter),
    spoke: fighter => world.fights.spoke(fighter),
    turnStep: (fighter, way, to, onTheSpot) => world.fights.combat.turnStep(fighter, way, to, onTheSpot),
    events: () => world.events,
    leaps: () => world.leaps,
  }, kept.creatures)
}

export function areasFor(wiring: Wiring): Areas {
  const { world, kept, system, rng, players } = wiring
  return new Areas({
    players, scenes: () => world.scenes, events: () => world.events,
    bodies: () => wiring.presence().bodies(),
    onTurns: id => {
      const fighter = world.seats.player(id) ?? world.creatures.fighters().find(each => each.id === id)
      return fighter !== undefined && world.fights.combat.turns.holds(fighter)
    },
    hazard: (id, hazard, at) => {
      const fighter = world.seats.player(id) ?? world.creatures.fighters().find(each => each.id === id)
      if (fighter) wiring.befall(fighter, system.environment.hazard(fighter.state, hazard, at, rng))
    },
  }, kept.exposed)
}

export function eventsFor(wiring: Wiring): Events {
  const { world, kept, system, rng, player, log } = wiring
  return new Events({
    system, rng, player, log,
    holder: id => world.creatures.holder(id) ?? world.areas.holder(id),
    deed: (holder, deed, by) => {
      // A region or a scene tells what it says or does, as a narrator; it does nothing else.
      if (!world.creatures.holder(holder.id)) {
        if (deed.do !== 'say' && deed.do !== 'emote') return
        const text = deed.do === 'say' ? `"${deed.text}"` : deed.text
        return world.messages.tellPlace(holder.place, { t: 'log', id: holder.id, name: `${holder.name ?? 'Someone'}:`, text })
      }
      if (deed.do !== 'fight') return world.creatures.deed(holder, deed, by)
      // Starting a fight, it turns hostile, as a creature that attacks the party does.
      if (!by?.body || by.place !== holder.place) return
      world.creatures.turn(holder.id, 'hostile')
      const started = world.fights.encounters.fight(holder.place, [holder.id, by.id])
      if (started) world.fights.combat.turns.begin(started)
    },
    fighting: place => world.fights.encounters.on(place) !== null,
    flagsChanged: () => {
      wiring.zones().eventsChanged = true
      for (const each of wiring.zones().directors()) wiring.zones().sendFlags(each)
    },
    directing: worldId => wiring.zones().directors().some(each => directs(each.reach.get(worldId) ?? 'player')),
    changed: () => (wiring.zones().eventsChanged = true),
    told: (holder, text) => world.messages.tellPlace(holder.place, { t: 'log', id: holder.id, name: 'Game Master:', text }),
    save: (each, ability, dc) => {
      const saved = system.environment.save(each.state, ability, dc, rng)
      wiring.befall(world.fights.fighterOf(each), [{ text: `makes a ${ability} save${saved.success ? '' : ', and fails'}.`, rolls: saved.rolls }])
      return saved.success
    },
    harm: (each, formula, type) => wiring.befall(world.fights.fighterOf(each), [system.environment.harm(each.state, formula, type, rng)]),
    condition: (each, status, on) => wiring.befall(world.fights.fighterOf(each), system.actions.setStatus(each.state, status, on)),
    effect: (place, effect, at) => world.messages.tellPlace(place, { t: 'effect', effect, ...at }),
    sound: (place, sound, at) => world.messages.tellPlace(place, { t: 'sound', sound, ...at }),
    become: (holder, tile) => {
      const { place } = holder
      const { things } = world.fights
      const id = holder.id.slice(holder.id.lastIndexOf('/') + 1)
      const filled = tile === null ? null : things.filling(place, id, tile)
      if (filled && world.fights.present(place).some(each => covers(each, filled))) {
        return world.messages.tellPlace(place, { t: 'log', id: holder.id, name: `${holder.name}:`, text: 'Something is in the way.' })
      }
      things.change(place, id, tile)
      for (const each of world.fights.present(place)) world.fights.verbs.send(each.fighter)
    },
  }, kept.events)
}

export function clocksFor(wiring: Wiring): Clocks {
  const { world, options, kept, system, rng, players } = wiring
  return new Clocks({
    system, rng, players,
    fightersIn: worldId => wiring.presence().fighters().filter(each => wiring.presence().placeOf(each)?.map.world === worldId),
    befall: (fighter, lines) => wiring.befall(fighter, lines),
    rested: each => world.mounts.rested(each),
    hazards: (worldId, rounds) => world.areas.passTime(rounds, worldId),
    settle: () => world.fights.settle(),
    roadLeft: each => (wiring.journeys().journeyMs(each) === null ? null : Math.max(0, (each.step.endsAt - options.now()) / 1000) || null),
    hasten: (worldId, seconds) => {
      for (const each of world.seats.players()) if (each.place.map.world === worldId) each.step = { ...each.step, endsAt: each.step.endsAt - seconds * 1000 }
    },
  }, kept.times)
}
