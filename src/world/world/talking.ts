/**
 * Talking, made for the world (world.ts) from its wiring (wiring.ts): what is typed in chat, and what is tried that waits
 * for a Game Master.
 */
import { Chat } from '../chat.ts'
import { ImprovisedActions } from '../improvised.ts'
import type { Wiring } from './wiring.ts'

export function chatFor(wiring: Wiring): Chat {
  const { world, system, rng, now, send, players, tellOthers } = wiring
  return new Chat({
    now, rng, send, tellOthers, players, creatures: world.creatures, chatLog: () => world.chatLog, spoke: each => world.fights.spoke(each),
    rollData: each => {
      const speaking = world.fights.fighterOf(each)
      return speaking ? system.actions.rollData(speaking.state) : {}
    },
    act: (each, text) => world.improvised.act(each, text),
  })
}

export function improvisedFor(wiring: Wiring): ImprovisedActions {
  const { world, system, rng, send, players } = wiring
  return new ImprovisedActions({
    send, players, mayTalk: each => world.chat.mayTalk(each),
    attempt: (id, check) => {
      const trying = world.seats.player(id)
      return trying?.body ? system.actions.attempt(trying.state, check, rng) : null
    },
  })
}
