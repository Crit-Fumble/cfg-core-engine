/**
 * Every message between the browser and the server on the one WebSocket, as JSON with a `t`
 * field naming the message. The server checks what arrives against its socket route's schemas.
 */

import type { ChatView } from './chat.ts'
import type { Collection } from './documents.ts'
import type { DrawMode } from '../utils/cards.ts'
import type { RollMode } from '../constants/chat.ts'
import type { SoundId } from '../constants/sounds.ts'
import type { Disposition } from './disposition.ts'
import type { MeasuredTemplate, TemplatePlaced } from './templates.ts'
import type { CallAnswer, CallView, EventControl, HolderEvents, VisualEffect } from './events.ts'
import type { ChosenAction, JumpReach, MovementAction } from './movement.ts'
import type { TravelView } from './travel.ts'
import type { EffectView, FighterStatus, Verb } from './actions.ts'
import type { Look, SheetView, TokenBar } from './creation.ts'
import type { EncounterView, MusterView } from './encounter.ts'
import type { GearView } from './gear.ts'
import type { CreatureKind } from './creature.ts'
import type { Facing, Vec } from './grid.ts'
import type { HeldItem, Thing } from './map.ts'
import type { Mode } from './mode.ts'
import type { Role } from './role.ts'

/**
 * How a member comes into the game: as a Game Master on a scene of a world they direct, at a table of it
 * (shared/models/tables.ts; with none, the world's solo table), or as a Player as one of their
 * characters, with the party of the table it is at, where play left it or on its Starting Scene. A
 * Player's world and scene say where they were last, for the address to keep.
 */
export type Entry = { mode: Mode; world: string; scene: string; character?: string; table?: string }

/**
 * A line of the game log, for everyone on the map: something that happened, told of the character
 * or player `id` names in the third person, with every roll it took. The client puts the name in
 * front: a creature's comes with it, and so does anyone's in a line kept from before.
 */
/**
 * A line of the game log about a character or a creature, by its actor id, named in a line kept from before, with the rolls it
 * took. Rolls made in a roll mode other than public carry it, and whose roll mode it was (`by`, a member); for one who may
 * not see them, Foundry's way, the whole line is hidden, its text and rolls left out, saying only that a roll was made.
 */
export type LogMessage = { t: 'log'; id: string; name?: string; text: string; rolls?: RollView[]; mode?: RollMode; by?: string; hidden?: true }
/** Something a character on the player's map said aloud; named, in a line kept from before. */
export type SaidMessage = { t: 'said'; id: string; name?: string; text: string }
/** A chat message, as this player may see it (models/chat.ts). */
export type ChatMessage = { t: 'chat'; message: ChatView }

/**
 * A character standing on a map, as everyone on that map sees it: its cell and the way it faces.
 * A creature no player plays has its name and kind; a player's character has its look.
 */
export type ActorView = {
  id: string; x: number; y: number; facing: Facing; name?: string; kind?: CreatureKind; look?: Look
  /** Feet above its level's floor, and how it moves: none for one walking on the floor (models/movement.ts). */
  elevation?: number; action?: MovementAction
  /** A creature's: the player whose character it follows, whether a player may hire it, and whether a character may ride it. */
  leader?: string; hireable?: boolean; rideable?: boolean
  /** A character's: the creature it rides (owner, 2026-11-30), on whose back it is drawn. */
  mount?: string
  /** How it stands toward the players' characters (models/disposition.ts): a creature's always, and none for a character, which is friendly. */
  disposition?: Disposition
  /** Lying where it fell, down as its game system says (5e's 0 Hit Points); none for one standing. */
  down?: boolean
  /** Fallen: down or dead, not only lying down; none for one up. */
  fallen?: boolean
  /** How many of a square's places it takes while exploring, as the world's settings give its size; none for one. */
  places?: number
  /**
   * Hidden by a Game Master (owner, 2026-11-28), as a Foundry token's `hidden`: only those who direct the scene are told of
   * it, and see it faint.
   */
  hidden?: boolean
  /**
   * How many squares across its space is, its square the north-west one (owner, 2026-11-28: as Foundry's token width and the
   * SRD's Space); none for one square.
   */
  size?: number
  /**
   * How large it stands beside a Medium one, its token and its base with it, as its game system says (5e: Small 0.75, Tiny 0.5);
   * none for 1.
   */
  drawn?: number
  /** On a map travelers cross, the group's token it rides in, by its Group actor's id and name (world/riding.ts); none for one walking alone. */
  group?: { id: string; name: string }
}

/** Where an Item is dropped: on a token, by its actor's id; in a thing, by its id; or on the ground, on a square. */
export type ItemDropTarget = { token: string } | { thing: string } | { at: Vec }

/**
 * What has become of a thing in play, by its id: its tile now, or null for gone; and a thing play put down, where the map
 * had none (an Item dropped on the ground, world/loot.ts), whole.
 */
export type ThingChange = { id: string; tile: string | null; thing?: Thing }

/** A creature that follows a player's character, as its player's hand shows it. */
export type FollowerView = { id: string; name: string; kind: CreatureKind }

/**
 * A roll of the dice as the game log shows it: what it was for, the dice and what is added, each
 * face rolled, the total, and the number it had to reach and whether it did, where it had one.
 */
export type RollView = { label: string; formula: string; faces: number[]; total: number; dc?: number; success?: boolean }

/**
 * Someone at the table, as everyone sees them: their member id, which a document's ownership names them by, their role,
 * whether it comes from being a platform admin, the name of the character they play, if they play one, their own name as
 * the platform gives it (`member`), and whether they are away, their character left on its map.
 */
/**
 * A playlist's sound playing on a scene: its playlist's and its own id, its name, what it plays (a loop of the game's or a
 * member's file), how loud (0 to 1), whether it repeats, and when it began, by the server's clock in milliseconds.
 */
export type PlayingSound = { playlist: string; sound: string; name: string; path: string; volume: number; repeat: boolean; at: number }

export type PersonView = { id: string; userId: string; role: Role; admin: boolean; name?: string; member?: string; away?: true }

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
   * Selects a verb the game system offers (models/actions.ts) for one of its costs, or with null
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
   * system names (a hand, worn), or stows it with null (models/gear.ts); for something it is busy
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
  /** How the player's character makes one of its choices (world/prompts.ts): asking each time, or every time. */
  | { t: 'choice.mode'; choice: string; mode: 'ask' | 'always' }
  /** One who directs the scene grants a player's character a rest, of a kind the game system names (5e: short or long). */
  | { t: 'rest'; id: string; kind: string }
  /** One who directs the scene sets or clears a condition on a character or a creature, by its id, as Foundry's token status effects. */
  | { t: 'status'; id: string; status: string; on: boolean }
  /** Something said aloud to everyone on the map the player's character stands on. */
  | { t: 'say'; text: string }
  /**
   * A line typed in chat, as Foundry's chat reads it (shared/utils/chat-commands.ts): a command and what follows, or words said in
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
  /** What a commanded creature does next: walks up to or keeps away from a player's character, goes home, stays, or says or does something. */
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

/** The milliseconds a square takes each way a creature has, at a walk and hurried; a way it lacks is missing. */
export type WayPaces = Partial<Record<MovementAction, { walkMs: number; hurriedMs: number | null }>>

/** An intent for a creature: the same deeds its rules can do, chosen by whoever commands it. */
export type Intent = { do: 'approach' | 'flee'; target: string } | { do: 'go-home' | 'stay' } | { do: 'say' | 'emote'; text: string }

export type ServerMessage =
  | { t: 'welcome'; you: { id: string; role: Role; mode: Mode; table: string; party?: string } }
  /**
   * Everything on the level of a scene the player is now on, their own character included, the
   * level's exits (the cells just off it a character walks on into), and what has become of its
   * things in play, by id: each its tile now, or gone with null. A Game Master has no character in it.
   * Sent again when the scene changes, with its `rev` counted up: a client fetches the scene again then.
   */
  /** The zone the player is on; on an instanced scene, the copy they are in, by its scene id and name (owner, 2026-11-29). */
  | {
    t: 'zone'; world: string; scene: string; level: number; rev: number; actors: ActorView[]; exits: Vec[]; things?: ThingChange[]
    copy?: { id: string; name: string }
  }
  /** A thing on the player's map becomes another tile, or with null is gone, as a character did something with it. */
  | { t: 'thing'; id: string; tile: string | null; thing?: Thing }
  /** The player's role changed. The zone follows. */
  | { t: 'role'; role: Role }
  /** Everyone at the table, the player included and those away, each time someone arrives, leaves or changes role. */
  | { t: 'people'; people: PersonView[] }
  | { t: 'actor.add'; actor: ActorView }
  /** A character stepped or turned. `ms` is how long the step takes it; 0 for a turn on the spot. `leap`: it leapt, this many feet high at the top. */
  | { t: 'actor.move'; id: string; x: number; y: number; facing: Facing; ms: number; elevation?: number; action?: MovementAction; leap?: number }
  | { t: 'actor.remove'; id: string }
  /**
   * The server's word on where the player stands and faces, and how high, after a step it did not accept, a fall, or a leap: the
   * leap's milliseconds to show, and how many feet high it went at the top.
   */
  | { t: 'position'; x: number; y: number; facing: Facing; elevation?: number; action?: MovementAction; ms?: number; leap?: number }
  /**
   * How the player's character moves now: the milliseconds one square of movement takes it at a walk,
   * and hurried by what the player has selected (null with no hurry selected, or none it can keep up),
   * what the game system says of it in words, the way it moves (walking, climbing, swimming, flying,
   * burrowing), the way it prefers, and the same milliseconds for each way it has; and how far it may jump now, null for not at all.
   */
  | {
    t: 'pace'; walkMs: number | null; hurriedMs: number | null; lines: string[]
    action: MovementAction; prefer: ChosenAction | null; ways: WayPaces; jump: JumpReach | null
  }
  /**
   * What the player's character may do now, the verb selected for each cost by the cost's id, their targets (the first,
   * then the others added, as Foundry's), what lasts on the character, and whether it is up, down or dead. Sent again when
   * any of it changes.
   */
  | { t: 'verbs'; verbs: Verb[]; selected: Record<string, string>; targets: string[]; effects: EffectView[]; status: FighterStatus }
  /** The creatures following the player's character, wherever they are, each time that changes. */
  | { t: 'followers'; followers: FollowerView[] }
  /**
   * The bars a character's or a creature's token shows (its game system's: 5e's Hit Points and Armor
   * Class), sent when they change to those who may see them: a character's player, a creature's leader
   * and driver, and those who direct the scene on its map.
   */
  | { t: 'bars'; id: string; bars: TokenBar[] }
  /** The encounter on the player's map, as it starts and changes and as each turn passes; null as it ends. */
  | { t: 'encounter'; encounter: EncounterView | null }
  /**
   * To one who directs the scene: those they put in combat on their map, before the fight there begins (as Foundry's tracker lists combatants
   * before Begin).
   */
  | { t: 'muster'; muster: MusterView[] }
  /** To one who directs the scene: the sheet of a character on their map, by its actor id, as they asked for it. */
  | { t: 'sheet'; id: string; sheet: SheetView }
  /** The turn of the one the player drives, as it starts and as it moves and acts; null as it ends. */
  | { t: 'turn'; turn: TurnView | null }
  /**
   * The one the player drives may react to another, `by` (named `byName`), stepping out of its reach
   * or into it: whether to take what its game system calls `label`, with the milliseconds left to say.
   * With a `choice`, its character may make that choice now, in what `by` is doing (world/prompts.ts).
   */
  | { t: 'reaction.ask'; id: string; actor: string; label: string; by: string; byName: string; msLeft: number; choice?: string }
  /** The choices the player's character may make as play goes, each with whether they are asked or it is made every time. */
  | { t: 'choices'; choices: { id: string; label: string; mode: 'ask' | 'always' }[] }
  /** How the player's character takes its reactions, as kept with it: asking each time, or by itself. */
  | { t: 'reactions'; mode: 'ask' | 'auto' }
  /** How the player's character travels (models/travel.ts), as they come in and as it changes; null for none to tell. */
  | { t: 'travel'; travel: TravelView | null }
  /** A reaction the player was asked about was answered, or its time ran out. */
  | { t: 'reaction.gone'; id: string }
  /** What a character or a creature carries, holds and wears, sent when it changes to those who see its bars. */
  | { t: 'gear'; id: string; gear: GearView }
  /**
   * A character or a creature on the player's map hides, drawn faint for this player ('faint') or not
   * at all ('gone'), or with null is seen again.
   */
  | { t: 'actor.hidden'; id: string; hidden: 'faint' | 'gone' | null }
  /** A character or a creature on the player's map falls down, or with false gets up. */
  | { t: 'actor.down'; id: string; down: boolean; fallen: boolean }
  /** The conditions a character or a creature on the player's map has now, by id, as its token shows them. */
  | { t: 'actor.statuses'; id: string; statuses: string[] }
  /** A commanded creature's rule asks its commander: why, as its rule says, and the player whose character set it off, if one did. */
  | { t: 'cue'; actor: string; why: string; by: string | null }
  /** The creatures the player commands now, each time that changes. */
  | { t: 'commanding'; ids: string[] }
  /** Something the server tells the player alone. */
  | { t: 'notice'; text: string }
  /** A world document changed in play (a table's results drawn): a window open on it reads it again. */
  | { t: 'document.changed'; collection: Collection; id: string }
  /** A Game Master showed the player a journal entry: it opens in its window. */
  | { t: 'journal.shown'; id: string }
  /**
   * What plays on the player's scene from the world's playlists, whenever it changes and as they come onto it, with the
   * server's clock then, so a browser plays each from where it has got to whatever its own clock says.
   */
  | { t: 'playlist.playing'; sounds: PlayingSound[]; now: number }
  | LogMessage
  /** The lines of chat and game log its table kept of the level the player came in on, oldest first, for their log alone. */
  | { t: 'history'; lines: (LogMessage | SaidMessage | ChatMessage)[] }
  | ChatMessage
  /** One who directs the scene cleared the table's chat and game log. */
  | { t: 'chat.cleared' }
  /** A chat message deleted, or no longer one the player sees. */
  | { t: 'chat.deleted'; id: string }
  /** To one who directs a scene: the table's flags and variables (models/events.ts), as they come in and as they change. */
  | { t: 'flags'; flags: Record<string, boolean>; variables: Record<string, number> }
  /**
   * To one who plays a character, as it changes: the squares of their level they see now and how well,
   * and those they have explored, one digit a square row by row: 0 unexplored, 1 explored but not seen
   * now, 2 seen dimly, 3 seen clearly. `parts`, of each square seen or explored only in part, its index and
   * a digit a point, four by four row by row (shared/utils/sight.ts), "index:digits", comma-joined. One who
   * directs a scene is sent none, and sees everything.
   */
  | { t: 'sight'; width: number; height: number; cells: string; parts?: string }
  /** The measured templates on the level the player is on, as they change and as they come to it. */
  | { t: 'templates'; templates: MeasuredTemplate[] }
  /** A sound an event plays at a point of the map, in squares from its north-west corner, heard by everyone on it, louder nearer. */
  | { t: 'sound'; sound: SoundId; x: number; y: number }
  /** A visual effect an event plays for a moment at a point of the map, in squares from its north-west corner; to everyone who sees it. */
  | { t: 'effect'; effect: VisualEffect; x: number; y: number }
  /** To one who directs a scene: the calls of events waiting for them, oldest first, as they come and go. */
  | { t: 'calls'; calls: CallView[] }
  /** To one who directs a scene: the events of the creatures, the regions and the scene on the level they are on, as they stand. */
  | { t: 'events'; holders: HolderEvents[] }
  /** The creature the player now plays, or null when they play none. Its pace follows. */
  | { t: 'controlling'; id: string | null }
  | SaidMessage
  /**
   * An improvised action waiting for a Game Master or an Assistant GM to say how it turns out, sent
   * to everyone on the map it was tried on and to everyone who directs a scene; to those, with the
   * rolls of the check they called for, before anyone else sees them.
   */
  | { t: 'improvised'; id: string; by: string; text: string; rolls?: RollView[] }
  /**
   * How an improvised action turned out, as the one who resolved it said, with the rolls of the check they called for; null for both
   * when it was dropped because its player left.
   */
  | { t: 'resolved'; id: string; by: string | null; text: string | null; rolls?: RollView[] }
