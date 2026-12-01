/** Where a point of the map is drawn in the window. */
import { Vector3 } from 'three'
import type { Stage } from './render-host.ts'

/** A point of the map in squares, as the stage draws it: x east, y up, z south. */
type MapPoint = { x: number; y: number; z: number }

/**
 * Where a point of the map is in the window, in pixels from its top left, and how many pixels a
 * square across the view is there; null for a point behind the camera.
 */
export function screenOf({ camera, element }: Stage, point: MapPoint): { x: number; y: number; square: number } | null {
  camera.updateMatrixWorld()
  const at = new Vector3(point.x, point.y, point.z).project(camera)
  if (at.z > 1) return null
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
  const beside = new Vector3(point.x, point.y, point.z).add(right).project(camera)
  const box = element.getBoundingClientRect()
  const inWindow = (projected: Vector3) => ({ x: box.left + ((projected.x + 1) / 2) * box.width, y: box.top + ((1 - projected.y) / 2) * box.height })
  const middle = inWindow(at)
  const side = inWindow(beside)
  return { ...middle, square: Math.hypot(side.x - middle.x, side.y - middle.y) }
}
