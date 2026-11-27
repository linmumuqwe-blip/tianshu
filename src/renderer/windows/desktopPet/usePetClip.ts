/**
 * Plays a sprite-sheet clip into a canvas.
 *
 * The canvas owns the sheet drawing only: window movement, mirroring and the squash
 * transforms stay on the CSS layers above it, so a clip can never fight the walk.
 * Frame progress lives in a ref and is only mirrored to `canvas.dataset.frame` — a
 * 12 fps clip would otherwise re-render the whole pet component 12 times a second.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { CLIP_FRAME_HEIGHT, CLIP_FRAME_WIDTH, type PetClip, PET_CLIPS, clipFrameMs, loadClipImage } from './petClips'

export type PetClipEndHandler = () => void

export interface UsePetClipOptions {
  canvas: React.RefObject<HTMLCanvasElement | null>
}

export interface UsePetClipApi {
  /** Clip currently drawn (or loading), null before the first play. */
  clipId: string | null
  /** The sheet is decoded and the first frame is on screen. */
  ready: boolean
  playing: boolean
  /** Play a clip; a one-shot clip reports completion through the callback. */
  play: (id: string, onEnded?: PetClipEndHandler) => void
  /** Freeze on the current frame (used when a drag takes over). */
  stop: () => void
}

export function usePetClip({ canvas }: UsePetClipOptions): UsePetClipApi {
  const [clipId, setClipId] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)

  const imageRef = useRef<HTMLImageElement | null>(null)
  const clipRef = useRef<PetClip | null>(null)
  const frameRef = useRef(0)
  const startAtRef = useRef(0)
  const rafRef = useRef<number | null>(null)
  const tokenRef = useRef(0)
  const endedRef = useRef<PetClipEndHandler | null>(null)

  const draw = useCallback(
    (frame: number) => {
      const element = canvas.current
      const image = imageRef.current
      const clip = clipRef.current
      if (!element || !image || !clip) return
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return

      const dpr = window.devicePixelRatio || 1
      const width = Math.round(rect.width * dpr)
      const height = Math.round(rect.height * dpr)
      if (element.width !== width) element.width = width
      if (element.height !== height) element.height = height

      const ctx = element.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, width, height)
      // The sheet is a horizontal strip; the anchor row is baked into each frame.
      const scale = Math.min(width / CLIP_FRAME_WIDTH, height / CLIP_FRAME_HEIGHT)
      const drawnW = CLIP_FRAME_WIDTH * scale
      const drawnH = CLIP_FRAME_HEIGHT * scale
      const offsetX = (width - drawnW) / 2
      const offsetY = (height - drawnH) / 2
      const index = Math.max(0, Math.min(clip.frames - 1, frame))
      ctx.drawImage(
        image,
        index * CLIP_FRAME_WIDTH,
        0,
        CLIP_FRAME_WIDTH,
        CLIP_FRAME_HEIGHT,
        offsetX,
        offsetY,
        drawnW,
        drawnH
      )
      frameRef.current = index
      element.dataset.frame = String(index)
      element.dataset.clip = clip.id
    },
    [canvas]
  )

  const cancelLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const tick = useCallback(
    (now: number) => {
      const clip = clipRef.current
      if (!clip) return
      const frameMs = clipFrameMs(clip)
      const elapsed = Math.max(0, now - startAtRef.current)
      const raw = Math.floor(elapsed / frameMs)
      if (!clip.loop && raw >= clip.frames) {
        draw(clip.frames - 1)
        setPlaying(false)
        rafRef.current = null
        const token = tokenRef.current
        const handler = endedRef.current
        endedRef.current = null
        // A one-shot clip can ask to be held on its last frame (a hop reads better if
        // the landing pose sticks for a moment before the idle loop takes over).
        const hold = clip.exitHoldMs ?? 0
        if (hold > 0) {
          window.setTimeout(() => {
            if (token === tokenRef.current) handler?.()
          }, hold)
          return
        }
        handler?.()
        return
      }
      draw(clip.loop ? raw % clip.frames : raw)
      rafRef.current = requestAnimationFrame(tick)
    },
    [draw]
  )

  const play = useCallback(
    (id: string, onEnded?: PetClipEndHandler) => {
      const clip = PET_CLIPS[id]
      if (!clip) return
      const token = ++tokenRef.current
      endedRef.current = onEnded ?? null
      cancelLoop()
      setPlaying(false)

      void loadClipImage(id).then((image) => {
        // A newer play() ran while this sheet was decoding; that one wins.
        if (token !== tokenRef.current) return
        if (!image) {
          setReady(false)
          return
        }
        imageRef.current = image
        clipRef.current = clip
        setClipId(id)
        setReady(true)
        frameRef.current = 0
        startAtRef.current = performance.now()
        draw(0)
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          setPlaying(false)
          const handler = endedRef.current
          endedRef.current = null
          handler?.()
          return
        }
        setPlaying(true)
        rafRef.current = requestAnimationFrame(tick)
      })
    },
    [cancelLoop, draw, tick]
  )

  const stop = useCallback(() => {
    tokenRef.current++
    cancelLoop()
    endedRef.current = null
    setPlaying(false)
    // Clear ownership as well: the component derives which backend is on screen from
    // ready/clipId, so a stopped backend must not keep claiming the pixels.
    setClipId(null)
    setReady(false)
  }, [cancelLoop])

  // The pet window is resizable (scale preference), so the backing store follows the
  // element box instead of being sized once.
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const observer = new ResizeObserver(() => draw(frameRef.current))
    observer.observe(element)
    return () => observer.disconnect()
  }, [canvas, draw])

  useEffect(() => () => cancelLoop(), [cancelLoop])

  // A stable object keeps callers from re-running effects on every frame-driven render.
  return useMemo(() => ({ clipId, ready, playing, play, stop }), [clipId, ready, playing, play, stop])
}
