/**
 * The stage's render host: one WebGL renderer, canvas and camera that outlive the scenes shown
 * in them. A scene owns its contents and the view controls own where the camera stands; the
 * host owns the browser around them:
 *
 * - No WebGL, or a lost context: nothing is drawn and `onUnsupported` is told, so the page can say so.
 * - A frame is drawn only when one is asked for (`invalidate`), and then again for as long as
 *   the scene says something is still moving. An idle stage costs nothing.
 * - A player who asks for reduced motion gets none: every movement lands at once.
 * - `dispose` forces the context's loss. Disposing a renderer alone keeps its context until the
 *   canvas is collected, and a browser allows only so many.
 *
 * The element's `data-draw-calls` holds the last frame's draw calls, which tells a drawn stage
 * from a blank one.
 */
import { PerspectiveCamera, Scene, Timer, WebGLRenderer } from 'three'

export type Unsupported = 'no-webgl' | 'context-lost'

export interface Stage {
  /** The element the canvas fills; input on the stage is listened for here. */
  readonly element: HTMLElement
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  /** Ask for one frame, after a change the stage should show. */
  invalidate(): void
}

export interface StageScene {
  /** Add the scene's contents. */
  init(stage: Stage): void
  /**
   * Advance whatever is moving by `seconds`, and say when to draw again: true for the next frame,
   * a number of milliseconds for something that moves only a little, false for nothing moving.
   * `seconds` is Infinity for a player who asked for reduced motion.
   */
  tick?(seconds: number): boolean | number
  /** Remove and dispose everything `init` added. */
  dispose(): void
}

export interface RenderHost extends Stage {
  show(next: StageScene | null): void
  dispose(): void
  /**
   * Hears each frame once it is drawn, for what is placed over the canvas by where things are drawn
   * in it (a token's HUD): it moves exactly when the drawing does, and not at all while it is still.
   * Returns how to stop.
   */
  onDrawn(listener: () => void): () => void
}

const MAX_PIXEL_RATIO = 1.5
/** The first frame after a still spell would otherwise count the whole spell as one step of movement. */
const LONGEST_TICK_SECONDS = 1 / 8
/** Near enough that first person can stand beside a wall, far enough to see across a large map. */
const NEAR = 0.05
const FAR = 2000

export function createRenderHost(element: HTMLElement, onUnsupported: (reason: Unsupported) => void): RenderHost {
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, 1, NEAR, FAR)
  const timer = new Timer()
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  let renderer: WebGLRenderer | null = null
  try {
    // Transparent where a scene draws nothing, so the page's own background shows through.
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
  } catch {
    onUnsupported('no-webgl')
  }

  let current: StageScene | null = null
  let frameRequest = 0
  let nextFrameTimer = 0
  let disposed = false

  function fit(): void {
    const width = element.clientWidth
    const height = element.clientHeight
    if (!renderer || !width || !height) return
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO))
    renderer.setSize(width, height)
    invalidate()
  }

  const drawn = new Set<() => void>()

  function frame(timestamp: number): void {
    frameRequest = 0
    if (disposed || !renderer) return
    timer.update(timestamp)
    // This browser's settings may reduce motion where the device does not ask it (a game's settings, as PlayTable's).
    const reduced = reducedMotion.matches || document.documentElement.dataset['motion'] === 'reduce'
    const seconds = reduced ? Infinity : Math.min(timer.getDelta(), LONGEST_TICK_SECONDS)
    const next = current?.tick?.(seconds) ?? false
    renderer.render(scene, camera)
    for (const listener of drawn) listener()
    element.dataset.drawCalls = String(renderer.info.render.calls)
    if (document.hidden || next === false) return
    // The player's Maximum Framerate (a game's settings) spaces the frames out; with none, every frame the screen draws.
    const most = Number(document.documentElement.dataset['maxFps']) || 0
    if (next === true && !most) invalidate()
    else nextFrameTimer ||= window.setTimeout(invalidate, next === true ? 1000 / most : next)
  }

  function invalidate(): void {
    window.clearTimeout(nextFrameTimer)
    nextFrameTimer = 0
    if (!frameRequest && !disposed && renderer) frameRequest = requestAnimationFrame(frame)
  }

  function onContextLost(event: Event): void {
    // Without preventDefault the browser never offers the context back.
    event.preventDefault()
    dispose()
    onUnsupported('context-lost')
  }

  const resizes = new ResizeObserver(fit)
  if (renderer) {
    element.append(renderer.domElement)
    renderer.domElement.addEventListener('webglcontextlost', onContextLost)
    resizes.observe(element)
    document.addEventListener('visibilitychange', invalidate)
    reducedMotion.addEventListener('change', invalidate)
    fit()
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(frameRequest)
    window.clearTimeout(nextFrameTimer)
    resizes.disconnect()
    document.removeEventListener('visibilitychange', invalidate)
    reducedMotion.removeEventListener('change', invalidate)
    current?.dispose()
    current = null
    timer.dispose()
    if (!renderer) return
    renderer.domElement.removeEventListener('webglcontextlost', onContextLost)
    renderer.forceContextLoss()
    renderer.dispose()
    renderer.domElement.remove()
    delete element.dataset.drawCalls
  }

  const host: RenderHost = {
    element,
    scene,
    camera,
    invalidate,
    dispose,
    onDrawn(listener) {
      drawn.add(listener)
      return () => void drawn.delete(listener)
    },
    show(next) {
      if (disposed) return
      current?.dispose()
      current = next
      current?.init(host)
      invalidate()
    },
  }
  return host
}
