/**
 * Picking on the stage: tells a click, a double-click or a double-tap, and a right click or a long
 * press on a touch screen, from a drag, and turns where it landed into a ray from the camera, for a
 * scene to say what lies along it.
 */
import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { Stage } from './render-host.ts'

const DOUBLE_WITHIN_MS = 400
/** How far apart the two clicks of a double-click may land. */
const DOUBLE_WITHIN_PIXELS = 24
/** A pointer that ends further than this from where it was pressed was dragging. */
const CLICK_WITHIN_PIXELS = 4
const MAIN_BUTTON = 0
const SECONDARY_BUTTON = 2
/** A touch held this long without moving is a long press, as a right click is with a mouse. */
export const LONG_PRESS_MS = 500
/** A right button held longer than this is held to pan or look about (view-controls.ts), not clicked. */
const RIGHT_CLICK_MS = 400

/** A ray from the camera through a point of the window, for a scene to say what lies along it. */
export function rayAt(stage: Stage, clientX: number, clientY: number): Raycaster {
  const box = stage.element.getBoundingClientRect()
  stage.camera.updateMatrixWorld()
  const ray = new Raycaster()
  ray.setFromCamera(new Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), stage.camera)
  return ray
}

const GROUND = new Plane(new Vector3(0, 1, 0), 0)

/** Where on the ground a point of the window looks, in squares east and south of the map's corner; null when it looks above the horizon. */
export function groundAt(stage: Stage, clientX: number, clientY: number): { x: number; y: number } | null {
  const hit = rayAt(stage, clientX, clientY).ray.intersectPlane(GROUND, new Vector3())
  return hit ? { x: hit.x, y: hit.z } : null
}

/**
 * Where a click landed on the window, a ray from the camera through it, and whether Shift was held, as Foundry's Shift-click
 * adds to what is selected or targeted.
 */
export type Click = { ray: Raycaster; x: number; y: number; shift?: boolean }

/**
 * Calls `doubled` with each double-click or double-tap on the stage, `clicked` with each click or tap
 * that is not the first of one, once a second could no longer follow it, and `menu` with each right
 * click, or long press of a touch. Returns how to stop listening.
 */
export function onClicks(stage: Stage, on: { clicked(click: Click): void; doubled(click: Click): void; menu(click: Click): void }): () => void {
  const { element } = stage
  const presses = new Map<number, { x: number; y: number; at: number; secondary: boolean; touch: boolean }>()
  let lastClick: { x: number; y: number; at: number; waiting: ReturnType<typeof setTimeout> } | null = null

  function onDown(event: PointerEvent): void {
    if (event.button !== MAIN_BUTTON && event.button !== SECONDARY_BUTTON) return
    const touch = event.pointerType === 'touch'
    presses.set(event.pointerId, { x: event.clientX, y: event.clientY, at: event.timeStamp, secondary: event.button === SECONDARY_BUTTON, touch })
  }

  function onUp(event: PointerEvent): void {
    const press = presses.get(event.pointerId)
    presses.delete(event.pointerId)
    const here = { x: event.clientX, y: event.clientY }
    if (!press || Math.hypot(here.x - press.x, here.y - press.y) > CLICK_WITHIN_PIXELS) return
    // The ray is taken now, while the camera is where the player saw it.
    const click = { ray: rayAt(stage, here.x, here.y), ...here, shift: event.shiftKey }
    const held = event.timeStamp - press.at
    if (press.secondary) return void (held < RIGHT_CLICK_MS && on.menu(click))
    if (press.touch && held >= LONG_PRESS_MS) return on.menu(click)
    const first = lastClick
    const second = first && event.timeStamp - first.at <= DOUBLE_WITHIN_MS && Math.hypot(here.x - first.x, here.y - first.y) <= DOUBLE_WITHIN_PIXELS
    if (first) clearTimeout(first.waiting)
    if (second) {
      lastClick = null
      return on.doubled(click)
    }
    lastClick = { ...here, at: event.timeStamp, waiting: setTimeout(() => {
      lastClick = null
      on.clicked(click)
    }, DOUBLE_WITHIN_MS) }
  }

  const forget = (event: PointerEvent): void => void presses.delete(event.pointerId)

  element.addEventListener('pointerdown', onDown)
  element.addEventListener('pointerup', onUp)
  element.addEventListener('pointercancel', forget)
  return () => {
    element.removeEventListener('pointerdown', onDown)
    element.removeEventListener('pointerup', onUp)
    element.removeEventListener('pointercancel', forget)
  }
}
