/**
 * The engine's world settings (models/settings.ts): how a fight in turns runs where the rules say
 * nothing, who starts a rest, which those who direct a world decide for it, and who may change a
 * world's settings, as Foundry's Modify Configuration Settings permission, which only a Game Master
 * changes. A game system adds its own beside them.
 */
import type { SettingField } from '../models/settings.ts'

export const SETTING = {
  turnTimer: 'playtable.turnTimer',
  reactionTime: 'playtable.reactionTime',
  unanswered: 'playtable.unansweredReaction',
  creatureReactions: 'playtable.creatureReactions',
  followers: 'playtable.followersInFights',
  commanded: 'playtable.commandedInFights',
  noticeFeet: 'playtable.noticeFeet',
  rests: 'playtable.rests',
  settingsModify: 'core.permissions.SETTINGS_MODIFY',
} as const

const FIGHTS = 'Fights'
const CREATURES = 'Creatures in a fight'
const RESTING = 'Resting'
const PERMISSIONS = 'Permissions'

const seconds = (values: readonly number[]) => values.map(value => ({
  value: String(value), label: value < 120 ? `${value} seconds` : `${value / 60} minutes`,
}))

export const ENGINE_SETTINGS: readonly SettingField[] = [
  {
    key: SETTING.turnTimer, group: FIGHTS, label: 'Turn timer',
    hint: 'How long a turn may take before it passes on, the character taking the game system\'s action for doing nothing (5e: Dodge). The rules set no limit.',
    choices: [...seconds([30, 60, 90, 120, 300, 600]), { value: 'none', label: 'No timer: a turn waits for its player' }], default: '60',
  },
  {
    key: SETTING.reactionTime, group: FIGHTS, label: 'Time to answer a reaction',
    hint: 'How long a player is asked whether to take a reaction, such as an Opportunity Attack, while the one who set it off waits.',
    choices: seconds([3, 6, 10, 20, 30]), default: '6',
  },
  {
    key: SETTING.unanswered, group: FIGHTS, label: 'A reaction not answered in time',
    hint: 'What happens when the time to answer runs out.',
    choices: [{ value: 'pass', label: 'It passes' }, { value: 'take', label: 'It is taken' }], default: 'pass',
  },
  {
    key: SETTING.noticeFeet, group: FIGHTS, label: 'How far a fight is noticed',
    hint: 'How near a hostile creature must be to notice a character it can see and start a fight, and to join one, in feet. ' +
      'The rules leave noticing to the Game Master.',
    choices: [30, 60, 90, 120].map(feet => ({ value: String(feet), label: `${feet} feet` })), default: '60',
  },
  {
    key: SETTING.creatureReactions, group: CREATURES, label: 'Creatures\' reactions',
    hint: 'Who decides whether a creature nobody drives takes a reaction. A creature someone drives always asks them.',
    choices: [
      { value: 'self', label: 'They take every one by themselves' },
      { value: 'director', label: 'A Game Master directing the scene is asked; with none there, they take it' },
    ],
    default: 'self',
  },
  {
    key: SETTING.followers, group: CREATURES, label: 'Followers\' turns',
    hint: 'Who plays the turn of a follower nobody drives. The rules leave a follower\'s turn to the Game Master.',
    choices: [
      { value: 'leader', label: 'The player of the character it follows' },
      { value: 'director', label: 'A Game Master directing the scene; with none there, it fights by itself' },
      { value: 'self', label: 'It fights by itself' },
    ],
    default: 'leader',
  },
  {
    key: SETTING.commanded, group: CREATURES, label: 'Turns of creatures a bot commands',
    hint: 'Who plays the turn of a creature a Bot Persona commands.',
    choices: [{ value: 'self', label: 'It fights by itself' }, { value: 'commander', label: 'Its commander, who is told its turn has come' }],
    default: 'self',
  },
  {
    // Owner, 2026-11-27: players by default, so one exploring alone may rest.
    key: SETTING.rests, group: RESTING, label: 'Who starts a rest',
    hint: 'A player starts their character\'s rests themselves, out of a fight, as the SRD has characters take them; ' +
      'or only a Game Master directing the scene grants them. A Game Master may always grant one.',
    choices: [{ value: 'players', label: 'Players start their own' }, { value: 'gm', label: 'A Game Master grants them' }],
    default: 'players',
  },
  {
    // Owner, 2026-11-27: Foundry's permission, Assistant GM and up by default, which only a Game Master changes.
    key: SETTING.settingsModify, group: PERMISSIONS, label: 'Modify Configuration Settings',
    hint: 'The least role that may change this table\'s settings, as Foundry\'s permission of that name. Only a Game Master changes this one.',
    choices: [
      { value: 'player', label: 'Player' }, { value: 'trusted', label: 'Trusted Player' }, { value: 'assistant', label: 'Assistant GM' },
      { value: 'gamemaster', label: 'Game Master' },
    ],
    default: 'assistant',
  },
]
