/**
 * Which key presses the game may act on. The game listens on the whole window, so walking and
 * the view work without first clicking the map.
 */

const TYPING_INTO = ['INPUT', 'TEXTAREA', 'SELECT']

/**
 * Whether a key press belongs to something other than the game: a modal dialog, a window over the
 * game with the keyboard in it (an element marked `data-window`, as PlayTable's GameWindow), or a field being typed
 * in. A window that does not have the keyboard leaves the game its keys. A shortcut with modifiers
 * is the game's only where an action is bound to it with them (the game's keybindings).
 */
export function keyIsSpokenFor(event: KeyboardEvent): boolean {
  if (document.querySelector('dialog:modal')) return true
  const target = event.target
  if (target instanceof Element && target.closest('[data-window]')) return true
  return target instanceof HTMLElement && (target.isContentEditable || TYPING_INTO.includes(target.tagName))
}
