/** What the server sends a browser on the socket, and the views those messages carry (protocol.ts). */
import type { ChatView, RollMode } from '../chat.ts'
import type { Collection } from '../documents.ts'
import type { SoundId } from '../sounds.ts'
import type { Disposition } from '../disposition.ts'
import type { MeasuredTemplate } from '../templates.ts'
import type { CallView, HolderEvents, VisualEffect } from '../events.ts'
import type { ChosenAction, JumpReach, MovementAction } from '../movement.ts'
import type { TravelView } from '../travel.ts'
import type { AimView, EffectView, FighterStatus, Verb } from '../actions.ts'
import type { Look, SheetView, TokenBar } from '../creation.ts'
import type { EncounterView, MusterView } from '../encounter.ts'
import type { GearView } from '../gear.ts'
import type { CreatureKind } from '../creature.ts'
import type { Facing, Vec } from '../grid.ts'
import type { Thing } from '../map/map.ts'
import type { Mode } from '../mode.ts'
import type { Role } from '../role.ts'
import type { TurnView } from './protocol.ts'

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

/** A chat message, as this player may see it (types/chat.ts). */
export type ChatMessage = { t: 'chat'; message: ChatView }

/**
 * A character standing on a map, as everyone on that map sees it: its cell and the way it faces.
 * A creature no player plays has its name and kind; a player's character has its look.
 */
export type ActorView = {
  id: string; x: number; y: number; facing: Facing; name?: string; kind?: CreatureKind; look?: Look
  /** Feet above its level's floor, and how it moves: none for one walking on the floor (types/movement.ts). */
  elevation?: number; action?: MovementAction
  /** A creature's: the player whose character it follows, whether a player may hire it, and whether a character may ride it. */
  leader?: string; hireable?: boolean; rideable?: boolean
  /** A character's: the creature it rides (owner, 2026-11-30), on whose back it is drawn. */
  mount?: string
  /** How it stands toward the players' characters (types/disposition.ts): a creature's always, and none for a character, which is friendly. */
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

/**
 * What has become of a thing in play, by its id: its tile now, or null for gone; and a thing play put down, where the map
 * had none (an Item dropped on the ground, world/loot.ts), whole.
 */
export type ThingChange = { id: string; tile: string | null; thing?: Thing }

/** A creature that follows a player's character, as its player's hand shows it. */
export type FollowerView = { id: string; name: string; kind: CreatureKind }

/** What a commanded creature means to do next (world/fights/plans.ts): its name, in words, "Shortbow at Ava", and who it is taken on, by their id. */
export type Meaning = { name: string; text: string; target: string | null }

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

/** The milliseconds a square takes each way a creature has, at a walk and hurried; a way it lacks is missing. */
export type WayPaces = Partial<Record<MovementAction, { walkMs: number; hurriedMs: number | null }>>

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
   * then the others added, as Foundry's), what lasts on the character, and whether it is up, down or dead; and in a fight, to one
   * who directs the scene, what its verbs would come to on its target. Sent again when any of it changes.
   */
  | {
    t: 'verbs'; verbs: Verb[]; selected: Record<string, string>; targets: string[]; effects: EffectView[]; status: FighterStatus
    aim?: AimView
  }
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
  /** How the player's character travels (types/travel.ts), as they come in and as it changes; null for none to tell. */
  | { t: 'travel'; travel: TravelView | null }
  /** A reaction the player was asked about was answered, or its time ran out. */
  | { t: 'reaction.gone'; id: string }
  /** What a character or a creature carries, holds and wears, sent when it changes to those who see its bars. */
  | { t: 'gear'; id: string; gear: GearView }
  /**
   * A character or a creature on the player's map hides, drawn faint for this player, who may see it, or with null hides no
   * longer. One hidden from the player is no longer on their map at all (`actor.remove`).
   */
  | { t: 'actor.hidden'; id: string; hidden: 'faint' | null }
  /** A character or a creature on the player's map falls down, or with false gets up. */
  | { t: 'actor.down'; id: string; down: boolean; fallen: boolean }
  /** The conditions a character or a creature on the player's map has now, by id, as its token shows them. */
  | { t: 'actor.statuses'; id: string; statuses: string[] }
  /** A commanded creature's rule asks its commander: why, as its rule says, and the player whose character set it off, if one did. */
  | { t: 'cue'; actor: string; why: string; by: string | null }
  /** The creatures the player commands now, each time that changes. */
  | { t: 'commanding'; ids: string[] }
  /** What a creature the player commands may do now, as they take command of it and each time it changes: what a `take` intent chooses from. */
  | { t: 'offers'; actor: string; verbs: Verb[] }
  /** What a commanded creature on the map means to do next, for those who direct the scene, or null once it does it or no longer means to. */
  | { t: 'means'; id: string; means: Meaning | null }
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
  /** To one who directs a scene: the table's flags and variables (types/events.ts), as they come in and as they change. */
  | { t: 'flags'; flags: Record<string, boolean>; variables: Record<string, number> }
  /**
   * To one who plays a character, as it changes: the squares of their level they see now and how well,
   * and those they have explored, one digit a square row by row: 0 unexplored, 1 explored but not seen
   * now, 2 seen dimly, 3 seen clearly. `parts`, of each square seen or explored only in part, its index and
   * a digit a point, four by four row by row (utils/sight.ts), "index:digits", comma-joined. One who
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
