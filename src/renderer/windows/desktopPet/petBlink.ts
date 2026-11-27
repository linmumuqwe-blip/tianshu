/**
 * Blinking for the frame-animated pet.
 *
 * The clip sheets give the pet its motion, but a blink is an event in time, not a pose
 * in a loop: baking it into `idle_a` would blink once per 1.5 s loop. So the blink lives
 * here — two skin-toned lids that scale down over the eyes on a slow, configurable clock
 * (minutes, not seconds), which is what the "blink every few minutes" setting drives.
 */
import type { CSSProperties } from 'react'

/** One eye in sprite coordinates (the sheets are 600x700 regardless of window size). */
export interface PetEyeRect {
  cx: number
  cy: number
  rx: number
  ry: number
}

/** Sprite size every clip sheet uses; lids are positioned in percentages of it. */
export const PET_SPRITE_WIDTH = 600
export const PET_SPRITE_HEIGHT = 700

/**
 * Eye centres per character. The whale pair comes from the paper-doll rig, which had
 * already located the two mirrored high-contrast blobs inside the face.
 */
export const PET_EYES: Record<string, PetEyeRect[]> = {
  whale: [
    { cx: 270, cy: 210, rx: 12, ry: 10 },
    { cx: 304, cy: 218, rx: 12, ry: 10 }
  ]
}

/**
 * Lids are an upper eyelid, not a symmetric patch: they hang from a point well above
 * the eye and fold down over it (transform-origin at their top edge), which reads as a
 * real blink instead of a blob growing out of the eyeball. Closed, they also reach a
 * couple of pixels below the eye — enough to hide whatever lash line the sleeping clip
 * paints there while the head bobs with the breathing loop (±7 sprite px measured).
 */
const LID_WIDTH_SCALE = 1.5
const LID_ABOVE = 2.6
const LID_BELOW = 2.0

/**
 * Lid artwork, drawn in the 0..100 space of the lid box. The closing edge is a
 * shallow downward arc — corners higher than the middle — instead of the old
 * straight pill, and that curve is what makes a closed eye read as drawn rather
 * than patched. The fill carries a soft blur so the patch melts into the face
 * shading instead of showing a hard sticker outline, and the lash line is a
 * crescent (tapered at the corners, fuller in the middle) hugging that arc.
 */
export const PET_LID_PATH = 'M 6 0 L 94 0 L 94 88 Q 50 104 6 88 Z'
export const PET_LASH_PATH = 'M 10 84 Q 50 96 90 84 Q 50 118 10 84 Z'
export const PET_LID_BLUR = 1.4

/** Darken a sampled skin tone for the lid's bottom shading gradient. */
export function shadedTone(hex: string, amount = 0.14): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return hex
  const value = Number.parseInt(match[1]!, 16)
  const channel = (shift: number) =>
    Math.max(0, Math.round(((value >> shift) & 0xff) * (1 - amount)))
      .toString(16)
      .padStart(2, '0')
  return `#${channel(16)}${channel(8)}${channel(0)}`
}

export function eyeLidStyle(eye: PetEyeRect): CSSProperties {
  const width = eye.rx * 2 * LID_WIDTH_SCALE
  const top = eye.cy - eye.ry * LID_ABOVE
  const height = eye.ry * (LID_ABOVE + LID_BELOW)
  return {
    left: `${((eye.cx - width / 2) / PET_SPRITE_WIDTH) * 100}%`,
    top: `${((top / PET_SPRITE_HEIGHT) * 100).toFixed(3)}%`,
    width: `${((width / PET_SPRITE_WIDTH) * 100).toFixed(3)}%`,
    height: `${((height / PET_SPRITE_HEIGHT) * 100).toFixed(3)}%`
  }
}

/**
 * Keyframes for one blink. A real blink snaps shut, rests closed for a beat, then
 * reopens a touch slower — a three-phase curve instead of the old symmetric dip,
 * which read as the whole face squishing. The lid element carries its own lash
 * line and edge shading, so the entire closing edge rides down together like a
 * real eyelid rather than a patch scaling over the eye.
 */
export const BLINK_FRAMES: Keyframe[] = [
  { transform: 'scaleY(0)', easing: 'cubic-bezier(0.5, 0, 0.9, 0.4)' },
  { transform: 'scaleY(1)', offset: 0.38, easing: 'linear' },
  { transform: 'scaleY(1)', offset: 0.54, easing: 'cubic-bezier(0.2, 0.4, 0.35, 1)' },
  { transform: 'scaleY(0)' }
]
export const BLINK_DURATION_MS = 240

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('sprite failed to load'))
    image.src = url
  })
}

/**
 * Average skin tone in a ring just outside one eye. Sampling beats a hard-coded colour:
 * the character art can change without the lid turning into a visible patch.
 */
export async function sampleSkinTone(url: string, eye: PetEyeRect): Promise<string> {
  try {
    const image = await loadImage(url)
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    if (!context) return '#f6dfe6'
    context.drawImage(image, 0, 0)
    const left = Math.max(0, Math.round(eye.cx - eye.rx * 2))
    const top = Math.max(0, Math.round(eye.cy - eye.ry * 2))
    const width = Math.min(canvas.width - left, Math.round(eye.rx * 4))
    const height = Math.min(canvas.height - top, Math.round(eye.ry * 4))
    if (width <= 2 || height <= 2) return '#f6dfe6'
    const { data } = context.getImageData(left, top, width, height)
    let red = 0
    let green = 0
    let blue = 0
    let weight = 0
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4
        if (data[offset + 3]! < 200) continue
        const dx = (x - width / 2) / (eye.rx * 2)
        const dy = (y - height / 2) / (eye.ry * 2)
        const distance = Math.sqrt(dx * dx + dy * dy)
        // Only the ring outside the eye; the eye itself would darken the tone.
        if (distance < 0.85 || distance > 1.45) continue
        const luminance = (data[offset]! + data[offset + 1]! + data[offset + 2]!) / 3
        if (luminance < 140) continue
        red += data[offset]!
        green += data[offset + 1]!
        blue += data[offset + 2]!
        weight += 1
      }
    }
    if (weight === 0) return '#f6dfe6'
    const hex = (value: number) =>
      Math.round(value / weight)
        .toString(16)
        .padStart(2, '0')
    return `#${hex(red)}${hex(green)}${hex(blue)}`
  } catch {
    return '#f6dfe6'
  }
}
