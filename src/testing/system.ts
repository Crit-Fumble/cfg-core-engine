/** A stand-in game system for engine tests: it has no rule the 5e system has, so a test that passes with it proves the engine needs none. */
import { MOVEMENT_LABEL } from '../config/movement.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { TEST_GRID } from './rules.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { ClientMessage } from '../types/protocol/protocol.ts'
import { handle as handleIn } from '../world/handle.ts'
import type { World } from '../world/world/world.ts'

export type TestState = {
  /** Seconds a square takes it at a walk; with Dash selected, half that. Null stops it moving. */
  walk: number | null
  /** Whether the start and the end of each of its turns go in the game log, as "starts a turn." and "ends a turn." */
  counts?: boolean
  /** Who it has waved at, and how many rests it has had; a rest under way, the game time it is done at. */
  waved: string[]
  rests: number
  resting?: number
  /** Whether it has a square to itself while exploring, as a big creature does. */
  big?: boolean
  /** Whether its space is two squares across, as a Large creature's is, filling each of them. */
  large?: boolean
  /** How far it sees in Darkness, in feet, and whether it holds a lit torch, shedding 20 feet of Bright Light and 20 of Dim. */
  darkvision?: number
  torch?: boolean
  /** Whether it cannot see, and whether it is seen only by the senses that see the invisible. */
  blind?: boolean
  invisible?: boolean
  /** Whether it may fly, a square taking half as long, and burrow, twice as long; anyone climbs and swims, twice as long. */
  flies?: boolean
  burrows?: boolean
  /** Its Hit Points: a Hit takes 3. A monster dies at 0, anyone else is down. */
  hp: number
  monster?: boolean
  /** Whether it holds its one Stick, which it carries from the start, and how many it carries once a Game Master gives more. */
  holding?: boolean
  sticks?: number
  /** The Initiative it rolls, 10 unless it says; and whether it has used its Reaction this round. */
  quick?: number
  reacted?: boolean
  /** The seconds a square takes it each way it has a Speed of its own for, as a creature's map gives it one. */
  owns?: Partial<Record<'climb' | 'swim' | 'fly' | 'burrow', number>>
  /** Seconds of game time it waits for, run down as time passes at once. */
  waiting?: number
  /** Whether a Game Master has dazed it, the test system's one status. */
  dazed?: boolean
  /** Whether it lies down: getting up, Rise, takes half its turn's movement. */
  lying?: boolean
  /** How high it leaps, in feet, where not 5. */
  leapsUp?: number
  /** Whether it keeps its seat on a mount, shaken. */
  steady?: boolean
  /** Whether it is small, drawn smaller. */
  small?: boolean
}

export const TEST_ROUND_SECONDS = 6

/** A creature's state from its map's Speeds, in feet: a round covers its Speed in 5-foot squares, each way. */
function speedsOf(speeds: { walk: number } & Partial<Record<'climb' | 'swim' | 'fly' | 'burrow', number>>): Partial<TestState> {
  const seconds = (feet: number): number => (TEST_ROUND_SECONDS * 5) / feet
  const owns = Object.fromEntries((['climb', 'swim', 'fly', 'burrow'] as const).flatMap(way => (speeds[way] ? [[way, seconds(speeds[way])]] : [])))
  return { walk: seconds(speeds.walk), flies: Boolean(speeds.fly), burrows: Boolean(speeds.burrow), owns }
}
/** The Hit Points a Hit takes. */
export const HIT = 3
/** The squares a character moves on its turn, and what surprise takes off its Initiative. */
export const TURN_SQUARES = 6
export const SURPRISE = 5

/**
 * Every character walks a square a second, and with Dash selected half that; on its turn in an
 * encounter it moves 6 squares, 12 with Dash taken, a climbed or swum square costing 2, and passes
 * through an ally or one down but nobody else. A round is counted in one cost, Go, and two verbs take it: Dash, taken every round, and
 * Wave, taken once, at another creature within 2 squares. Everyone carries a Stick, which it may hold in its hand at once. Hide hides it unless
 * a foe sees it, for anyone to find whose search reaches 12; Search finds those; Shove pushes another
 * two squares away; Study and Urge, on another within 6 squares, learn its bars and win it over, Urge taken kindly or sternly (an option).
 */
/** Who decides the test system's choices as it runs (the seam's `deciding`), and its choice point: with none deciding, it is made. */
let deciding: ((state: TestState, choice: string) => boolean) | null = null
const decide = (state: TestState, choice: string): boolean => (deciding ? deciding(state, choice) : true)

export function testSystem(): GameSystem<TestState> {
  return {
    info: { id: 'test', label: 'Test rules', attribution: 'None.' },
    grid: TEST_GRID,
    roundSeconds: TEST_ROUND_SECONDS,
    movement: {
      newcomer: () => ({ walk: 1, waved: [], rests: 0, hp: 10 }),
      pace(state, selected, action = 'walk') {
        if (state.walk === null || !testSystem().movement.actions(state).includes(action)) return { walk: null, hurried: null }
        const own = action === 'walk' ? undefined : state.owns?.[action]
        const walk = own ?? (action === 'climb' || action === 'swim' || action === 'burrow' ? state.walk * 2 : action === 'fly' ? state.walk / 2 : state.walk)
        return { walk, hurried: selected.includes('dash') ? walk / 2 : null }
      },
      actions: state => ['walk', 'climb', 'swim', ...(state.flies ? ['fly' as const] : []), ...(state.burrows ? ['burrow' as const] : [])],
      turnMovement(state, taken, action) {
        if (state.walk === null || state.hp <= 0 || !testSystem().movement.actions(state).includes(action)) return null
        return TURN_SQUARES * (taken.includes('dash') ? 2 : 1) - (taken.includes('rise') ? TURN_SQUARES / 2 : 0)
      },
      unit: 'squares',
      stepCost: (_state, action, entry) => entry * (action === 'climb' || action === 'swim' || action === 'burrow' ? 2 : 1),
      passing: (_state, other) => (other.ally ? 'open' : other.state && other.state.hp <= 0 ? 'difficult' : 'closed'),
      sharing: () => [{ text: 'stands in another\'s square.' }],
      // A big one has a square to itself; anyone else shares it with three more, or as the world's setting says.
      places: (state, settings) => (state.big || state.large ? 4 : 4 / Number(settings['test.share'] ?? 4)),
      space: state => (state.large ? 2 : 1),
      tokenSize: state => (state.large ? 2 : 1),
      // One small stands at three quarters of the others.
      drawnScale: state => (state.small ? 0.75 : 1),
      fell: (_state, feet) => [{ text: `falls ${feet} feet.` }],
      // It leaps 15 feet across and 5 up, or as its state says; a leap costs a square each 5 feet.
      jumps: state => (state.walk === null || state.lying ? null : { long: 15, high: state.leapsUp ?? 5 }),
      jump(state, distance, high, turn) {
        const reach = testSystem().movement.jumps(state)
        if (!reach || distance > (high ? reach.high : reach.long)) return { refused: 'Too far.' }
        const cost = distance / 5
        return turn && cost > turn.left ? { refused: 'No movement left.' } : { cost }
      },
      // Mounting costs 3 squares; a large one carries one not large, and is trained to a rider, taking only Dash for it. One steady
      // keeps its seat when shaken; anyone else falls off, and lies there.
      mountCost: () => 3,
      rides: (rider, mount) => (mount.large && !rider.large ? null : 'Too small to ride.'),
      trainedMount: statBlock => statBlock === 'large',
      unseated(state) {
        if (state.steady) return { off: false, logged: [{ text: 'keeps its seat.' }] }
        state.lying = true
        return { off: true, logged: [{ text: 'falls off.' }] }
      },
      landed: state => {
        state.lying = true
        return [{ text: 'lands, and falls.' }]
      },
      clears: (_state, _rng, settings) =>
        (settings['test.obstacles'] === 'check' ? { cleared: false, logged: [{ text: 'hits it.' }] } : { cleared: true, logged: [] }),
      describe: (state, here = []) => [
        `Walks a square in ${state.walk} s.`, ...here.filter(way => way !== 'walk').map(way => `${MOVEMENT_LABEL[way]} here.`),
      ],
    },
    actions: {
      costs: [{ id: 'go', label: 'Go', tone: 'slate' }, { id: 'up', label: 'Up', tone: 'blue' }],
      verbs: state => (state.hp <= 0 ? [] : [
        { id: 'dash', label: 'Dash', cost: 'go', target: 'none', repeats: true, moves: true },
        { id: 'wave', label: 'Wave', cost: 'go', target: 'other', reach: 2, repeats: false },
        { id: 'hit', label: 'Hit', cost: 'go', target: 'other', reach: 1, repeats: true, hostile: true },
        { id: 'hide', label: 'Hide', cost: 'go', target: 'none', repeats: false },
        { id: 'search', label: 'Search', cost: 'go', target: 'none', repeats: false },
        { id: 'shove', label: 'Shove', cost: 'go', target: 'other', reach: 1, repeats: false, hostile: true },
        { id: 'study', label: 'Study', cost: 'go', target: 'other', reach: 6, repeats: false },
        {
          id: 'urge', label: 'Urge', cost: 'go', target: 'other', reach: 6, repeats: false,
          options: [{ id: 'kindly', label: 'Kindly' }, { id: 'sternly', label: 'Sternly' }],
        },
        { id: 'blast', label: 'Blast', cost: 'go', target: 'other', reach: 6, repeats: false, area: { shape: 'burst', feet: 5, from: 'target' as const } },
        { id: 'ponder', label: 'Ponder', cost: 'go', target: 'none', repeats: false },
        { id: 'gamble', label: 'Gamble', cost: 'go', target: 'none', repeats: false },
        ...(state.lying ? [{ id: 'rise', label: 'Rise', cost: 'up', target: 'none' as const, repeats: false, rises: true }] : []),
      ]),
      take(state, verb, target, _rng, situation) {
        // Gambling rolls a d6, and below 4 it may roll again, as its player chooses (Lucky).
        if (verb === 'gamble') {
          const first = _rng(6)
          return { logged: [{ text: `gambles: ${first < 4 && decide(state, 'lucky') ? _rng(6) : first}.` }] }
        }
        if (verb === 'hide') return situation?.seen ? { refused: 'A foe sees you.' } : { logged: [{ text: 'hides.' }], outcomes: [{ hidden: 12 }] }
        if (verb === 'search') {
          const found = (situation?.hiding ?? []).filter(one => one.dc <= 15).map(one => one.id)
          return { logged: [{ text: 'searches.' }], outcomes: [{ found }] }
        }
        if (verb === 'shove') return { logged: [{ text: `shoves ${target!.name}.` }], outcomes: [{ pushed: 2 }] }
        // What a study comes to tells the GM how much of it is cut off from the one studying, when any is.
        const { blocked = 0, bodies = 0 } = target?.cover ?? {}
        const covered = blocked || bodies ? `, ${blocked} of it blocked and ${bodies} behind others` : ''
        if (verb === 'study') return { logged: [{ text: `studies ${target!.name}.` }], outcomes: [{ forGm: `${target!.name} is studied${covered}.` }] }
        if (verb.startsWith('urge/')) {
          const way = verb.slice('urge/'.length)
          const influenced = { id: target!.id!, name: target!.name, way, success: way === 'kindly', total: 15 }
          return { logged: [{ text: `urges ${target!.name} ${way}.` }], outcomes: [{ influenced }] }
        }
        if (verb === 'hit') {
          if (!target?.state) return { refused: 'Nothing to hit.' }
          target.state.hp -= HIT
          return { logged: [{ text: `hits ${target.name}.` }] }
        }
        if (verb === 'blast') return { logged: [{ text: `blasts ${(situation?.inArea ?? []).map(each => each.name).sort().join(' and ') || 'nobody'}.` }] }
        if (verb === 'ponder') return { logged: [{ text: 'ponders.' }], outcomes: [{ forGm: 'Ponder: what does it learn?' }] }
        if (verb === 'rise') {
          state.lying = false
          return { logged: [{ text: 'gets up.' }] }
        }
        if (verb !== 'wave') return { logged: [] }
        state.waved.push(target!.name)
        return { logged: [{ text: `waves at ${target!.name}.` }] }
      },
      // A Hit is taken with its bare hands, and one dazed is easier to hit.
      foresee: (_state, verb, target, situation) => (verb !== 'hit' || !target.state ? null : {
        verb, with: 'Hands', notes: [
          ...(target.state.dazed ? [{ label: 'Easier', tone: 'green' as const, why: `${target.name} is dazed` }] : []),
          ...(situation.closeFoeName ? [{ label: 'Harder', tone: 'amber' as const, why: `${situation.closeFoeName} is beside it` }] : []),
        ],
      }),
      startTurn(state) {
        state.reacted = false
        return state.counts ? [{ text: 'starts a turn.' }] : []
      },
      idleVerb: 'search',
      mountActions: ['dash'],
      attackVerb: 'hit',
      // Brought back with a Hit's worth.
      revive: state => (state.hp > 0 ? [] : (state.hp = HIT, [{ text: 'is brought back.' }])),
      effects: () => [],
      statuses: [{ id: 'dazed', label: 'Dazed', icon: 'spinner' }, { id: 'blind', label: 'Blinded', icon: 'flip_tails' }],
      statusesOf: state => [...(state.dazed ? ['dazed'] : []), ...(state.blind ? ['blind'] : [])],
      setStatus(state, id, on) {
        if (id === 'blind' && Boolean(state.blind) !== on) return ((state.blind = on), [{ text: on ? 'is blinded.' : 'sees again.' }])
        if (id !== 'dazed' || Boolean(state.dazed) === on) return []
        state.dazed = on
        return [{ text: on ? 'is dazed.' : 'is no longer dazed.' }]
      },
      rests: [{ id: 'long', label: 'Long rest' }],
      // A rest of 8 hours by its world's clock, done as the clock reaches its end.
      rest(state, _kind, time) {
        state.resting = time + 8 * 3600
        return { logged: [{ text: 'lies down to rest.' }] }
      },
      restKind: state => (state.resting === undefined ? null : 'long'),
      restLeft: (state, time) => (state.resting === undefined ? null : Math.max(0, state.resting - time)),
      restTick(state, time) {
        if (state.resting === undefined || time < state.resting) return []
        state.resting = undefined
        state.rests += 1
        state.hp = 10
        return [{ text: 'rests.' }]
      },
      // Time passing at once runs down what it waits on.
      choicesOf: () => [{ id: 'lucky', label: 'Lucky: roll again', always: false }],
      deciding(decider, run) {
        const before = deciding
        deciding = decider
        try {
          return run()
        } finally {
          deciding = before
        }
      },
      passTime(state, seconds) {
        if (!state.waiting) return []
        state.waiting = Math.max(0, state.waiting - seconds)
        return state.waiting ? [] : [{ text: 'is done waiting.' }]
      },
      initiative: () => 0,
      groupInitiative: true,
      heardAloud: true,
      // The test system's one area: the target's square and those beside it.
      areaSquares: (_area, _from, toward) => [-1, 0, 1].flatMap(x => [-1, 0, 1].map(y => ({ x: toward.at.x + x, y: toward.at.y + y }))),
      rollInitiative(state, _rng, surprised) {
        const total = (state.quick ?? 10) - (surprised ? SURPRISE : 0)
        return { total, logged: { text: `rolls Initiative: ${total}.` } }
      },
      threatens: state => (state.hp > 0 && !state.reacted ? 1 : 0),
      lying: state => state.hp <= 0 || state.lying === true,
      apart: () => [],
      interactionCost: () => 'go',
      // A check is a 10, as the log shows it.
      attempt: (state, check) => (state.hp <= 0 ? { refused: 'Down.' } : {
        success: !check || check.dc <= 10,
        rolls: check ? [{ label: check.skill, formula: '1d20', faces: [10], total: 10, dc: check.dc, success: check.dc <= 10 }] : [],
      }),
      reaction: (state, trigger) => (trigger === 'leaves' && state.hp > 0 && !state.reacted ? 'Opportunity Attack' : null),
      react(state, trigger, other) {
        if (trigger !== 'leaves') return []
        state.reacted = true
        if (other.state) other.state.hp -= HIT
        return [{ text: `makes an Opportunity Attack on ${other.name}.` }]
      },
      status: state => (state.hp > 0 ? 'up' : state.monster ? 'dead' : 'down'),
      able: state => state.hp > 0,
      settle: () => [],
      endTurn: state => (state.counts ? [{ text: 'ends a turn.' }] : []),
      bars: state => [{ label: 'Hit Points', short: 'HP', kind: 'pool', value: Math.max(0, state.hp), max: 10 }],
      settable: [{ short: 'HP', label: 'Hit Points' }],
      checks: ['Wits'],
      rollData: state => ({ hp: state.hp, prof: 2 }),
      setBar(state, short, value) {
        if (short !== 'HP') return { refused: 'That bar is not set by hand.' }
        state.hp = value
        return { logged: [{ text: `has ${value} Hit Points now.` }] }
      },
      give(state, item, count) {
        if (item !== 'Stick') return { refused: 'Only a Stick is given here.' }
        state.sticks = (state.sticks ?? 1) + count
        return { logged: [{ text: `is given ${count} × Stick.` }] }
      },
      gear: state => ({
        items: [{ name: 'Stick', count: 1, about: 'A stick.', at: state.holding ? ['hand'] : [], places: [{ id: 'hand', label: 'Hand' }] }], busy: null,
      }),
      equip(state, item, place) {
        if (item !== 'Stick') return { refused: `It carries no ${item}.` }
        state.holding = place === 'hand'
        return { logged: [{ text: place ? 'holds a Stick.' : 'stows a Stick.' }] }
      },
    },
    compendium: { kinds: [], entries: () => [] },
    settings: [
      { key: 'test.share', group: 'Test', label: 'To a square', hint: '', choices: ['1', '2', '4'].map(value => ({ value, label: value })), default: '4' },
      {
        key: 'test.obstacles', group: 'Test', label: 'Obstacles', hint: '', choices: ['none', 'check'].map(value => ({ value, label: value })), default: 'none',
      },
    ],
    creatures: {
      blocks: [],
      // At its map's Speeds: a round covers its Speed in 5-foot squares.
      state: (statBlock, made) => ({
        ...testSystem().movement.newcomer(), hp: 5, monster: true, ...(statBlock === 'lying' ? { lying: true } : {}),
        ...(statBlock === 'large' ? { large: true } : {}), ...(statBlock === 'small' ? { small: true } : {}),
        ...(made?.speeds ? speedsOf(made.speeds) : {}),
      }),
    },
    documents: { describe: () => null },
    packs: [],
    gridPresets: [{ id: 'squares', label: 'Squares', grid: { type: 'square', distance: 5, units: 'ft' }, use: null }],
    // A group travels Slow, Normal or Fast, held to Slow by one walking at half its pace or slower.
    travel: {
      paces: [{ id: 'slow', label: 'Slow' }, { id: 'normal', label: 'Normal' }, { id: 'fast', label: 'Fast' }], initial: 'normal', hours: 8,
      holds: state => (state.walk !== null && state.walk >= 2 ? 'slow' : null),
      // A mile an hour at Normal: Slow twice as long, Fast half.
      pacing: () => {},
      // Each journey says how long it was, in hours.
      traveled: (_state, seconds) => [{ text: `travels ${seconds / 3600} hours.` }],
      fastest: terrain => (terrain === 'swamp' ? 'slow' : null),
      journeySeconds: (pace, miles) => miles * 3600 * (pace === 'slow' ? 2 : pace === 'fast' ? 0.5 : 1),
      // A mounted group rides twice as far for two hours, then its mounts rest an hour.
      hardRide: { factor: 2, seconds: 7200, rest: 3600 },
    },
    environment: {
      hazards: [{ id: 'ice', label: 'Ice', about: 'Slippery.' }],
      // On ice, it slips each round, or as it steps on.
      hazard: (_state, id, at) => (id === 'ice' ? [{ text: at.entering ? 'steps onto the ice.' : `slips on the ice (${at.rounds}).` }] : []),
      saves: ['Nerve'],
      // A saving throw succeeds against a DC up to 10.
      save: (_state, _ability, dc) => ({ success: dc <= 10, rolls: [] }),
      damageTypes: ['Fire'],
      harm(state, formula, type) {
        state.hp -= Number(formula)
        return { text: `takes ${formula} ${type} damage.` }
      },
    },
    senses: {
      senses: state => ({ darkvision: state.darkvision ?? 0, blindsight: 0, truesight: 0, blinded: state.blind === true }),
      invisible: state => state.invisible === true,
      shines: state => (state.torch ? { bright: 20, dim: 20 } : null),
    },
    // What play made of it carries over: its Hit Points, a daze and lying down.
    carry: (played, fresh) => ({ ...fresh, hp: played.hp, ...(played.dazed ? { dazed: true } : {}), ...(played.lying ? { lying: true } : {}) }),
    characters: {
      form: () => ({ parts: [], issues: [] }),
      build: () => ({ sheet: {} }),
      describe: (_sheet, name) => ({ title: name, subtitle: '', sections: [] }),
      state: () => ({ walk: 1, waved: [], rests: 0, hp: 10 }),
      // Its Actor's data is its Hit Points, which whoever may change the Actor sets.
      actor: state => ({ system: { attributes: { hp: { value: state.hp } } }, items: [], effects: [] }),
      fromActor: (state, actor) => {
        const hp = (actor.system as { attributes?: { hp?: { value?: unknown } } } | undefined)?.attributes?.hp?.value
        return typeof hp === 'number' ? { ...state, hp } : state
      },
      pregens: [],
    },
    startFields: [{ id: 'pace', label: 'Pace', kind: 'one', default: 'slow', choices: [{ id: 'slow', label: 'Slow' }, { id: 'quick', label: 'Quick' }] }],
  }
}

export type Inbox = ServerMessage[]

export const ofType = <T extends ServerMessage['t']>(inbox: Inbox, t: T): Extract<ServerMessage, { t: T }>[] =>
  inbox.filter((message): message is Extract<ServerMessage, { t: T }> => message.t === t)

/** What a player asks of a world, as the socket hands it over: judged and done as the engine does it (world/handle.ts). */
export const handle = (world: World, playerId: string, message: ClientMessage): void => handleIn(world, playerId, message)
