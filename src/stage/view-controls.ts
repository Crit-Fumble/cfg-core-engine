/**
 * Turns the player's input into the view, and puts the camera where the view says. As Foundry's
 * (owner, 2026-11-27):
 *
 *   Right-drag, one finger,
 *   or two fingers               pan across the area the player can see
 *   Wheel, or pinch              zoom; all the way in is first person
 *
 * In first person, where there is nothing to pan, a right-drag or one finger looks around, and while
 * the right button is held the character faces the way the camera does. The left mouse button never
 * moves the view: it selects, draws a selection box, or is the tool's.
 *
 * and the keys bound to the view's actions (a game's keybindings, as PlayTable's): as Foundry's, Control (⌘ on a
 * Mac) with Move or Pan's arrow and numpad keys pans, and with Numpad+ and Numpad- zooms, by those
 * uneditable keys alone; and PlayTable's own, by default , and . turn, Page Up and Page Down tilt, and
 * Home brings the view back to the character.
 *
 * A click that does not drag is left alone, for selecting things. Move or Pan's keys without
 * Control are left alone too: they walk, and never move the camera. With any tool but Select Tokens
 * on, one finger is the tool's, and two still pan and pinch. The HUD's view buttons call the same
 * actions through the handle this returns, so nothing here needs a mouse.
 *
 * This only reports that the right button is held in first person; what the character does about
 * it is the zone's business.
 */
import { keyIsSpokenFor } from '../dom/keys.ts'
import type { Stage } from './render-host.ts'
import { START, isFirstPerson, pan, pose, recenter, turn, zoom } from '../utils/view.ts'
import { type Area, type Frame, type Ground, type View } from '../models/view.ts'

export type ViewControls = {
  zoomIn(): void
  zoomOut(): void
  turnLeft(): void
  turnRight(): void
  tiltUp(): void
  tiltDown(): void
  recenter(): void
  toggleFirstPerson(): void
  /** Frames the view on a map: how high its characters' eyes are and the area that can be looked across. */
  frameOn(look: { eyeHeight: number; viewable: Area }): void
  /** Keeps the view on the character as it moves, and rises with it. */
  follow(anchor: Ground & { y?: number }): void
  /** While `free`, one finger dragging is left alone, for the tool that is on; two still pan and pinch. */
  freeOneFinger(free: boolean): void
  /** Leaves a pointer's drag alone from now on: a Game Master took what it pressed on, to move it. */
  leave(pointerId: number): void
  /** The compass heading the camera faces, in radians. Walking is relative to it. */
  heading(): number
  dispose(): void
}

const DEGREES = Math.PI / 180
const RADIANS_PER_DRAGGED_PIXEL = 0.006
const KEY_TURN = 7.5 * DEGREES
const KEY_TILT = 5 * DEGREES
/** How much of the camera's distance one press of a pan key slides the view. */
const KEY_PAN_SHARE = 0.15
const WHEEL_PIXELS_PER_STEP = 100
/** A pinch arrives as a wheel event with small deltas; this many of its pixels make one zoom step. */
const PINCH_PIXELS_PER_STEP = 12
const PIXELS_PER_WHEEL_LINE = 16
/** A pointer that moves less than this between press and release was a click, not a drag. */
const DRAG_STARTS_AFTER_PIXELS = 4
/** Seen at a shallow tilt the ground is foreshortened; a drag never slides it more than this many times faster. */
const MOST_FORESHORTENING = 4
const RIGHT_BUTTON = 2
/** The bit a held right mouse button sets in a pointer event's `buttons`. */
const RIGHT_BUTTON_HELD = 2
const ALL_THE_WAY = 1000

type Drag = { x: number; y: number; moved: number }

export function createViewControls(
  stage: Stage,
  on: {
    /** The view turned, tilted, zoomed or panned. */
    changed(view: View): void
    /** The right mouse button was pressed or let go in first person. */
    rightHeld(held: boolean): void
    /** Whether a key press is one of an action's keys, as the player has bound them (the game's keybindings). */
    pressed(event: KeyboardEvent, action: string): boolean
    /** Whether it is one of the keys an action always has. */
    pressedUneditable(event: KeyboardEvent, action: string): boolean
  },
): ViewControls {
  const { element, camera } = stage
  let view = START
  /** Whether the tool that is on has one finger. */
  let oneFingerFree = false
  let rightHeld = false
  const frame: Frame = { anchor: { x: 0, z: 0 }, eyeHeight: 1, viewable: { minX: 0, minZ: 0, maxX: 0, maxZ: 0 } }
  const drags = new Map<number, Drag>()
  let pinchSpan = 0
  let wheelPixels = 0

  function show(next: View): void {
    if (next === view) return
    view = next
    place()
    on.changed(view)
  }

  /** A second button pressed while one is down arrives as a move, so every mouse event is asked which buttons are held. */
  function noteButtons(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return
    const held = (event.buttons & RIGHT_BUTTON_HELD) !== 0 && isFirstPerson(view)
    if (held === rightHeld) return
    rightHeld = held
    on.rightHeld(held)
  }

  function place(): void {
    const { position, target, fieldOfView } = pose(view, frame)
    camera.position.set(position.x, position.y, position.z)
    camera.lookAt(target.x, target.y, target.z)
    if (camera.fov !== fieldOfView) {
      camera.fov = fieldOfView
      camera.updateProjectionMatrix()
    }
    stage.invalidate()
  }

  /** How many cells of ground one screen pixel covers where the camera looks. */
  const cellsPerPixel = (): number => (2 * view.distance * Math.tan((camera.fov * DEGREES) / 2)) / (element.clientHeight || 1)

  function dragGround(pixelsRight: number, pixelsDown: number): void {
    const scale = cellsPerPixel()
    const foreshortening = Math.min(1 / Math.sin(view.tilt), MOST_FORESHORTENING)
    show(pan(view, -pixelsRight * scale, pixelsDown * scale * foreshortening, frame))
  }

  function onPointerDown(event: PointerEvent): void {
    noteButtons(event)
    if (event.pointerType === 'mouse' ? event.button !== RIGHT_BUTTON : oneFingerFree && event.isPrimary) return
    element.setPointerCapture(event.pointerId)
    drags.set(event.pointerId, { x: event.clientX, y: event.clientY, moved: 0 })
    pinchSpan = 0
  }

  function onPointerMove(event: PointerEvent): void {
    noteButtons(event)
    const drag = drags.get(event.pointerId)
    if (!drag) return
    const right = event.clientX - drag.x
    const down = event.clientY - drag.y
    drag.x = event.clientX
    drag.y = event.clientY
    drag.moved += Math.abs(right) + Math.abs(down)
    if (drag.moved < DRAG_STARTS_AFTER_PIXELS) return

    if (drags.size === 1) {
      if (isFirstPerson(view)) show(turn(view, right * RADIANS_PER_DRAGGED_PIXEL, -down * RADIANS_PER_DRAGGED_PIXEL))
      else dragGround(right, down)
      return
    }
    // Two fingers: each moves the ground by half its own travel, and their spread zooms.
    dragGround(right / drags.size, down / drags.size)
    const [first, second] = [...drags.values()]
    const span = Math.hypot(first!.x - second!.x, first!.y - second!.y)
    if (pinchSpan) zoomByPixels(pinchSpan - span, PINCH_PIXELS_PER_STEP)
    pinchSpan = span
  }

  function onPointerUp(event: PointerEvent): void {
    noteButtons(event)
    drags.delete(event.pointerId)
    pinchSpan = 0
  }

  /** Zooms one step for every `pixelsPerStep` of travel, keeping what is left over for the next event. */
  function zoomByPixels(pixels: number, pixelsPerStep: number): void {
    wheelPixels += pixels / pixelsPerStep
    const steps = Math.trunc(wheelPixels)
    if (!steps) return
    wheelPixels -= steps
    show(zoom(view, steps))
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault()
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * PIXELS_PER_WHEEL_LINE : event.deltaY
    // A trackpad pinch is a wheel event with the Control key reported down.
    zoomByPixels(pixels, event.ctrlKey ? PINCH_PIXELS_PER_STEP : WHEEL_PIXELS_PER_STEP)
  }

  const actions = {
    zoomIn: () => show(zoom(view, -1)),
    zoomOut: () => show(zoom(view, 1)),
    turnLeft: () => show(turn(view, -KEY_TURN, 0)),
    turnRight: () => show(turn(view, KEY_TURN, 0)),
    tiltUp: () => show(turn(view, 0, KEY_TILT)),
    tiltDown: () => show(turn(view, 0, -KEY_TILT)),
    recenter: () => show(recenter(view)),
    toggleFirstPerson: () => show(zoom(view, isFirstPerson(view) ? 1 : -ALL_THE_WAY)),
  }

  function onKeyDown(event: KeyboardEvent): void {
    // A key a menu took (its arrow keys, Home and End: hooks/useMenuKeys.ts) moves in the menu, not the view.
    if (event.defaultPrevented || keyIsSpokenFor(event)) return
    const step = view.distance * KEY_PAN_SHARE
    const panBy = (east: number, north: number) => () => show(pan(view, east * step, north * step, frame))
    // Foundry pans and zooms by the keys these actions always have, with Control held, and walks by them without.
    const withControl: [string, () => void][] = [
      ['core.panUp', panBy(0, 1)], ['core.panDown', panBy(0, -1)], ['core.panLeft', panBy(-1, 0)], ['core.panRight', panBy(1, 0)],
      ['core.panUpLeft', panBy(-1, 1)], ['core.panUpRight', panBy(1, 1)], ['core.panDownLeft', panBy(-1, -1)], ['core.panDownRight', panBy(1, -1)],
      ['core.zoomIn', actions.zoomIn], ['core.zoomOut', actions.zoomOut],
    ]
    const byKey: [string, () => void][] = [
      ['playtable.turnLeft', actions.turnLeft],
      ['playtable.turnRight', actions.turnRight],
      ['playtable.tiltUp', actions.tiltUp],
      ['playtable.tiltDown', actions.tiltDown],
      ['playtable.recenter', actions.recenter],
    ]
    const controlHeld = event.ctrlKey || event.metaKey
    const act = (controlHeld ? withControl.find(([action]) => on.pressedUneditable(event, action)) : byKey.find(([action]) => on.pressed(event, action)))?.[1]
    if (!act) return
    event.preventDefault()
    act()
  }

  const stopMenu = (event: Event): void => event.preventDefault()

  element.addEventListener('pointerdown', onPointerDown)
  element.addEventListener('pointermove', onPointerMove)
  element.addEventListener('pointerup', onPointerUp)
  element.addEventListener('pointercancel', onPointerUp)
  element.addEventListener('wheel', onWheel, { passive: false })
  element.addEventListener('contextmenu', stopMenu)
  window.addEventListener('keydown', onKeyDown)
  place()
  on.changed(view)

  return {
    ...actions,
    frameOn(look) {
      Object.assign(frame, look)
      show(pan(view, 0, 0, frame))
      place()
    },
    follow(anchor) {
      frame.anchor = anchor
      place()
    },
    freeOneFinger(free) {
      oneFingerFree = free
    },
    leave(pointerId) {
      drags.delete(pointerId)
      pinchSpan = 0
    },
    heading: () => view.heading,
    dispose() {
      element.removeEventListener('pointerdown', onPointerDown)
      element.removeEventListener('pointermove', onPointerMove)
      element.removeEventListener('pointerup', onPointerUp)
      element.removeEventListener('pointercancel', onPointerUp)
      element.removeEventListener('wheel', onWheel)
      element.removeEventListener('contextmenu', stopMenu)
      window.removeEventListener('keydown', onKeyDown)
    },
  }
}
