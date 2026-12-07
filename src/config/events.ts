import type { EventCommand, EventTrigger, VisualEffect } from '../types/events.ts'
import type { EveryOf } from '../types/lists.ts'

/**
 * How much an event may hold: events on a holder, pages to an event, commands in a list, lists within lists, choices asking the
 * Game Master offers, the ways an urging trigger names, and the highest total it asks for.
 */
export const EVENT_LIMITS = { events: 12, pages: 8, commands: 20, depth: 3, choices: 4, ways: 12, total: 40 } as const

/** A flag's, a self flag's and a variable's name: lower case words and numbers joined by hyphens. */
export const FLAG_SHAPE = /^[a-z0-9][a-z0-9-]{0,39}$/

/** The most a Game Master sets a variable to by hand, either way. */
export const MOST_VARIABLE = 1_000_000

export const TRIGGER_LABEL: Readonly<Record<EventTrigger['on'], string>> = {
  round: 'Every round',
  enters: 'A player\'s character enters it',
  leaves: 'A player\'s character leaves it',
  near: 'A player comes within',
  hears: 'A player nearby says',
  autorun: 'This page comes into force',
  dies: 'It dies',
  used: 'A player\'s character uses it',
  influenced: 'A player\'s character urges it',
}

export const COMMAND_LABEL: Readonly<Record<EventCommand['do'], string>> = {
  say: 'Say',
  emote: 'Do (told in the log)',
  ask: 'Cue its commander (a bot or a person)',
  approach: 'Walk up to them',
  flee: 'Keep away from them',
  'go-home': 'Go back to where it started',
  face: 'Turn to face them',
  fight: 'Start a fight with them',
  end: 'End',
  disposition: 'Set disposition',
  'set-flag': 'Set a flag',
  'set-self': 'Set a self flag',
  'set-variable': 'Change a variable',
  wait: 'Wait',
  if: 'If',
  check: 'Have them make a check',
  'ask-gm': 'Ask the Game Master',
  save: 'Have them make a saving throw',
  damage: 'Deal them damage',
  condition: 'Give or end a condition',
  effect: 'Play an effect',
  sound: 'Play a sound',
  become: 'Become a tile',
  remove: 'Remove it',
}

/** Each visual effect as the Events editor names it. */
export const EFFECT_LABEL: Readonly<Record<VisualEffect, string>> = {
  sparks: 'sparks', flame: 'a burst of flame', smoke: 'a puff of smoke', frost: 'frost', flash: 'a flash of light', mist: 'mist',
}

const visualEffects = ['sparks', 'flame', 'smoke', 'frost', 'flash', 'mist'] as const
export const VISUAL_EFFECTS: EveryOf<VisualEffect, typeof visualEffects> = visualEffects
