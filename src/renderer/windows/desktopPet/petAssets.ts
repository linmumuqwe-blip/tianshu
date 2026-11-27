/**
 * Desktop pet art catalog.
 *
 * Pet sprites and meme stickers ship as ordinary renderer assets; the globs below
 * resolve to asset URLs at build time, so no image bytes are inlined into the bundle
 * and a pet that is never selected still costs only a string.
 */

// JSON import lives up here so the catalog is a plain static import, not top-level await.
import memeCatalog from '../../assets/images/desktopPet/memes.json'

export type PetLineKey = 'sleepStart' | 'sleepEnd' | 'sleepRefuse' | 'click' | 'busy' | 'done' | 'error'

export interface PetManifest {
  id: string
  name: string
  nameEn?: string
  description?: string
  /** Fed straight into the model system prompt as the pet personality. */
  persona?: string
  lines?: Partial<Record<PetLineKey, string[]>>
}

export interface PetSprites {
  pet: string
  sleep: string
  drag: string
}

export interface MemeEntry {
  id: string
  name: string
  /** What the picture shows — the model reads this to choose a sticker. */
  desc: string
  tags: string[]
  weight: number
}

const spriteModules = import.meta.glob('../../assets/images/desktopPet/pets/*/*.png', {
  eager: true,
  import: 'default'
}) as Record<string, string>

const manifestModules = import.meta.glob('../../assets/images/desktopPet/pets/*/manifest.json', {
  eager: true,
  import: 'default'
}) as Record<string, PetManifest>

const memeModules = import.meta.glob('../../assets/images/desktopPet/memes/*.png', {
  eager: true,
  import: 'default'
}) as Record<string, string>

function idOf(filePath: string): string | null {
  return /pets\/([^/]+)/.exec(filePath)?.[1] ?? null
}

export const PET_SPRITES: Record<string, PetSprites> = (() => {
  const out: Record<string, PetSprites> = {}
  for (const [filePath, url] of Object.entries(spriteModules)) {
    const id = idOf(filePath)
    if (!id) continue
    const kind = /(pet|sleep|drag)\.png$/.exec(filePath)?.[1] as keyof PetSprites | undefined
    if (!kind) continue
    out[id] ??= { pet: url, sleep: url, drag: url }
    out[id][kind] = url
  }
  return out
})()

export const PET_MANIFESTS: Record<string, PetManifest> = (() => {
  const out: Record<string, PetManifest> = {}
  for (const [filePath, manifest] of Object.entries(manifestModules)) {
    const id = idOf(filePath)
    if (id) out[id] = { ...manifest, id: manifest.id || id }
  }
  return out
})()

export const PET_IDS = Object.keys(PET_SPRITES)

export const MEMES = memeCatalog as MemeEntry[]

export const MEME_URLS: Record<string, string> = (() => {
  const out: Record<string, string> = {}
  for (const [filePath, url] of Object.entries(memeModules)) {
    const id = /memes\/([^/]+)\.png$/.exec(filePath)?.[1]
    if (id) out[id] = url
  }
  return out
})()

/** Prompt block that teaches the model which stickers exist. */
export function memePrompt(): string {
  const catalog = MEMES.map((meme) => `${meme.id}：${meme.desc}`).join('\n')
  return [
    '如果这句话适合配一张表情图，就在回复最后写上标记，格式严格为 [meme:表情id]，例如「好耶～[meme:happy]」。',
    '表情 id 只能取下面这些，不要自创：',
    catalog,
    '不需要配图时不要加任何标记。'
  ].join('\n')
}

/** Last resort when the model forgot the marker: keyword match against tags. */
export function pickMemeByText(text: string): string | null {
  const hit = MEMES.filter((meme) => meme.tags.some((tag) => tag && text.includes(tag)))
  if (hit.length === 0) return null
  const total = hit.reduce((sum, meme) => sum + Math.max(1, meme.weight), 0)
  let roll = Math.random() * total
  for (const meme of hit) {
    roll -= Math.max(1, meme.weight)
    if (roll <= 0) return meme.id
  }
  return hit[hit.length - 1].id
}
