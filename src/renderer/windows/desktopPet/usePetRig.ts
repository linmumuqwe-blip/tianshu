import type { CSSProperties } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { PetRig, PetRigPart } from './petRig'
import { getPetRig, rigFraction, rigLimbIds } from './petRig'

export interface PetRigLayer {
  id: string
  style: CSSProperties
  register: (element: HTMLDivElement | null) => void
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`desktop pet sprite could not be decoded: ${url.slice(0, 64)}`))
    image.src = url
  })
}

/**
 * Body copy with every limb cut out. The hole keeps a soft edge: the limb that covers it
 * at rest carries the matching soft mask, so the seam is invisible until the limb swings.
 */
async function buildRigBase(url: string, rig: PetRig): Promise<string> {
  const image = await loadImage(url)
  const canvas = document.createElement('canvas')
  canvas.width = rig.width
  canvas.height = rig.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('2d context unavailable')
  context.drawImage(image, 0, 0, rig.width, rig.height)
  context.globalCompositeOperation = 'destination-out'
  for (const part of rig.parts) {
    if (part.kind !== 'limb') continue
    // The erased region must equal the region the limb copy is masked to, and it must
    // be one shared circle: if body and limb each kept a soft gradient, the two halves
    // would both be semi-transparent in the same pixels and the resting seam would read
    // as a pale ring. A single circle with a hairline feather composites to the original
    // alpha at rest and only shows a clean edge while the limb is in motion.
    const radius = Math.max(part.rx, part.ry)
    const gradient = context.createRadialGradient(part.cx, part.cy, radius * 0.98, part.cx, part.cy, radius * 1.02)
    gradient.addColorStop(0, 'rgba(0, 0, 0, 1)')
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)')
    context.fillStyle = gradient
    context.beginPath()
    context.arc(part.cx, part.cy, radius * 1.02, 0, Math.PI * 2)
    context.fill()
  }
  return canvas.toDataURL('image/png')
}

/** Skin tone around one eye, used to paint its lid. */
async function readSkinTone(url: string, part: PetRigPart): Promise<string> {
  const image = await loadImage(url)
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) return '#f6dfe6'
  context.drawImage(image, 0, 0)
  const left = Math.max(0, Math.round(part.cx - part.rx * 2))
  const top = Math.max(0, Math.round(part.cy - part.ry * 2))
  const size = Math.min(canvas.width - left, Math.round(part.rx * 4))
  const height = Math.min(canvas.height - top, Math.round(part.ry * 4))
  if (size <= 2 || height <= 2) return '#f6dfe6'
  const { data } = context.getImageData(left, top, size, height)
  let red = 0
  let green = 0
  let blue = 0
  let weight = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4
      const alpha = data[offset + 3]
      if (alpha < 200) continue
      const dx = (x - size / 2) / (part.rx * 2)
      const dy = (y - height / 2) / (part.ry * 2)
      const distance = Math.sqrt(dx * dx + dy * dy)
      // Only the ring just outside the eye: the eye itself would darken the tone.
      if (distance < 0.85 || distance > 1.45) continue
      const luminance = (data[offset] + data[offset + 1] + data[offset + 2]) / 3
      if (luminance < 140) continue
      red += data[offset]
      green += data[offset + 1]
      blue += data[offset + 2]
      weight += 1
    }
  }
  if (weight === 0) return '#f6dfe6'
  const toHex = (value: number) =>
    Math.round(value / weight)
      .toString(16)
      .padStart(2, '0')
  return `#${toHex(red)}${toHex(green)}${toHex(blue)}`
}

const LIMB_MASK_IMAGE = 'radial-gradient(circle at center, rgb(0 0 0 / 1) 49%, rgb(0 0 0 / 0) 51%)'

/**
 * CSS positions a percentage offset against (container - image), not against the
 * container itself. The hole was cut at an absolute percentage of the sprite, so the
 * mask offset has to be unscaled or the limb sits a few pixels away from its hole.
 */
function maskOffsetPercent(target: number, size: number): number {
  const room = 100 - size
  if (room < 1) return 0
  return (target / room) * 100
}

function limbStyle(part: PetRigPart, rig: PetRig, url: string): CSSProperties {
  const fraction = rigFraction(rig, part)
  // The cut-out in the body is a circle of radius max(rx, ry) (a canvas radial
  // gradient can only be circular). The mask has to be the exact same circle, or a
  // resting limb would not fully cover the hole it was taken from.
  const radius = Math.max(part.rx, part.ry) * 1.02
  const left = ((part.cx - radius) / rig.width) * 100
  const top = ((part.cy - radius) / rig.height) * 100
  const width = ((radius * 2) / rig.width) * 100
  const height = ((radius * 2) / rig.height) * 100
  const maskLeft = maskOffsetPercent(left, width)
  const maskTop = maskOffsetPercent(top, height)
  const style: CSSProperties & Record<string, string> = {
    backgroundImage: `url("${url}")`,
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
    maskImage: LIMB_MASK_IMAGE,
    maskSize: `${width}% ${height}%`,
    maskPosition: `${maskLeft}% ${maskTop}%`,
    maskRepeat: 'no-repeat',
    WebkitMaskImage: LIMB_MASK_IMAGE,
    WebkitMaskSize: `${width}% ${height}%`,
    WebkitMaskPosition: `${maskLeft}% ${maskTop}%`,
    WebkitMaskRepeat: 'no-repeat',
    transformOrigin: `${fraction.pivotX}% ${fraction.pivotY}%`
  }
  return style
}

function eyeStyle(part: PetRigPart, rig: PetRig, tone: string): CSSProperties {
  const fraction = rigFraction(rig, part)
  return {
    left: `${fraction.left}%`,
    top: `${fraction.top}%`,
    width: `${fraction.width}%`,
    height: `${fraction.height}%`,
    background: tone,
    transformOrigin: 'center center'
  }
}

const EYE_MIN_INTERVAL_MS = 2600
const EYE_MAX_INTERVAL_MS = 7200
const LIMB_MIN_INTERVAL_MS = 4200
const LIMB_MAX_INTERVAL_MS = 11000

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min)
}

/**
 * Drives the paper-doll rig: builds the cut-out body once per sprite, then animates the
 * limbs and eyelids through the Web Animations API (so nothing fights the CSS keyframes
 * that already own the outer sprites).
 */
export function usePetRig(options: { petId: string; spriteUrl: string; enabled: boolean }) {
  const { petId, spriteUrl, enabled } = options
  const rig = useMemo(() => (enabled ? getPetRig(petId) : null), [enabled, petId])
  const [baseUrl, setBaseUrl] = useState<string | null>(null)
  const [tones, setTones] = useState<Record<string, string>>({})
  const nodes = useRef(new Map<string, HTMLDivElement>())

  useEffect(() => {
    let cancelled = false
    setBaseUrl(null)
    setTones({})
    if (!rig || !spriteUrl) return
    void (async () => {
      try {
        const base = await buildRigBase(spriteUrl, rig)
        const eyes = rig.parts.filter((part) => part.kind === 'eye')
        const entries = await Promise.all(
          eyes.map(async (part) => [part.id, await readSkinTone(spriteUrl, part)] as const)
        )
        if (cancelled) return
        setBaseUrl(base)
        setTones(Object.fromEntries(entries))
      } catch {
        // A broken rig must never break the pet: it simply falls back to the flat sprite.
        if (!cancelled) setBaseUrl(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [rig, spriteUrl])

  const animate = useCallback((id: string, frames: Keyframe[], timing: KeyframeAnimationOptions) => {
    const node = nodes.current.get(id)
    if (!node) return
    for (const running of node.getAnimations()) running.cancel()
    node.animate(frames, timing)
  }, [])

  const blink = useCallback(() => {
    if (!rig) return
    for (const part of rig.parts) {
      if (part.kind !== 'eye') continue
      animate(
        part.id,
        [
          { transform: 'scaleY(0)' },
          { transform: 'scaleY(1)', offset: 0.4 },
          { transform: 'scaleY(1)', offset: 0.58 },
          { transform: 'scaleY(0)' }
        ],
        { duration: 190, easing: 'ease-in-out' }
      )
    }
  }, [animate, rig])

  const flutter = useCallback(
    (ids?: string[], strength = 1) => {
      if (!rig) return
      const targets = ids ?? rigLimbIds(rig, 'flutter')
      targets.forEach((id, index) => {
        const part = rig.parts.find((candidate) => candidate.id === id)
        if (!part) return
        const amplitude = part.amplitude * strength
        animate(
          id,
          [
            { transform: 'rotate(0deg)' },
            { transform: `rotate(${amplitude}deg)`, offset: 0.26 },
            { transform: `rotate(${-amplitude * 0.5}deg)`, offset: 0.58 },
            { transform: `rotate(${amplitude * 0.22}deg)`, offset: 0.82 },
            { transform: 'rotate(0deg)' }
          ],
          { duration: 520, delay: index * 45, easing: 'cubic-bezier(0.33, 0.85, 0.4, 1)' }
        )
      })
    },
    [animate, rig]
  )

  const sway = useCallback(
    (strength = 1) => {
      if (!rig) return
      for (const id of rigLimbIds(rig, 'sway')) {
        const part = rig.parts.find((candidate) => candidate.id === id)
        if (!part) continue
        const amplitude = part.amplitude * strength
        animate(
          id,
          [
            { transform: 'rotate(0deg)' },
            { transform: `rotate(${amplitude}deg)`, offset: 0.32 },
            { transform: `rotate(${-amplitude}deg)`, offset: 0.68 },
            { transform: 'rotate(0deg)' }
          ],
          { duration: 900, easing: 'ease-in-out' }
        )
      }
    },
    [animate, rig]
  )

  const layerOptions = useMemo(() => ({ rig, spriteUrl, tones }), [rig, spriteUrl, tones])

  const limbLayers = useMemo<PetRigLayer[]>(() => {
    if (!layerOptions.rig || !baseUrl) return []
    return layerOptions.rig.parts
      .filter((part) => part.kind === 'limb')
      .map((part) => ({
        id: part.id,
        style: limbStyle(part, layerOptions.rig as PetRig, layerOptions.spriteUrl),
        register: (element: HTMLDivElement | null) => {
          if (element) nodes.current.set(part.id, element)
          else nodes.current.delete(part.id)
        }
      }))
  }, [baseUrl, layerOptions])

  const eyeLayers = useMemo<PetRigLayer[]>(() => {
    if (!layerOptions.rig || !baseUrl) return []
    return layerOptions.rig.parts
      .filter((part) => part.kind === 'eye')
      .map((part) => ({
        id: part.id,
        style: eyeStyle(part, layerOptions.rig as PetRig, tones[part.id] ?? '#f6dfe6'),
        register: (element: HTMLDivElement | null) => {
          if (element) nodes.current.set(part.id, element)
          else nodes.current.delete(part.id)
        }
      }))
  }, [baseUrl, layerOptions, tones])

  return useMemo(
    () => ({
      rig,
      ready: Boolean(baseUrl),
      baseUrl,
      limbLayers,
      eyeLayers,
      blink,
      flutter,
      sway,
      nextBlinkDelay: () => randomBetween(EYE_MIN_INTERVAL_MS, EYE_MAX_INTERVAL_MS),
      nextLimbDelay: () => randomBetween(LIMB_MIN_INTERVAL_MS, LIMB_MAX_INTERVAL_MS)
    }),
    [rig, baseUrl, limbLayers, eyeLayers, blink, flutter, sway]
  )
}
