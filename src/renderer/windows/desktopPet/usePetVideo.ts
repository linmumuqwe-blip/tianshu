/**
 * Plays a video clip (VP9 alpha webm) through two stacked <video> elements.
 *
 * Two layers are the whole point: switching a single element between clips shows a
 * blank frame while the new source decodes. With a back/front pair, the new clip
 * warms up hidden, then the layers swap opacity in one CSS transition — the pet
 * never visibly blinks between clips. Mirroring and squash stay on the CSS layers
 * above; these elements only draw.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { PET_VIDEO_CLIPS, type PetVideoClip, loadVideoSource } from './petClips'

export type PetVideoEndHandler = () => void

export interface UsePetVideoOptions {
  back: React.RefObject<HTMLVideoElement | null>
  front: React.RefObject<HTMLVideoElement | null>
}

export interface UsePetVideoApi {
  /** Clip currently on screen (or warming up), null before the first play. */
  clipId: string | null
  /** The webm is loaded and its first frame is visible. */
  ready: boolean
  playing: boolean
  /** Play a clip; a one-shot clip reports completion through the callback. */
  play: (id: string, onEnded?: PetVideoEndHandler) => void
  stop: () => void
}

export function usePetVideo({ back, front }: UsePetVideoOptions): UsePetVideoApi {
  const [clipId, setClipId] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)

  const clipRef = useRef<PetVideoClip | null>(null)
  /** Which element is visible right now. */
  const showingFrontRef = useRef(true)
  const tokenRef = useRef(0)
  const endedRef = useRef<PetVideoEndHandler | null>(null)
  const holdTimerRef = useRef<number | null>(null)

  const clearHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
  }, [])

  /** Pause both layers and stop any pending completion callback. */
  const quiesce = useCallback(() => {
    for (const el of [back.current, front.current]) {
      if (!el) continue
      el.pause()
    }
  }, [back, front])

  const play = useCallback(
    (id: string, onEnded?: PetVideoEndHandler) => {
      const clip = PET_VIDEO_CLIPS[id]
      if (!clip) return
      const token = ++tokenRef.current
      endedRef.current = onEnded ?? null
      clearHold()
      setPlaying(false)

      void loadVideoSource(id).then((source) => {
        // A newer play() ran while this webm resolved; that one wins.
        if (token !== tokenRef.current || !source) return
        const incoming = showingFrontRef.current ? back.current : front.current
        const outgoing = showingFrontRef.current ? front.current : back.current
        if (!incoming || !outgoing) return

        clipRef.current = clip
        setClipId(id)

        const finish = () => {
          setPlaying(false)
          const handler = endedRef.current
          endedRef.current = null
          // Hold on the last frame before handing control back, same as one-shot
          // frame clips: a landing pose sticks better than an instant cut.
          const hold = clip.exitHoldMs ?? 0
          if (hold > 0) {
            holdTimerRef.current = window.setTimeout(() => {
              if (token === tokenRef.current) handler?.()
            }, hold)
          } else {
            handler?.()
          }
        }

        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          // Show the poster frame only; the state machine still gets its completion.
          quiesce()
          if (outgoing.style.opacity !== '0') {
            outgoing.style.opacity = '0'
            showingFrontRef.current = !showingFrontRef.current
          }
          setReady(true)
          finish()
          return
        }

        incoming.src = source.video
        incoming.loop = clip.loop
        incoming.muted = true
        incoming.playsInline = true
        incoming.autoplay = true
        incoming.dataset.clip = clip.id
        incoming.dataset.frame = '0'
        if (source.poster) incoming.poster = source.poster

        const swap = () => {
          if (token !== tokenRef.current) return
          incoming.removeEventListener('loadeddata', swap)
          setReady(true)
          setPlaying(true)
          // Flip visibility, then ownership: the outgoing layer fades out while the
          // incoming one fades in, in the same 180ms transition.
          incoming.style.opacity = '1'
          outgoing.style.opacity = '0'
          showingFrontRef.current = !showingFrontRef.current
          outgoing.pause()
          void incoming.play().catch(() => {
            // Autoplay can be rejected right after a drag resumes the page; retry once.
            window.setTimeout(() => {
              if (token === tokenRef.current) void incoming.play().catch(() => setPlaying(false))
            }, 80)
          })
        }

        if (incoming.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          swap()
        } else {
          incoming.addEventListener('loadeddata', swap)
          incoming.load()
        }

        const onEnded = () => {
          if (token !== tokenRef.current) return
          finish()
        }
        incoming.onended = clip.loop ? null : onEnded
        const frameFps = Math.max(1, clip.fps)
        incoming.ontimeupdate = () => {
          // Mirror the frame player contract loosely for debug tooling; timeupdate
          // fires a few times a second, which is plenty for a dataset probe.
          if (token === tokenRef.current) {
            incoming.dataset.frame = String(Math.floor(incoming.currentTime * frameFps))
          }
        }
      })
    },
    [back, clearHold, front, quiesce]
  )

  const stop = useCallback(() => {
    tokenRef.current++
    clearHold()
    endedRef.current = null
    setPlaying(false)
    quiesce()
    // Drop ownership so a frame clip can take the pixels back without the paused
    // video layer still claiming the backend.
    setClipId(null)
    setReady(false)
  }, [clearHold, quiesce])

  // A future play() into the same element must not resurrect a stale ended handler.
  useEffect(
    () => () => {
      endedRef.current = null
      clearHold()
      quiesce()
    },
    [clearHold, quiesce]
  )

  // A stable object keeps callers from re-running effects on every frame-driven render.
  return useMemo(() => ({ clipId, ready, playing, play, stop }), [clipId, ready, playing, play, stop])
}
