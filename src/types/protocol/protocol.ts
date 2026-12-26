/**
 * Every message between the browser and the server on the one WebSocket, as JSON with a `t`
 * field naming the message. The server checks what arrives against its socket route's schemas.
 */
import type { RollMode } from '../chat.ts'
import type { DrawMode } from '../cards.ts'
import type { TemplatePlaced } from '../templates.ts'
import type { CallAnswer, EventControl } from '../events.ts'
import type { ChosenAction, MovementAction } from '../movement.ts'
import type { Verb } from '../actions.ts'
import type { Facing, Vec } from '../grid.ts'
import type { HeldItem } from '../map/map.ts'
import type { Mode } from '../mode.ts'
import type { Role } from '../role.ts'

/**
 * How a member comes into the game: as a Game Master on a scene of a world they direct, at a table of it
 * (PlayTable's shared/models/tables.ts; with none, the world's solo table), or as a Player as one of their
 * characters, with the party of the table it is at, where play left it or on its Starting Scene. A
 * Player's world and scene say where they were last, for the address to keep.
 */
export type Entry = { mode: Mode; world: string; scene: string; character?: string; table?: string }

/** Where an Item is dropped: on a token, by its actor's id; in a thing, by its id; or on the ground, on a square. */
export type ItemDropTarget = { token: string } | { thing: string } | { at: Vec }

export type ClientMessage =
  /** The first message on a socket: the protocol, who the player is, and how they come in. */
  | { t: 'hello'; v: number; token: string; enter: Entry }
  /**
   * One step to a cell beside the one the player's character stands in, and the way it faces
   * afterward. Naming the cell it already stands in turns it on the spot. With `elevation`, a step
   * up or down too, a square's side at most (feet above the floor; none keeps the height it has).
   */
  | { t: 'move'; x: number; y: number; facing: Facing; elevation?: number }
  /**
   * The way the player's character, or the creature they drive, prefers to move, where it works
   * (utils/height.ts), or with null none: each step takes the quickest way that works.
   */
  | { t: 'movement'; action: ChosenAction | null }
  /**
   * A leap (owner, 2026-11-30: Foundry's Jump action) by the player's character, or the creature they drive, in a straight line
   * to a square; to the square it stands on, straight up (5e: a Long Jump, or a High Jump).
   */
  | { t: 'jump'; to: Vec }
  /** The player's character mounts a creature beside it, or dismounts the one it rides (owner, 2026-11-30: SRD Mounted Combat). */
  | { t: 'mount'; id: string }
  | { t: 'dismount' }
  /** On its turn, a verb for the controlled mount the player's character rides, as the turn's `steed` offers it (TurnView). */
  | { t: 'steed'; verb: string }
  /**
   * Selects a verb the game system offers (types/actions.ts) for one of its costs, or with null
   * none. Out of a fight a verb that hurries the character changes the step being taken at once, and
   * every step after, and the selected verbs are taken at each round's end; on its turn in an
   * encounter the verb is taken at once.
   */
  | { t: 'select'; cost: string; verb: string | null }
  /**
   * Makes a creature or a character on the player's map, by its id, their one target, or with null leaves them none; with `add`,
   * as Foundry's Shift-click, adds it to their targets, or takes it away if it is one.
   */
  | { t: 'target'; id: string | null; add?: boolean }
  /**
   * Puts something the player's character, or a creature they may drive, carries in a place its game
   * system names (a hand, worn), or stows it with null (types/gear.ts); for something it is busy
   * putting on or taking off, stops.
   */
  | { t: 'equip'; id: string; item: string; place: string | null }
  /** One who directs the scene ends the encounter on their map. */
  | { t: 'encounter.end' }
  /** One who directs the scene goes on with the held encounter on their map, not waiting for everyone in it to come back. */
  | { t: 'encounter.resume' }
  /**
   * One who directs the scene puts a character or a creature on their map in combat, by its id, or takes it out, as Foundry's
   * Toggle Combat State: before a fight, it is mustered for Begin; in one, it joins as the next round begins, or leaves the order.
   */
  | { t: 'combat'; id: string; on: boolean }
  /** One who directs the scene hides a creature on their map, or shows it, by its id, as Foundry's Toggle Visibility State. */
  | { t: 'hidden'; id: string; hidden: boolean }
  /**
   * One who directs a world puts what play made of it back as built (owner, 2026-11-29): a creature, by its id; a thing on
   * their level, by its id; a scene, or a copy of an instanced one, by its id; or the world they are in.
   */
  | { t: 'reset'; what: 'creature' | 'thing' | 'scene' | 'world'; id?: string }
  /** One who directs the scene marks one put in combat as surprised, or not, before the fight begins. */
  | { t: 'combat.surprised'; id: string; on: boolean }
  /** One who directs the scene begins the fight on their map with those put in combat: they roll Initiative, and the first takes its turn. */
  | { t: 'encounter.begin' }
  /** One who directs the scene calls for a check on an improvised action, by a name the game system gives (5e: an ability or a skill), against a DC. */
  | { t: 'improvised.check'; id: string; check: string; dc: number }
  /** The roll mode the rules' rolls for what the player drives are made in, as their browser keeps it; sent as they come in and as it changes. */
  | { t: 'rollMode'; mode: RollMode }
  /** One who directs the scene clears the table's chat and game log, as Foundry's Clear Chat Log. */
  | { t: 'chat.clear' }
  /** Draws from a rollable table of the world, as its sheet's Roll does (PlayTable's services/world/roll-tables.ts). */
  | { t: 'table.draw'; id: string }
  /**
   * One who directs a scene shows a journal entry to the players on it, or those named by id, as Foundry's Show Players;
   * `grant` lets those who may not view it see it (PlayTable's services/world/shown.ts).
   */
  | { t: 'journal.show'; id: string; to: string[] | null; grant: boolean }
  /**
   * Plays or stops a playlist of the world on the player's scene, or one sound of it; skips to its next sound; or says a sound
   * heard has ended, by when it began (PlayTable's services/world/playlists.ts).
   */
  | { t: 'playlist.play'; id: string; sound: string | null }
  | { t: 'playlist.stop'; id: string; sound: string | null }
  | { t: 'playlist.skip'; id: string }
  /**
   * Card stacks played, as Foundry's Cards (PlayTable's services/world/card-stacks.ts): a deck deals to stacks, a hand draws, cards
   * pass from a hand or a pile to another stack, a deck or a pile shuffles, a stack resets, and a card flips.
   */
  | { t: 'cards.deal'; deck: string; to: string[]; count: number; how: DrawMode }
  | { t: 'cards.draw'; hand: string; deck: string; count: number; how: DrawMode }
  | { t: 'cards.pass'; from: string; to: string; cards: string[] }
  | { t: 'cards.shuffle'; id: string }
  | { t: 'cards.reset'; id: string }
  | { t: 'cards.flip'; id: string; card: string }
  | { t: 'playlist.ended'; id: string; sound: string; at: number }
  /**
   * A chat message's menu, as Foundry's: its author or one who directs deletes it; a roll made other than publicly is revealed
   * to everyone, and a public one made private to those who direct, by one who directs or its author (who reveals a blind one never).
   */
  | { t: 'chat.delete'; id: string }
  | { t: 'chat.reveal'; id: string }
  | { t: 'chat.private'; id: string }
  /** A Game Master forgets what everyone has explored of the scene they are on, as Foundry's Reset Fog of War. */
  | { t: 'fog.reset' }
  /** Measurement Controls, as Foundry's: a template placed, one taken away by its author or one who directs, the scene's cleared by a Game Master. */
  | { t: 'template.place'; template: TemplatePlaced }
  | { t: 'template.remove'; id: string }
  | { t: 'template.clear' }
  /** One who directs the scene sets a flag of the table's on or off, or with null forgets it, in Flags & Variables. */
  | { t: 'flag'; name: string; on: boolean | null }
  /** One who directs the scene sets a variable of the table's, or with null forgets it. */
  | { t: 'variable'; name: string; value: number | null }
  /** One who directs the scene answers an event's call: a choice, go on, or stop; what they write of what happens is told first. */
  | { t: 'call.answer'; id: string; answer: CallAnswer; text?: string }
  /** One who directs the scene runs a holder's event now, holds it or lets it go on, by their ids, or resets the holder's events. */
  | { t: 'event.control'; holder: string; event?: string; do: EventControl }
  /** One who directs the scene asks for the sheet of a character on their map, by its actor id. */
  | { t: 'sheet'; id: string }
  /** One who directs the scene sets a pool a token shows, by its bar's short name (the system's settable ones), as a Foundry GM edits an actor. */
  | { t: 'bar'; id: string; bar: string; value: number }
  /** One who directs the scene gives a character or a creature something to carry, by its name, or takes some away with a count below 0. */
  | { t: 'give'; id: string; item: string; count: number }
  /**
   * An Item dropped on the map (owner, 2026-11-29): on a character's or a creature's token, given to it; on a thing that holds
   * Items, put in it; on the ground, put down there. `from` is who carried it, a player's own beside where it goes, or null
   * for one of the world's Items, which one who directs the scene drops anywhere.
   */
  | { t: 'item.drop'; item: HeldItem; to: ItemDropTarget; from: string | null }
  /** One who directs the scene brings a character down or dead back, by its id, as a Foundry GM edits its Hit Points. */
  | { t: 'revive'; id: string }
  /** Ends the turn of the one the player drives, or as one who directs the scene the turn of whoever's it is on their map. */
  | { t: 'turn.end' }
  /** One who directs the scene orders those in the encounter on their map, by their actor ids: those named first, in that order, to break a tie. */
  | { t: 'encounter.order'; ids: string[] }
  /** Whether to take a reaction the player was asked about. */
  | { t: 'reaction.answer'; id: string; take: boolean }
  /** How the player's character takes its reactions: asking each time, or by itself. */
  | { t: 'reactions'; mode: 'ask' | 'auto' }
  /** On a map travelers cross, the player's character steps off its group's token, or splits off with a group of its own (world/riding.ts). */
  | { t: 'group.leave' }
  | { t: 'group.split' }
  /**
   * Encounters on the way (world/roads.ts): the player's character goes back on the road from one, to the hex it left; one who
   * directs the scene starts one for the token a character rides or walks, by its id.
   */
  | { t: 'road.back' }
  | { t: 'road.encounter'; id: string }
  /** How the player's character makes one of its choices (world/prompts.ts): asking each time, or every time. */
  | { t: 'choice.mode'; choice: string; mode: 'ask' | 'always' }
  /** One who directs the scene grants a player's character a rest, of a kind the game system names (5e: short or long). */
  | { t: 'rest'; id: string; kind: string }
  /** One who directs the scene sets or clears a condition on a character or a creature, by its id, as Foundry's token status effects. */
  | { t: 'status'; id: string; status: string; on: boolean }
  /** Something said aloud to everyone on the map the player's character stands on. */
  | { t: 'say'; text: string }
  /**
   * A line typed in chat, as Foundry's chat reads it (utils/chat-commands.ts): a command and what follows, or words said in
   * character; and the roll mode `/r` rolls in, the member's own, which they choose beside the line.
   */
  | { t: 'chat'; text: string; rollMode: RollMode }
  /**
   * An improvised action: something the player's character tries that the game has no rule for, in
   * the player's words. A Game Master or an Assistant GM says how it turns out.
   */
  | { t: 'act'; text: string }
  /** One who directs the scene says how an improvised action turns out. */
  | { t: 'resolve'; id: string; text: string }
  /** Gives someone connected a role, by Foundry's rules for who may give which. */
  | { t: 'role.give'; id: string; role: Role }
  /** Takes a Game Master to another scene of any world, to look on or to build: to a level of it, or the level its spawn is on. */
  | { t: 'go'; world: string; scene: string; level?: number }
  /**
   * Uses a door, a teleporter or an elevator the player's character stands on or beside, by the
   * way's id; with an elevator, to go to `level`. Stairs and edges are walked onto instead.
   */
  | { t: 'use'; way: string; level?: number }
  /**
   * One who directs the scene takes over a creature on their map, or with null lets it go. While
   * they have it, their steps and what they say are the creature's, and its behavior waits.
   */
  | { t: 'control'; id: string | null }
  /**
   * One who directs the scene puts a character or a creature on their map on an open square of it,
   * at once and through walls. Everyone there sees it stand there; one put nowhere stays where it was.
   */
  | { t: 'place'; id: string; x: number; y: number }
  /** One who directs the scene sends a creature on their map that nobody plays walking to a square, by the way it walks. */
  | { t: 'go.to'; id: string; x: number; y: number }
  /**
   * Makes a creature on the player's map follow a player's character, by the player's id, or with
   * null lets it go. One who directs the scene gives a follower to anyone, or lets one go; a player
   * hires a hireable creature beside their character, and lets their own followers go.
   */
  | { t: 'follow'; id: string; leader: string | null }
  /**
   * One who directs the scene takes command of a creature on their map, or gives it up: its rules
   * keep running, the steps that ask are sent to them as cues, and their intents steer it. A bot
   * persona plays creatures this way, headless.
   */
  | { t: 'command'; id: string; on: boolean }
  /** What a commanded creature does next: walks up to or keeps away from a player's character, goes home, stays, says or does something, or takes a verb. */
  | { t: 'intent'; actor: string; intent: Intent }

/**
 * A fighter's turn in an encounter, as its driver is told it: whose turn it is, by actor id, and for
 * each way it can move the movement it has left and what a square costs, in its game system's measure,
 * which `unit` names (5e: "ft"). A rider's is its controlled mount's (world/mounts.ts), with the `steed`'s verbs its rider may
 * take for it (5e: Dash, Disengage, Dodge) and those it took this turn, by cost.
 */
export type TurnView = {
  actor: string; ways: Partial<Record<MovementAction, { left: number; square: number }>>; unit: string
  steed?: { id: string; verbs: Verb[]; selected: Record<string, string> }
}

/**
 * An intent for a creature, chosen by whoever commands it: the same deeds its rules can do, or a verb it is offered (`offers`), for one
 * of the game system's costs, with who it is taken on by their id, or null for one that needs no target (world/fights/plans.ts).
 */
export type Intent =
  | { do: 'approach' | 'flee'; target: string } | { do: 'go-home' | 'stay' } | { do: 'say' | 'emote'; text: string }
  | { do: 'take'; cost: string; verb: string; target: string | null }
