/**
 * Motion engine for the desktop pet.
 *
 * One action plays a sequence of Web Animations beats across the body / squash / shadow
 * layers. Starting a new action cancels the previous one and resets the pose, so the pet
 * never ends up stuck in a half-finished lean. Only transform and opacity are animated,
 * which keeps the 60 fps path on the compositor.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'

import type { PetAction, PetMotionLayer } from './petActions'

export type PetLayerRefs = Record<PetMotionLayer, RefObject<HTMLDivElement | null>>

export interface PetMotion {
  play: (action: PetAction) => Promise<void>
  stop: () => void
  isPlaying: () => boolean
}

export function usePetMotion(refs: PetLayerRefs): PetMotion {
  const runningRef = useRef<Animation[]>([])
  const endTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tokenRef = useRef(0)
  const playingRef = useRef(false)
  const reducedRef = useRef(false)
  const refsRef = useRef(refs)
  refsRef.current = refs

  // A pet that bounces around the desktop is distracting for people who asked their
  // system for less motion, so honour the media query and just hold the pose.
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedRef.current = media.matches
    const onChange = (): void => {
      reducedRef.current = media.matches
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const stop = useCallback((): void => {
    tokenRef.current += 1
    if (endTimerRef.current) {
      clearTimeout(endTimerRef.current)
      endTimerRef.current = null
    }
    for (const animation of runningRef.current) {
      try {
        animation.cancel()
      } catch {
        // The animation may already have finished and been garbage collected.
      }
    }
    runningRef.current = []
    playingRef.current = false
  }, [])

  useEffect(() => stop, [stop])

  const play = useCallback(
    (action: PetAction) =>
      new Promise<void>((resolve) => {
        stop()
        const token = tokenRef.current
        if (reducedRef.current) {
          resolve()
          return
        }
        let cursor = 0
        for (const beat of action.beats) {
          const startAt = cursor + (beat.delay ?? 0)
          cursor = startAt + beat.duration
          const element = refsRef.current[beat.layer].current
          if (!element) continue
          try {
            runningRef.current.push(
              element.animate(beat.frames, {
                duration: beat.duration,
                delay: startAt,
                easing: beat.easing ?? 'ease-in-out',
                fill: 'none'
              })
            )
          } catch {
            // Web Animations is unavailable; the pet simply holds still.
          }
        }
        playingRef.current = true
        endTimerRef.current = setTimeout(() => {
          if (tokenRef.current !== token) return
          playingRef.current = false
          endTimerRef.current = null
          resolve()
        }, cursor + 40)
      }),
    [stop]
  )

  const isPlaying = useCallback(() => playingRef.current, [])

  // Memoized so callers can put the engine in an effect dependency list without
  // restarting their timers on every render.
  return useMemo(() => ({ play, stop, isPlaying }), [isPlaying, play, stop])
}
