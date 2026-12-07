/**
 * A world's settings, as Foundry keeps its world settings: what the rules leave to the Game Master, or
 * call optional, set for everyone playing in the world by those who direct it, in Settings. Each is a
 * choice among a few, kept by its key in its namespace, Foundry's way: the engine's under `playtable`,
 * as Foundry's own are under `core`, and a game system's under its own (`srd52.squareShare.medium`),
 * as dnd5e's are under `dnd5e`. Settings shows each namespace on a tab of its own.
 *
 * A table plays a world with settings of its own over the world's (owner, 2026-11-26): the world's
 * are every table's defaults, which its Storyteller sets, and a table's Game Master changes their
 * table's, which hold at that table alone.
 */

/** One of a setting's choices: what is kept, and how it reads. */
type SettingChoice = { value: string; label: string }

/** A setting: its key, the heading it is under, its label, a line on what it does, its choices, and the one it takes unless changed. */
export type SettingField = { key: string; group: string; label: string; hint: string; choices: readonly SettingChoice[]; default: string }

/** The settings of one namespace, on their own tab: the engine's, or a game system's under its name. */
export type SettingsTab = { label: string; fields: SettingField[] }

/**
 * A world's settings as Settings shows them (owner, 2026-11-29: play is shared, so a world's settings hold for everyone
 * in it): each namespace's on its tab, what each is set to, and whether the member may change them.
 */
export type WorldSettingsResponse = { tabs: SettingsTab[]; values: Record<string, string>; editable: boolean }

/** A change to one of a world's settings. */
export type SettingChange = { key: string; value: string }
