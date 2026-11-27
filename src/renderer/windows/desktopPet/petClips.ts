/**
 * Desktop pet frame-animation catalog.
 *
 * Each clip is one horizontal sprite sheet (frameWidth x N wide, frameHeight tall).
 * The metadata is a plain static import; the sheets themselves go through a non-eager
 * glob so a clip nobody plays is never decoded — the full set is ~11 MB once every
 * batch lands, which is too much to pay on window open.
 */

import videoCatalog from '../../assets/images/desktopPet/clips-video.json'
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

/**
 * A video clip replaces its sprite-sheet sibling of the same id when the webm has
 * been delivered. The metadata comes from clips-video.json; the files themselves go
 * through non-eager globs so an undelivered batch costs nothing.
 */
export interface PetVideoClip {
  id: string
  name: string
  /** Path under assets/images/desktopPet, e.g. clips-video/walk/walk.webm. */
  file: string
  /** Optional first-frame PNG, used as poster and loading placeholder. */
  poster?: string
  video: true
  loop: boolean
  fps: number
  durationSec: number
  exitHoldMs?: number
}

interface VideoCatalogFile {
  version: number
  clips: PetVideoClip[]
}

const VIDEO_CATALOG = videoCatalog as VideoCatalogFile

const videoModules = import.meta.glob('../../assets/images/desktopPet/clips-video/*/*.webm', {
  eager: false,
  import: 'default'
}) as Record<string, () => Promise<string>>

const posterModules = import.meta.glob('../../assets/images/desktopPet/clips-video/*/*@f0.png', {
  eager: false,
  import: 'default'
}) as Record<string, () => Promise<string>>

/** Video clips whose webm actually exists; missing files are ignored at catalog load. */
export const PET_VIDEO_CLIPS: Record<string, PetVideoClip> = (() => {
  const out: Record<string, PetVideoClip> = {}
  for (const clip of VIDEO_CATALOG.clips) {
    if (!clip.video) continue
    const key = `../../assets/images/desktopPet/${clip.file}`
    if (key in videoModules) out[clip.id] = clip
  }
  return out
})()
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
  return !!id && (id in PET_CLIPS || id in PET_VIDEO_CLIPS)
}

/**
 * Which backend should draw this clip: a delivered video wins over the sprite sheet
 * of the same id, so batches upgrade one clip at a time without touching the state
 * machine. null means the clip has no playable source at all.
 */
export function clipSource(id: string): 'video' | 'frames' | null {
  if (id in PET_VIDEO_CLIPS) return 'video'
  if (id in PET_CLIPS) return 'frames'
  return null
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

export interface PetVideoSource {
  video: string
  poster?: string
}

const videoSourceCache = new Map<string, PetVideoSource>()
const pendingVideos = new Map<string, Promise<PetVideoSource | null>>()

/**
 * Resolve a video clip to playable URLs, at most once per session. Resolves null
 * when the clip is unknown or its file was removed after the catalog was built.
 */
export function loadVideoSource(id: string): Promise<PetVideoSource | null> {
  const cached = videoSourceCache.get(id)
  if (cached) return Promise.resolve(cached)
  const inflight = pendingVideos.get(id)
  if (inflight) return inflight

  const clip = PET_VIDEO_CLIPS[id]
  const loader = clip ? videoModules[`../../assets/images/desktopPet/${clip.file}`] : undefined
  if (!loader) return Promise.resolve(null)
  const posterKey = clip.poster ? `../../assets/images/desktopPet/${clip.poster}` : undefined
  const posterLoader = posterKey ? posterModules[posterKey] : undefined

  const load = loader()
    .then(async (url) => {
      const source: PetVideoSource = { video: url }
      if (posterLoader) {
        try {
          source.poster = await posterLoader()
        } catch {
          // The poster is decoration; a missing one must not kill the clip.
        }
      }
      videoSourceCache.set(id, source)
      return source
    })
    .catch(() => null)
    .finally(() => pendingVideos.delete(id))
  pendingVideos.set(id, load)
  return load
}
/** Warm the sheets a state machine is about to need, without waiting for it. */
export function preloadClips(ids: string[]): void {
  for (const id of ids) {
    if (id in PET_VIDEO_CLIPS) void loadVideoSource(id)
    else void loadClipImage(id)
  }
}

/** True once the sheet is decoded and the clip can be drawn synchronously. */
export function isClipLoaded(id: string): boolean {
  return imageCache.has(id) || videoSourceCache.has(id)
}
