/**
 * Desktop pet frame-animation catalog.
 *
 * Each clip is one horizontal sprite sheet (frameWidth x N wide, frameHeight tall).
 * The metadata is a plain static import; the sheets themselves go through a non-eager
 * glob so a clip nobody plays is never decoded — the full set is ~11 MB once every
 * batch lands, which is too much to pay on window open.
 */

import clipCatalog from '../../assets/images/desktopPet/clips.json'

export interface PetClip {
  id: string
  name: string
  /** Path under assets/images/desktopPet, e.g. clips/walk/walk@12fps.png. */
  file: string
  frames: number
  fps: number
  loop: boolean
  anchorX: number
  anchorY: number
  /** Held on the last frame after a one-shot clip ends, before the caller swaps back. */
  exitHoldMs?: number
  /** The prop is painted into the frames, so the emoji prop layer must stay hidden. */
  hasProp?: boolean
}

interface ClipCatalogFile {
  version: number
  frameWidth: number
  frameHeight: number
  clips: PetClip[]
}

const CATALOG = clipCatalog as ClipCatalogFile

export const CLIP_FRAME_WIDTH = CATALOG.frameWidth
export const CLIP_FRAME_HEIGHT = CATALOG.frameHeight

const sheetModules = import.meta.glob('../../assets/images/desktopPet/clips/*/*.png', {
  eager: false,
  import: 'default'
}) as Record<string, () => Promise<string>>

export const PET_CLIPS: Record<string, PetClip> = (() => {
  const out: Record<string, PetClip> = {}
  for (const clip of CATALOG.clips) out[clip.id] = clip
  return out
})()

export const PET_CLIP_IDS = Object.keys(PET_CLIPS)

/** Frame duration in milliseconds; guards against a hand-edited zero. */
export function clipFrameMs(clip: PetClip): number {
  return 1000 / Math.max(1, clip.fps)
}

export function hasPetClip(id: string | null | undefined): id is string {
  return !!id && id in PET_CLIPS
}

const imageCache = new Map<string, HTMLImageElement>()
const pendingLoads = new Map<string, Promise<HTMLImageElement | null>>()

function moduleKeyOf(clip: PetClip): string {
  return `../../assets/images/desktopPet/${clip.file}`
}

async function decode(url: string): Promise<HTMLImageElement | null> {
  const image = new Image()
  image.decoding = 'async'
  image.src = url
  try {
    await image.decode()
    return image
  } catch {
    // decode() rejects on some Chromium builds for perfectly good PNGs; fall back to onload.
    return await new Promise((resolve) => {
      image.onload = () => resolve(image)
      image.onerror = () => resolve(null)
    })
  }
}

/**
 * Decode a clip's sheet, at most once per session. Resolves null when the clip is
 * unknown or its file failed to decode, so callers can fall back to a static sprite.
 */
export function loadClipImage(id: string): Promise<HTMLImageElement | null> {
  const cached = imageCache.get(id)
  if (cached) return Promise.resolve(cached)
  const inflight = pendingLoads.get(id)
  if (inflight) return inflight

  const clip = PET_CLIPS[id]
  const loader = clip ? sheetModules[moduleKeyOf(clip)] : undefined
  if (!loader) return Promise.resolve(null)

  const load = loader()
    .then((url) => decode(url))
    .then((image) => {
      if (image) imageCache.set(id, image)
      return image
    })
    .catch(() => null)
    .finally(() => pendingLoads.delete(id))
  pendingLoads.set(id, load)
  return load
}

/** Warm the sheets a state machine is about to need, without waiting for it. */
export function preloadClips(ids: string[]): void {
  for (const id of ids) void loadClipImage(id)
}

/** True once the sheet is decoded and the clip can be drawn synchronously. */
export function isClipLoaded(id: string): boolean {
  return imageCache.has(id)
}
