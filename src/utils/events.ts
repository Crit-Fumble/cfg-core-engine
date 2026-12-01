/** The shape of events (models/events.ts), as plain functions. */
import type { EventCommand, GameEvent } from '../models/events.ts'

/** The commands that hold lists under them, as branches do. */
export const BRANCHING: readonly EventCommand['do'][] = ['if', 'check', 'save', 'ask-gm']

/** The lists a command holds under it: a branch's two, and asking the Game Master's choices and what it does alone; none for any other. */
export function branchesOf(command: EventCommand): EventCommand[][] {
  if (command.do === 'if') return [command.then, command.else]
  if (command.do === 'check' || command.do === 'save') return [command.success, command.failure]
  if (command.do === 'ask-gm') return [...command.choices.map(choice => choice.then), ...(command.alone ? [command.alone] : [])]
  return []
}

/** Every command of some events, at any depth, each page's and each branch's. */
export function commandsOf(events: readonly GameEvent[]): EventCommand[] {
  const all: EventCommand[] = []
  const walk = (list: readonly EventCommand[]): void => {
    for (const command of list) {
      all.push(command)
      for (const branch of branchesOf(command)) walk(branch)
    }
  }
  for (const event of events) for (const page of event.pages) walk(page.commands)
  return all
}
