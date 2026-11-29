import type { ModelMessage } from 'ai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { usePreference } from '@data/hooks/usePreference'
import petImage from '@renderer/assets/images/desktopPet/pet.png'
import { ipcApi, useIpcOn } from '@renderer/ipc'
import { getErrorMessage } from '@renderer/utils/error'
import { readDefaultModel } from '@renderer/utils/model'
import { isUniqueModelId, type UniqueModelId } from '@shared/data/types/model'
import type { VoiceErrorReason } from '@shared/ipc/errors/voice'
import type { PetWalletBalance, PetWalletSourceView } from '@shared/ipc/schemas/desktopPet'

import { BaifanLayer } from './BaifanLayer'
import { DEFAULT_EDGE_VOICE, isEdgeVoiceId, synthesizeEdgeSpeech } from './edgeTts'
import type { PetAction } from './petActions'
import { CLICK_ACTION_IDS, FIDGET_ACTION_IDS, getPetAction, pickAutonomousAction } from './petActions'
import type { PetLineKey } from './petAssets'
import { MEMES, MEME_URLS, PET_MANIFESTS, PET_SPRITES, memePrompt, pickMemeByText } from './petAssets'
import type { BaifanRiceKind } from './petBaifan'
import { clipSource, hasPetClip, preloadClips } from './petClips'
import PetMemes from './PetMemes'
import type { PetMenuLeaf, PetMenuNode } from './petMenu'
import { buildPetMenuTree, isPetMenuBranch, resolvePetMenuPath } from './petMenu'
import PetMenu from './PetMenuList'
import PetTodoPanel from './PetTodo'
import { usePetClip } from './usePetClip'
import { usePetMotion } from './usePetMotion'
import { usePetVideo } from './usePetVideo'

/** Coarse activity state the sprite can express. */
type PetStatus = 'idle' | 'busy' | 'done' | 'error'

interface Bubble {
  text: string
  kind: 'info' | 'done' | 'error'
}

/** How long a terminal state is held before the pet returns to idle. */
const STATE_HOLD_MS: Record<'done' | 'error', number> = {
  done: 3000,
  error: 4000
}

/** Pointer travel (screen px) before a press is treated as a drag, not a click. */
const DRAG_THRESHOLD = 4

/** Resolution of the alpha mask uploaded to the main process (cells, not pixels). */
const HIT_MASK_COLS = 64
const HIT_MASK_ROWS = 64
/** Alpha above this counts as "solid" for hit-testing. */
const HIT_MASK_ALPHA = 8
/** The mask is re-pushed on this cadence so a message lost at startup cannot stick. */
const HIT_MASK_RESEND_MS = 5_000

/** Longest whisper line kept; a runaway model answer should not fill the bubble. */
const WHISPER_MAX_CHARS = 60
/** A whisper line stays on screen this long. */
const WHISPER_HOLD_MS = 7000
/** A meme sticker stays pinned next to the pet this long. */
const MEME_HOLD_MS = 6500

/**
 * Task progress is spoken at a readable pace, not on every event: the bubble follows
 * each tick, the voice only when the percentage crossed a step *and* enough time has
 * passed. Without both gates a slower task would read numbers nonstop.
 */
const PROGRESS_SPEAK_GAP_MS = 6_000
const PROGRESS_SPEAK_STEP = 10

/** A fetched weather answer is reused this long before asking again. */
const WEATHER_CACHE_MS = 10 * 60_000
/** Longest text handed to the speech synthesizer; a chat reply can be long. */
const TTS_MAX_CHARS = 300

/** A click waits this long for a possible second click before it opens the chat. */
const CLICK_DELAY_MS = 220
/** Idle loops rotate through these variants so a long idle is not one breath forever. */
const IDLE_CLIP_IDS = ['idle_a', 'idle_b', 'idle_c'] as const
/** Long untouched idles still rotate: check this often, swap with some chance. */
const IDLE_ROTATE_CHECK_MS = 90_000
const IDLE_ROTATE_CHANCE = 0.35
/** Pause between two spontaneous fidgets, randomized inside this range. */
const IDLE_ACTION_MIN_MS = 25_000
const IDLE_ACTION_MAX_MS = 55_000
/** Odds that a self-directed moment becomes a walk instead of an activity. */
const AUTONOMY_WALK_CHANCE = 0.45
/** Both cursor games are rate limited, or the pet would scurry around nonstop. */
const HIDE_AND_SEEK_COOLDOWN_MS = 25_000
const CHASE_COOLDOWN_MS = 18_000
/** A pet that was sneaked up on darts away this long after it flinches. */
const DASH_DELAY_MS = 320
/** Throws at least this hard make the pet dizzy when the landing settles. */
const DIZZY_MIN_SPEED = 900

/** Screen corners the pet can be glued to. */
const CORNERS = ['top_left', 'top_right', 'bottom_left', 'bottom_right'] as const
type Corner = (typeof CORNERS)[number]

function isCorner(value: unknown): value is Corner {
  return typeof value === 'string' && (CORNERS as readonly string[]).includes(value)
}

/**
 * Actions offered by the menu's "perform" page. They are the heavy, legible ones —
 * spinning, clapping, writing, eating — because a menu pick should visibly do
 * something, unlike the subtle micro-gestures the pet uses on its own.
 */

/** How long a shown balance stays fresh before the wallet page re-queries it. */
const WALLET_STALE_MS = 5 * 60_000

/**
 * Failure reasons, written out one by one: the i18n unused-key check reads literal
 * dotted keys from the source, so a template-built key would look unused.
 */
const WALLET_ERROR_KEYS: Record<string, string> = {
  no_key: 'pet.wallet.error.no_key',
  network: 'pet.wallet.error.network',
  http: 'pet.wallet.error.http',
  path: 'pet.wallet.error.path',
  value: 'pet.wallet.error.value',
  unknown: 'pet.wallet.error.unknown'
}

/**
 * One row on the wallet page that comes from Settings → Model Providers: the key is
 * the one already configured there, so the pet shows these without any extra setup.
 */
interface ProviderBalanceRow {
  providerId: string
  providerName: string
  supported: boolean
  unavailable: boolean
  consoleUrl: string
  currency: string
  unit: 'amount' | 'token'
  balance: PetWalletBalance | null
}

/** Prompts written for the model follow the UI language, not the build language. */
function prefersChinese(language: string | undefined): boolean {
  return (language ?? 'zh').toLowerCase().startsWith('zh')
}

/**
 * Fixed-date holidays only: lunar dates move every year, and a wrong "today is Spring
 * Festival" is worse than saying nothing.
 */
const HOLIDAYS: Record<string, { zh: string; en: string }> = {
  '1-1': { zh: '元旦', en: "New Year's Day" },
  '2-14': { zh: '情人节', en: "Valentine's Day" },
  '3-8': { zh: '妇女节', en: "International Women's Day" },
  '5-1': { zh: '劳动节', en: 'Labour Day' },
  '6-1': { zh: '儿童节', en: "Children's Day" },
  '9-10': { zh: '教师节', en: "Teachers' Day" },
  '10-1': { zh: '国庆节', en: 'National Day' },
  '12-24': { zh: '平安夜', en: 'Christmas Eve' },
  '12-25': { zh: '圣诞节', en: 'Christmas Day' }
}

/** Longest error text a bubble shows; a raw stack message would fill the sprite. */
const ERROR_MAX_CHARS = 80

/**
 * One audible line: the server session that owns it, the lease attempt the service
 * handed out, and the element playing the wav. The command revision moves whenever the
 * service commands this owner, so it travels with the run instead of being captured.
 */
interface PetSpeechRun {
  sessionId: string
  outputId: string
  attemptId: number
  commandRevision: number
  audio: HTMLAudioElement
}

/**
 * Report what the speaker actually did. The voice service hands out exactly one
 * playback lease and holds it until its owner confirms: without `playing` it assumes
 * the line never started and fails the attempt after PLAYBACK_CONFIRMATION_TIMEOUT_MS,
 * and without a terminal report the lease is never returned, so every later line
 * answers busy and the pet stays mute for the rest of the session.
 */
function reportSpeech(
  run: PetSpeechRun,
  phase: 'playing' | 'paused' | 'ended' | 'completed' | 'stopped' | 'failed',
  reason?: VoiceErrorReason
): Promise<unknown> {
  return ipcApi
    .request('ai.voice.playback.report', {
      sessionId: run.sessionId,
      attemptId: run.attemptId,
      commandRevision: run.commandRevision,
      phase,
      ...(reason ? { reason } : {})
    })
    .catch(() => undefined)
}

/**
 * Tell the voice service that one synthesized line is finished with. Both calls are
 * best-effort: a closed session or a released output must not surface as an error.
 */
function releaseSpeech(session: { sessionId: string; outputId: string | null }): void {
  if (session.outputId) {
    void ipcApi
      .request('ai.voice.output.release', { sessionId: session.sessionId, outputId: session.outputId })
      .catch(() => undefined)
  }
  void ipcApi.request('ai.voice.session.discard', { sessionId: session.sessionId }).catch(() => undefined)
}

/**
 * Desktop pet sprite.
 *
 * The transparent PNG is animated with CSS and its mood follows the trace console's
 * progress stream. It also occasionally whispers one short line generated by the
 * current model, falls asleep when nothing happens for a while, and can be thrown
 * around the desktop (momentum + gravity are integrated in the MAIN process).
 *
 * Click-through is decided in the MAIN process: this renderer uploads a coarse alpha
 * mask of the drawn sprite (see sendHitMask) and the service polls the cursor against
 * it, toggling setIgnoreMouseEvents. We deliberately do not use
 * `setIgnoreMouseEvents(true, { forward: true })` — mousemove is not forwarded to
 * the renderer on Windows, so the window would stay click-through forever.
 *
 * Dragging is renderer-driven via IPC because a CSS `-webkit-app-region: drag` strip
 * would conflict with the passthrough toggling.
 */
const DesktopPet: React.FC = () => {
  const { t, i18n } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  /**
   * Branch ids from the root down, so the menu can walk back out of the action and
   * display-position branches instead of stacking fly-out panels in a 560px window.
   */
  const [menuPath, setMenuPath] = useState<string[]>([])
  /** A page that replaces the tree entirely: the wallet list, the to-do list, stickers. */
  const [menuPanel, setMenuPanel] = useState<'wallet' | 'todo' | 'memes' | null>(null)
  /** Balance sources for the wallet page; refreshed when that page opens. */
  const [walletSources, setWalletSources] = useState<PetWalletSourceView[]>([])
  /** Balances read from the keys already configured under Settings → Model Providers. */
  const [providerBalances, setProviderBalances] = useState<ProviderBalanceRow[]>([])
  const [walletBusy, setWalletBusy] = useState(false)
  /** Guards a second refresh when the menu is reopened before the first one lands. */
  const walletBusyRef = useRef(false)
  const [bounce, setBounce] = useState(false)
  const [status, setStatus] = useState<PetStatus>('idle')
  const [sleeping, setSleeping] = useState(false)
  const [bubble, setBubble] = useState<Bubble | null>(null)
  /** Action currently playing, plus the prop it holds; both clear themselves. */
  /** Meme sticker currently pinned next to the pet. */
  const [meme, setMeme] = useState<string | null>(null)
  /** Prop showing what the pet is currently busy with (rice bowl, book, diary...). */
  const [activityProp, setActivityProp] = useState<string | null>(null)
  /** Walking gait, mirrored to the main process window movement. */
  const [walking, setWalking] = useState(false)
  const [walkDir, setWalkDir] = useState<'left' | 'right'>('right')
  const [chatOpen, setChatOpen] = useState(false)
  const [chatInput, setChatInput] = useState('')
  const [chatBusy, setChatBusy] = useState(false)
  /** Pointer is down on the pet: the drag clip plays while it is held. */
  const [dragging, setDragging] = useState(false)
  /** One-shot clip currently overriding the state loop (hop, dizzy...); clears itself. */
  const [actionClip, setActionClip] = useState<string | null>(null)
  /** 「吃白饭」舞台正在演出：主进程此时把窗口拉成屏幕底部的横条。 */
  const [baifanOn, setBaifanOn] = useState(false)
  const baifanOnRef = useRef(false)
  /** 宠物舞台节点；舞台游戏把横向位移直接写在它的 transform 上。 */
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [sleepEnabled] = usePreference('feature.desktop_pet.sleep_enabled')
  const [sleepIdleMinutes] = usePreference('feature.desktop_pet.sleep_idle_minutes')
  const [whisperEnabled] = usePreference('feature.desktop_pet.whisper_enabled')
  const [whisperIntervalMinutes] = usePreference('feature.desktop_pet.whisper_interval_minutes')
  const [whisperPrompt] = usePreference('feature.desktop_pet.whisper_prompt')
  const [chatModelId] = usePreference('feature.desktop_pet.chat_model_id')
  const [chatMemoryRounds] = usePreference('feature.desktop_pet.chat_memory_rounds')
  const [clickSound] = usePreference('feature.desktop_pet.click_sound')
  const [notifyEnabled] = usePreference('feature.desktop_pet.notify_enabled')
  const [ttsEnabled] = usePreference('feature.desktop_pet.tts_enabled')
  const [weatherCity] = usePreference('feature.desktop_pet.weather_city')
  const [whisperModelId] = usePreference('feature.desktop_pet.whisper_model_id')
  const [speakWhispers] = usePreference('feature.desktop_pet.speak_whispers')
  const [speakReplies] = usePreference('feature.desktop_pet.speak_replies')
  const [ttsVolume] = usePreference('feature.desktop_pet.tts_volume')
  /** `edge` = online neural voices; anything else keeps the in-app voice session. */
  const [voiceEngine] = usePreference('feature.desktop_pet.voice_engine')
  const [edgeVoiceId] = usePreference('feature.desktop_pet.voice_id')
  const [bubbleFontSize] = usePreference('feature.desktop_pet.bubble_font_size')
  const [sleepTalkEnabled] = usePreference('feature.desktop_pet.sleep_talk_enabled')
  const [sleepTalkIntervalMinutes] = usePreference('feature.desktop_pet.sleep_talk_interval_minutes')
  const [cornerPosition, setCornerPosition] = usePreference('feature.desktop_pet.corner_position')
  const [idleActions] = usePreference('feature.desktop_pet.idle_actions')
  const [petName] = usePreference('feature.desktop_pet.pet_name')
  const [fontFamily] = usePreference('feature.desktop_pet.font_family')
  const [fontFollowScale] = usePreference('feature.desktop_pet.font_follow_scale')
  const [chatAnimation] = usePreference('feature.desktop_pet.chat_animation_enabled')
  const [speakStatusEnabled] = usePreference('feature.desktop_pet.speak_status')
  const [workStatusEnabled] = usePreference('feature.desktop_pet.work_status_enabled')
  const [petId] = usePreference('feature.desktop_pet.pet_id')
  const [chatImageEnabled] = usePreference('feature.desktop_pet.chat_image_enabled')
  const [whisperImageEnabled] = usePreference('feature.desktop_pet.whisper_image_enabled')
  const [petScale] = usePreference('feature.desktop_pet.scale')
  const [autonomyEnabled] = usePreference('feature.desktop_pet.autonomy_enabled')
  const [autoWander] = usePreference('feature.desktop_pet.auto_wander')
  const [autonomyIntervalMinutes] = usePreference('feature.desktop_pet.autonomy_interval_minutes')
  const [interactiveEnabled] = usePreference('feature.desktop_pet.interactive_enabled')
  const [followMouse] = usePreference('feature.desktop_pet.follow_mouse')
  const [hideAndSeek] = usePreference('feature.desktop_pet.hide_and_seek')

  /**
   * Art comes from a folder per character (`pets/<id>/`), so switching the
   * character only swaps a few URLs: the persona, name and line sets travel with it
   * in the same manifest, which is what makes a different pet actually feel different.
   */
  const selectedPetId = typeof petId === 'string' && petId.trim() ? petId.trim() : 'whale'
  const petManifest = PET_MANIFESTS[selectedPetId]
  const petSprites = PET_SPRITES[selectedPetId]
  const spriteUrl = petSprites?.pet ?? petImage
  const sleepSpriteUrl = petSprites?.sleep ?? spriteUrl
  /** A line from the character manifest, with the i18n catalog as fallback. */
  const manifestLine = (key: PetLineKey): string | null => {
    const pool = petManifest?.lines?.[key]
    if (!pool || pool.length === 0) return null
    return pool[Math.floor(Math.random() * pool.length)] ?? null
  }

  /**
   * Personality used for whispers and chat. An explicit whisper prompt still wins,
   * then the selected character's own persona, then the generic shipped prompt.
   */
  const personaPrompt =
    typeof whisperPrompt === 'string' && whisperPrompt.trim()
      ? whisperPrompt.trim()
      : (petManifest?.persona ?? t('pet.chat.system_prompt'))
  /** The name shown to the model; an explicit pet name overrides the manifest. */
  const displayName = (typeof petName === 'string' && petName.trim()) || petManifest?.name || '天枢'

  /** Box that holds the sprite layers. Its rect is what the hit mask maps against, so
   * it has to stay the same element whether a clip or the static fallback is drawn. */
  const spriteBoxRef = useRef<HTMLDivElement>(null)
  const clipCanvasRef = useRef<HTMLCanvasElement>(null)
  /** The two stacked video layers a video clip crossfades between. */
  const videoBackRef = useRef<HTMLVideoElement>(null)
  const videoFrontRef = useRef<HTMLVideoElement>(null)
  /** Motion layers: the body carries hops, the squash layer carries the pose, and the
   * shadow shrinks as the pet leaves the floor. One animation owner per layer means no
   * two beats ever fight over the same transform. */
  const bodyRef = useRef<HTMLDivElement>(null)
  const squashRef = useRef<HTMLDivElement>(null)
  const shadowRef = useRef<HTMLDivElement>(null)
  const motion = usePetMotion({ body: bodyRef, squash: squashRef, shadow: shadowRef })
  /**
   * Frame animation. The paper-doll rig it replaces (petRig.ts / usePetRig.ts) is kept on
   * disk but no longer wired: once every action is a real clip, swinging a masked copy of
   * a limb is strictly worse than playing the frame the artist already drew.
   */
  const clip = usePetClip({ canvas: clipCanvasRef })
  const video = usePetVideo({ back: videoBackRef, front: videoFrontRef })
  // Destructure before wrapping: the hook objects are re-memoized whenever their
  // internal playback state flips, so depending on them here would re-create
  // playClip (and re-dispatch the effect below) on every ready/playing transition.
  const { play: playFrames, stop: stopFrames } = clip
  const { play: playVideo, stop: stopVideo } = video

  /**
   * One dispatch for both backends: a delivered video wins over the sprite sheet of
   * the same id, everything else keeps playing frames. The signature matches, so the
   * state machine below cannot tell — or care — which backend is drawing.
   */
  const playClip = useCallback(
    (id: string, onEnded?: () => void) => {
      if (clipSource(id) === 'video') {
        stopFrames()
        playVideo(id, onEnded)
      } else {
        stopVideo()
        playFrames(id, onEnded)
      }
    },
    [playFrames, playVideo, stopFrames, stopVideo]
  )

  /**
   * The loop the current state wants, in priority order. A missing clip (a batch that
   * has not been delivered yet) simply falls through to the next candidate, so batches
   * take effect one at a time instead of all at once.
   */
  // Idle breathes through idle_a/b/c; settle-back occasionally swaps the variant, so a
  // long idle is not the exact same twelve frames on repeat.
  const [idleClipId, setIdleClipId] = useState('idle_a')
  const idleClipRef = useRef(idleClipId)
  idleClipRef.current = idleClipId

  const baseClip = useMemo(() => {
    if (dragging && hasPetClip('drag')) return 'drag'
    if (sleeping && hasPetClip('sleep')) return 'sleep'
    if (walking && hasPetClip('walk')) return 'walk'
    if (status === 'busy' && hasPetClip('busy')) return 'busy'
    if ((status === 'done' || status === 'error') && hasPetClip(status)) return status
    // A delivered video idle owns the resting loop: a 10s performance beats the
    // twelve-frame breath, so it outranks the PNG variants whenever it exists.
    if (hasPetClip('idle_main')) return 'idle_main'
    if (hasPetClip(idleClipId)) return idleClipId
    return hasPetClip('idle_a') ? 'idle_a' : null
  }, [dragging, sleeping, walking, status, idleClipId])

  // The canvas plays exactly one clip at a time. A one-shot action wins until it reports
  // completion, then the state machine takes the canvas back — otherwise a hop would be
  // cut off the moment the mood returned to idle.
  // `clip.play` is stable, so this effect only fires on a real state change and never
  // restarts the idle loop just because the hook returned a fresh object.
  useEffect(() => {
    if (actionClip) {
      playClip(actionClip, () => setActionClip(null))
      return
    }
    if (baseClip) playClip(baseClip)
  }, [actionClip, baseClip, playClip])

  // Swap the idle variant only when the pet actually settles into idle — switching
  // mid-breath would read as a glitch, and re-rolling per render would thrash.
  useEffect(() => {
    if (status !== 'idle' || dragging || sleeping || walking) return
    const available = IDLE_CLIP_IDS.filter((id) => hasPetClip(id))
    if (available.length < 2 || Math.random() < 0.55) return
    const others = available.filter((id) => id !== idleClipRef.current)
    if (!others.length) return
    setIdleClipId(others[Math.floor(Math.random() * others.length)])
    // Reads the current variant through a ref on purpose: a dep here would re-roll.
  }, [status, dragging, sleeping, walking])

  // A pet left alone for minutes still gets to change its idle pose: while fully
  // quiet, occasionally swap the variant. All three clips share frame 0's pose, so
  // the swap reads as a seamless fidget rather than a cut.
  useEffect(() => {
    if (status !== 'idle') return
    const timer = window.setInterval(() => {
      if (dragging || sleeping || walking) return
      if (Math.random() >= IDLE_ROTATE_CHANCE) return
      const available = IDLE_CLIP_IDS.filter((id) => hasPetClip(id))
      const others = available.filter((id) => id !== idleClipRef.current)
      if (!others.length) return
      setIdleClipId(others[Math.floor(Math.random() * others.length)])
    }, IDLE_ROTATE_CHECK_MS)
    return () => window.clearInterval(timer)
  }, [status, dragging, sleeping, walking])

  // Warm the sheets the state machine can reach within a second of opening, so the first
  // switch (walk, sleep, drag) does not show the static fallback for a frame.
  useEffect(() => {
    preloadClips([
      'idle_main',
      'idle_a',
      'idle_b',
      'idle_c',
      'walk',
      'sleep',
      'drag',
      'busy',
      'done',
      'error',
      'hop',
      'wave',
      'tilt',
      'peek',
      'squish',
      'greet',
      'surprise'
    ])
  }, [])
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const maskRef = useRef<{ data: Uint8ClampedArray; w: number; h: number } | null>(null)
  const inputLockRef = useRef(false)
  const dragRef = useRef({ active: false, moved: false, startX: 0, startY: 0 })
  const bounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const bubbleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Operations currently in flight. The pet stays busy while this is non-empty. */
  const activeOps = useRef(new Set<string>())
  /** Mirrors of async state, used from timers that outlive a render. */
  const sleepingRef = useRef(false)
  const statusRef = useRef<PetStatus>('idle')
  const chatOpenRef = useRef(false)
  const menuOpenRef = useRef(false)
  const whisperBusyRef = useRef(false)
  /** Web Audio context for the synthesized click; created lazily on first use. */
  const audioCtxRef = useRef<AudioContext | null>(null)
  /** Currently playing TTS element, so a new line can cut the previous one. */
  const speechAudioRef = useRef<HTMLAudioElement | null>(null)
  /** Edge speech plays outside the voice session, so it keeps its own element. */
  const edgeAudioRef = useRef<HTMLAudioElement | null>(null)
  /** Server-side session of the audible line; released when the line ends or is cut. */
  const speechSessionRef = useRef<{ sessionId: string; outputId: string | null } | null>(null)
  /** Playback lease of the audible line, so service commands can be answered. */
  const speechRunRef = useRef<PetSpeechRun | null>(null)
  /** Last spoken progress per running operation: when, and at which step. */
  const progressSpeechRef = useRef<Record<string, { at: number; step: number; stage?: string | null }>>({})
  /** Pet chat memory, capped by feature.desktop_pet.chat_memory_rounds. */
  const historyRef = useRef<{ role: 'user' | 'assistant'; content: string }[]>([])
  const weatherRef = useRef<{ at: number; text: string } | null>(null)
  /** Last click blip, so a fast double-tap does not stack two sounds. */
  const lastClickAt = useRef(0)
  /** Pending "scurry away" run after the pet flinches at the cursor. */
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Rate limits for the two cursor games. */
  const lastHideAt = useRef(0)
  const lastChaseAt = useRef(0)
  /** Set while the pet is walking over to the cursor, so arriving can greet. */
  const chaseArrival = useRef(false)
  // Last proximity the service reported. Walking swallows edge events, so the value is
  // replayed when the pet is idle again instead of leaving it stranded across the screen.
  const cursorNearRef = useRef(true)
  const memeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Guards the scheduled fidget so it never stacks on top of work. */
  const idleActionTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activityTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Mirrors `walking` for timers that fire outside a render. */
  const walkingRef = useRef(false)

  useEffect(() => {
    statusRef.current = status
  }, [status])
  useEffect(() => {
    chatOpenRef.current = chatOpen
  }, [chatOpen])
  useEffect(() => {
    menuOpenRef.current = menuOpen
  }, [menuOpen])

  /**
   * Rasterise the sprite's alpha channel into a coarse grid covering the window and
   * hand it to the main process, which uses it for cursor hit-testing. Recomputed on
   * image load and on resize, because the grid is relative to the client area.
   */
  const sendHitMask = useCallback(() => {
    const box = spriteBoxRef.current
    const mask = maskRef.current
    const vw = window.innerWidth
    const vh = window.innerHeight
    if (!box || !mask || !vw || !vh) return
    const rect = box.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    // object-contain: map a client point into the drawn image rect.
    const scale = Math.min(rect.width / mask.w, rect.height / mask.h)
    const drawnW = mask.w * scale
    const drawnH = mask.h * scale
    const ox = rect.left + (rect.width - drawnW) / 2
    const oy = rect.top + (rect.height - drawnH) / 2

    const solid = new Uint8Array(HIT_MASK_COLS * HIT_MASK_ROWS)
    for (let row = 0; row < HIT_MASK_ROWS; row++) {
      for (let col = 0; col < HIT_MASK_COLS; col++) {
        // Sample a 3x3 lattice per cell so thin limbs and edges are not missed.
        let hit = false
        for (let sy = 0; sy < 3 && !hit; sy++) {
          for (let sx = 0; sx < 3 && !hit; sx++) {
            const cx = ((col + (sx + 1) / 4) / HIT_MASK_COLS) * vw
            const cy = ((row + (sy + 1) / 4) / HIT_MASK_ROWS) * vh
            const px = Math.floor(((cx - ox) / drawnW) * mask.w)
            const py = Math.floor(((cy - oy) / drawnH) * mask.h)
            if (px < 0 || py < 0 || px >= mask.w || py >= mask.h) continue
            if (mask.data[(py * mask.w + px) * 4 + 3] > HIT_MASK_ALPHA) hit = true
          }
        }
        if (hit) solid[row * HIT_MASK_COLS + col] = 1
      }
    }

    // Dilate by one cell: the grid is coarse relative to the sprite outline, and a
    // silhouette that is one cell off would make the edges impossible to grab.
    const cells = new Uint8Array(solid.length)
    for (let row = 0; row < HIT_MASK_ROWS; row++) {
      for (let col = 0; col < HIT_MASK_COLS; col++) {
        if (!solid[row * HIT_MASK_COLS + col]) continue
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const r = row + dy
            const c = col + dx
            if (r < 0 || c < 0 || r >= HIT_MASK_ROWS || c >= HIT_MASK_COLS) continue
            cells[r * HIT_MASK_COLS + c] = 1
          }
        }
      }
    }

    let binary = ''
    const CHUNK = 0x8000
    for (let i = 0; i < cells.length; i += CHUNK) {
      binary += String.fromCharCode(...cells.subarray(i, i + CHUNK))
    }
    void ipcApi.request('desktop_pet.set_hit_mask', {
      cols: HIT_MASK_COLS,
      rows: HIT_MASK_ROWS,
      cells: btoa(binary)
    })
  }, [])

  // Load the sprite's alpha channel once for precise hover hit-testing.
  useEffect(() => {
    let resend: number | undefined
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(image, 0, 0)
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
      maskRef.current = { data, w: canvas.width, h: canvas.height }
      // Wait for the layout to settle so the image rect matches the final window size.
      requestAnimationFrame(() => sendHitMask())
      // The first push can land before the main process is ready to apply it, which
      // leaves the pet catching every desktop click. Re-push occasionally so a lost
      // startup message heals instead of leaving the window opaque to the desktop.
      resend = window.setInterval(() => sendHitMask(), HIT_MASK_RESEND_MS)
    }
    image.src = spriteUrl
    return () => {
      if (resend !== undefined) window.clearInterval(resend)
    }
  }, [sendHitMask, spriteUrl])

  // Window size can change with the scale preference; the mask is relative to it.
  useEffect(() => {
    const observer = new ResizeObserver(() => sendHitMask())
    observer.observe(document.documentElement)
    return () => observer.disconnect()
  }, [sendHitMask])

  useEffect(() => {
    return () => {
      if (bounceTimer.current) clearTimeout(bounceTimer.current)
      if (statusTimer.current) clearTimeout(statusTimer.current)
      if (bubbleTimer.current) clearTimeout(bubbleTimer.current)
      if (idleTimer.current) clearTimeout(idleTimer.current)
      if (clickTimer.current) clearTimeout(clickTimer.current)
      if (hideTimer.current) clearTimeout(hideTimer.current)
      if (memeTimer.current) clearTimeout(memeTimer.current)
      if (idleActionTimer.current) clearTimeout(idleActionTimer.current)
      if (activityTimer.current) clearTimeout(activityTimer.current)
      if (speechAudioRef.current) {
        speechAudioRef.current.pause()
        speechAudioRef.current = null
      }
      const speechSession = speechSessionRef.current
      speechSessionRef.current = null
      speechRunRef.current = null
      if (speechSession) releaseSpeech(speechSession)
      void audioCtxRef.current?.close().catch(() => undefined)
    }
  }, [])

  // ─── Bubble plumbing ─────────────────────────────────────────────────────

  const clearBubbleTimer = () => {
    if (bubbleTimer.current) {
      clearTimeout(bubbleTimer.current)
      bubbleTimer.current = null
    }
  }

  /** A short hop: the pet acknowledges a click, a new line or a finished task. */
  const playBounce = useCallback(() => {
    setBounce(true)
    if (bounceTimer.current) clearTimeout(bounceTimer.current)
    bounceTimer.current = setTimeout(() => setBounce(false), 420)
  }, [])

  /** Show a bubble; `holdMs` of 0 keeps it until the next one replaces it. */
  const showBubble = useCallback((text: string, kind: Bubble['kind'], holdMs = 0) => {
    setBubble({ text, kind })
    clearBubbleTimer()
    if (holdMs > 0) {
      bubbleTimer.current = setTimeout(() => setBubble(null), holdMs)
    }
  }, [])

  /** Pin one meme sticker next to the pet for `holdMs`; an unknown id shows nothing. */
  const showMeme = useCallback((id: string | null, holdMs = MEME_HOLD_MS) => {
    if (!id) return
    const url = MEME_URLS[id]
    if (!url) return
    if (memeTimer.current) clearTimeout(memeTimer.current)
    setMeme(url)
    memeTimer.current = setTimeout(() => setMeme(null), holdMs)
  }, [])

  /**
   * Pick one variant out of a line set. Catalogs are flat string→string maps, so a
   * set is stored as `"a|b|c"` in one value instead of a JSON array.
   */
  const pickLine = useCallback(
    (key: string): string | null => {
      const raw = t(key)
      if (!raw || raw === key) return null
      const variants = raw
        .split('|')
        .map((line) => line.trim())
        .filter(Boolean)
      if (variants.length === 0) return null
      return variants[Math.floor(Math.random() * variants.length)]
    },
    [t]
  )

  /** Soft "pet me" blip, synthesized here so no audio asset has to ship. */
  const playClick = useCallback(() => {
    if (!clickSound) return
    const now = Date.now()
    if (now - lastClickAt.current < 100) return
    lastClickAt.current = now
    try {
      audioCtxRef.current ??= new AudioContext()
      const ctx = audioCtxRef.current
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(880, ctx.currentTime)
      gain.gain.setValueAtTime(0.0001, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.1)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start()
      osc.stop(ctx.currentTime + 0.12)
    } catch {
      // Audio is optional: a blocked AudioContext must never break the pet.
    }
  }, [clickSound])

  /**
   * Play one action. A real clip always wins over a transform of the same picture, and
   * the two can never both drive the body; an id that has neither is simply ignored, so
   * batches of artwork can land one at a time without touching the call sites.
   */
  const playAction = useCallback(
    (id: string) => {
      // 舞台演出期间宠物归游戏管，闲置动作不该插进来抢动画。
      if (baifanOnRef.current) return
      if (hasPetClip(id)) {
        setActionClip(id)
        return
      }
      const action = getPetAction(id)
      if (action) void motion.play(action)
    },
    [motion]
  )

  /**
   * Run one self-directed activity: a line, a gesture and a prop held next to the
   * head. Nothing is persisted — the point is that the pet looks alive between
   * conversations, not that it keeps a diary the user can read.
   */
  const doActivity = useCallback(
    (action: PetAction) => {
      // The line and the prop live with the choreography, so adding an activity is one
      // entry in petActions.ts plus its translation, not another branch here.
      const line = action.line ? pickLine(`pet.act.${action.line}`) : null
      if (line) showBubble(line, 'info', action.holdMs)
      setActivityProp(action.prop ?? null)
      if (hasPetClip(action.id)) setActionClip(action.id)
      else void motion.play(action)
      if (activityTimer.current) clearTimeout(activityTimer.current)
      activityTimer.current = setTimeout(() => setActivityProp(null), action.holdMs)
    },
    [motion, pickLine, showBubble]
  )

  /** System toast for finished or failed work — the pet is often the only surface on screen. */
  const notify = useCallback(
    (type: 'success' | 'error', message: string) => {
      if (!notifyEnabled) return
      // Routed through the service, which knows whether the app window is in front and
      // stays quiet while the user is already looking at it (notify_when_focused).
      void ipcApi.request('desktop_pet.notify', { type, title: t('pet.notify.title'), message }).catch(() => undefined)
    },
    [notifyEnabled, t]
  )

  /**
   * Read a line aloud through the app's local TTS model. Speech is a nicety: a
   * missing model, a muted system or a failed synthesis leaves the pet silent.
   */
  const speak = useCallback(
    async (text: string, channel: 'whisper' | 'reply' | 'status') => {
      if (!ttsEnabled) return
      if (channel === 'whisper' && !speakWhispers) return
      if (channel === 'reply' && !speakReplies) return
      // Status lines have their own switch: wanting replies read out does not imply
      // wanting every finished task announced, and the other way round.
      if (channel === 'status' && !speakStatusEnabled) return
      // Speech is a summary, not a reading of the work: replies are full of code, stack
      // traces and file paths, and hearing those read out is worse than silence. Keep the
      // first readable sentence and drop anything code-shaped.
      const line = speechGist(text)
      if (!line) return

      // Edge speech is synthesized right here instead of through the voice session: the
      // service hands back WAV only and holds a lease until the renderer reports
      // playback progress, which a fire-and-forget mp3 does not fit. When the socket is
      // blocked or the service changed, fall through to the session below rather than
      // going silent.
      if (voiceEngine === 'edge') {
        const stale = speechSessionRef.current
        speechAudioRef.current?.pause()
        speechAudioRef.current = null
        speechSessionRef.current = null
        speechRunRef.current = null
        edgeAudioRef.current?.pause()
        edgeAudioRef.current = null
        if (stale) releaseSpeech(stale)
        try {
          const spoken = line.slice(0, TTS_MAX_CHARS)
          const bytes = await synthesizeEdgeSpeech(
            spoken,
            isEdgeVoiceId(edgeVoiceId) ? edgeVoiceId : DEFAULT_EDGE_VOICE
          )
          const blobUrl = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/mpeg' }))
          const audio = new Audio(blobUrl)
          const volume = Number(ttsVolume)
          audio.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.8
          const done = (): void => {
            if (edgeAudioRef.current !== audio) return
            edgeAudioRef.current = null
            URL.revokeObjectURL(blobUrl)
          }
          edgeAudioRef.current = audio
          audio.onended = done
          audio.onerror = done
          await audio.play()
          return
        } catch {
          // Offline or the endpoint refused: keep the previous voice for this line.
        }
      }

      // Only one line is ever audible. Cut the previous one and release its session
      // first: the voice service keeps every synthesized result until told otherwise.
      const previous = speechSessionRef.current
      speechAudioRef.current?.pause()
      speechAudioRef.current = null
      speechSessionRef.current = null
      if (previous) releaseSpeech(previous)

      const sessionId = crypto.randomUUID()
      let outputId: string | null = null
      try {
        const result = await ipcApi.request('ai.speech.generate', {
          sessionId,
          requestId: crypto.randomUUID(),
          text: line.slice(0, TTS_MAX_CHARS),
          preferenceResolution: true,
          preferStream: false,
          trigger: 'auto_read'
        })
        if (result.output.kind !== 'audio') {
          void ipcApi.request('ai.voice.session.discard', { sessionId }).catch(() => undefined)
          return
        }
        outputId = result.output.id
        const audio = new Audio(result.output.url)
        const volume = Number(ttsVolume)
        audio.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.8
        const released: string = result.output.id
        const session = { sessionId, outputId: released }
        const run: PetSpeechRun = {
          sessionId,
          outputId: released,
          attemptId: result.playback.attemptId,
          commandRevision: result.playback.commandRevision,
          audio
        }
        const release = () => {
          if (speechSessionRef.current !== session) return
          speechSessionRef.current = null
          speechAudioRef.current = null
          speechRunRef.current = null
          releaseSpeech(session)
        }
        /** Playback ended on its own: report, hand the output back, then close the run. */
        const finish = async () => {
          if (speechSessionRef.current !== session) return
          speechSessionRef.current = null
          speechAudioRef.current = null
          speechRunRef.current = null
          await reportSpeech(run, 'ended')
          await ipcApi.request('ai.voice.output.release', { sessionId, outputId: released }).catch(() => undefined)
          // `completed` is only accepted once the output is gone, so it has to follow
          // the release; together they return the lease to the service.
          await reportSpeech(run, 'completed')
          void ipcApi.request('ai.voice.session.discard', { sessionId }).catch(() => undefined)
        }
        speechAudioRef.current = audio
        speechSessionRef.current = session
        speechRunRef.current = run
        audio.onended = () => void finish()
        // A decode or playback failure has to close the session too; otherwise the
        // lease stays held and the pet goes silent for the rest of the day.
        audio.onerror = () => {
          void reportSpeech(run, 'failed', 'operation_failed').then(release)
        }
        await audio.play()
        void reportSpeech(run, 'playing')
      } catch {
        speechAudioRef.current = null
        speechSessionRef.current = null
        speechRunRef.current = null
        releaseSpeech({ sessionId, outputId })
      }
    },
    [edgeVoiceId, speakReplies, speakStatusEnabled, speakWhispers, ttsEnabled, ttsVolume, voiceEngine]
  )

  /**
   * Model the pet talks with. Whispers can have their own model; both fall back to the
   * chat model and finally to the app's default model, so "follow the conversation"
   * needs no explicit configuration.
   */
  const resolveModelId = useCallback(
    async (role: 'chat' | 'whisper' = 'chat'): Promise<UniqueModelId | undefined> => {
      const ordered = role === 'whisper' ? [whisperModelId, chatModelId] : [chatModelId]
      for (const candidate of ordered) {
        const value = typeof candidate === 'string' ? candidate.trim() : ''
        if (value && isUniqueModelId(value)) return value
      }
      const model = await readDefaultModel()
      return model?.id
    },
    [chatModelId, whisperModelId]
  )

  /**
   * One weather clause for the whisper prompt. An empty city asks the main process for
   * "wherever this machine is" (public-IP lookup), so the pet knows the weather out of
   * the box; null means the answer could not be resolved and the line omits it.
   */
  const weatherLine = useCallback(async (): Promise<string | null> => {
    const city = typeof weatherCity === 'string' ? weatherCity.trim() : ''
    const cached = weatherRef.current
    if (cached && Date.now() - cached.at < WEATHER_CACHE_MS) return cached.text
    try {
      const weather = await ipcApi.request('desktop_pet.weather', { city })
      const condition = t('pet.weather.' + weather.condition)
      const text = weather.city + ' ' + Math.round(weather.temperature) + '℃ ' + condition
      weatherRef.current = { at: Date.now(), text }
      return text
    } catch {
      // Offline or an unknown city: whisper without mentioning weather.
      return null
    }
  }, [t, weatherCity])

  /**
   * A short scene-setting clause for the model: date, weekday, time of day, working
   * day or weekend and the nearest holiday. The pet reads as present instead of
   * replaying a canned line at three in the morning.
   */
  const timeContext = useCallback((): string => {
    const now = new Date()
    const hour = now.getHours()
    const weekday = now.getDay()
    const month = now.getMonth() + 1
    const date = now.getDate()
    const weekend = weekday === 0 || weekday === 6
    const clock = `${String(hour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    const holiday = HOLIDAYS[`${month}-${date}`]

    // Follow the UI language: a Chinese weekday and holiday name pushes an English
    // persona into answering in Chinese, which then leaks into an English bubble.
    if (!prefersChinese(i18n.language)) {
      const phase =
        hour < 5
          ? 'late night'
          : hour < 9
            ? 'early morning'
            : hour < 12
              ? 'morning'
              : hour < 14
                ? 'noon'
                : hour < 18
                  ? 'afternoon'
                  : hour < 23
                    ? 'evening'
                    : 'late night'
      const weekdayName = now.toLocaleDateString(i18n.language || 'en-US', { weekday: 'long' })
      const parts = [`${month}/${date}`, weekdayName, `${phase} ${clock}`, weekend ? 'weekend' : 'weekday']
      if (holiday) parts.push(`today is ${holiday.en}`)
      return `It is now ${parts.join(', ')}.`
    }

    const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
    const phase =
      hour < 5
        ? '凌晨'
        : hour < 9
          ? '清晨'
          : hour < 12
            ? '上午'
            : hour < 14
              ? '中午'
              : hour < 18
                ? '下午'
                : hour < 23
                  ? '晚上'
                  : '深夜'
    const parts = [`${month} 月 ${date} 日`, weekdays[weekday], `${phase} ${clock}`, weekend ? '周末' : '工作日']
    if (holiday) parts.push(`今天是${holiday.zh}`)
    return `现在是 ${parts.join('，')}。`
  }, [i18n])

  /** Gestures the model may ask for when a chat reply calls for one. */
  const CHAT_GESTURES: { id: string; className: string; hint: string }[] = [
    { id: 'hop', className: 'pet-react-hop', hint: '高兴地跳一下' },
    { id: 'wave', className: 'pet-react-wave', hint: '挥手打招呼' },
    { id: 'tilt', className: 'pet-react-tilt', hint: '歪头疑惑' },
    { id: 'peek', className: 'pet-react-peek', hint: '探头偷看' },
    { id: 'squish', className: 'pet-react-squish', hint: '被夸得缩成一团' },
    { id: 'stretch', className: 'pet-react-stretch', hint: '伸个懒腰' },
    { id: 'sway', className: 'pet-react-sway', hint: '悠闲地晃来晃去' },
    { id: 'look', className: 'pet-react-look', hint: '东张西望' }
  ]

  /**
   * Play the gesture the model appended and strip the marker. Models do not always
   * copy `[act:hop]` faithfully, so `[hop]`, `[动作：hop]` and full-width colons are
   * accepted too — only the known gesture ids match, so normal brackets survive.
   */
  const takeGesture = useCallback(
    (
      reply: string
    ): {
      text: string
      gesture: string | null
      meme: string | null
    } => {
      const ids = CHAT_GESTURES.map((gesture) => gesture.id).join('|')
      const pattern = `\\[(?:(?:act|动作)\\s*[:：]\\s*)?(${ids})\\]`
      let gesture: string | null = null
      for (const match of reply.matchAll(new RegExp(pattern, 'gi'))) {
        const found = CHAT_GESTURES.find((item) => item.id === match[1].toLowerCase())
        if (found) gesture = found.className
      }

      // Sticker marker. Models rewrite it in all kinds of ways, so the same tolerant
      // shape is accepted ([meme:id] / [img:id] / [表情：id]) and only catalog ids match.
      const memeIds = MEMES.map((entry) => entry.id).join('|')
      const memePattern = memeIds
        ? new RegExp(`\\[(?:(?:meme|img|pic|表情|配图)\\s*[:：]\\s*)?(${memeIds})\\]`, 'gi')
        : null
      let meme: string | null = null
      if (memePattern) {
        for (const match of reply.matchAll(memePattern)) {
          meme = match[1].toLowerCase()
        }
      }

      let text = reply.replace(new RegExp(pattern, 'gi'), '')
      if (memePattern) text = text.replace(memePattern, '')
      text = text.replace(/[ \t]{2,}/g, ' ').trim()
      return { text, gesture, meme }
    },
    []
  )

  // ─── Sleep / wake ────────────────────────────────────────────────────────

  const goSleep = useCallback(() => {
    if (sleepingRef.current) return
    // A sleeping pet has to be planted: mid-stroll it would otherwise keep gliding
    // across the desktop with its eyes shut.
    void ipcApi.request('desktop_pet.stop_walk')
    sleepingRef.current = true
    setSleeping(true)
    setStatus('idle')
    if (idleTimer.current) {
      clearTimeout(idleTimer.current)
      idleTimer.current = null
    }
    showBubble(manifestLine('sleepStart') ?? pickLine('pet.sleep.start') ?? '好困……', 'info', 6000)
  }, [pickLine, showBubble])

  const wakeUp = useCallback(
    (spoken: boolean) => {
      if (!sleepingRef.current) return
      sleepingRef.current = false
      setSleeping(false)
      if (spoken) showBubble(manifestLine('sleepEnd') ?? pickLine('pet.sleep.end') ?? '唔……我醒了。', 'info', 5000)
    },
    [pickLine, showBubble]
  )

  /** Restart the inactivity countdown that eventually puts the pet to sleep. */
  const scheduleIdle = useCallback(() => {
    if (idleTimer.current) {
      clearTimeout(idleTimer.current)
      idleTimer.current = null
    }
    if (!sleepEnabled) return
    const minutes = Number(sleepIdleMinutes)
    if (!Number.isFinite(minutes) || minutes <= 0) return
    idleTimer.current = setTimeout(goSleep, Math.max(1, minutes) * 60_000)
  }, [goSleep, sleepEnabled, sleepIdleMinutes])

  useEffect(() => {
    scheduleIdle()
    return () => {
      if (idleTimer.current) {
        clearTimeout(idleTimer.current)
        idleTimer.current = null
      }
    }
  }, [scheduleIdle])

  /** User interaction: wakes a sleeping pet and restarts the countdown. */
  const noteActivity = useCallback(() => {
    if (sleepingRef.current) {
      wakeUp(true)
      scheduleIdle()
      return
    }
    scheduleIdle()
  }, [scheduleIdle, wakeUp])

  // ─── Whisper (periodic one-liner) ────────────────────────────────────────

  /**
   * Generate one short line and put it in the bubble.
   *
   * `auto` is the periodic whisper, `manual` is the menu entry and `sleepTalk` is the
   * dream mumble, which runs on its own schedule instead of the whisper interval.
   */
  const runWhisper = useCallback(
    async (mode: 'auto' | 'manual' | 'sleepTalk') => {
      const manual = mode === 'manual'
      if (mode === 'auto') {
        // While asleep, the sleep-talk timer owns the bubble: two schedules talking at
        // once is what makes a pet feel noisy.
        if (!whisperEnabled || sleepingRef.current) return
      }
      if (mode === 'sleepTalk') {
        if (!sleepTalkEnabled || !sleepingRef.current) return
      }
      if (whisperBusyRef.current || chatOpenRef.current || menuOpenRef.current) return
      if (statusRef.current !== 'idle') return
      // "说句话" while asleep is a real request: wake the pet instead of feeding the
      // menu command into the dream-talk path, which would answer with a mumble.
      if (manual && sleepingRef.current) {
        wakeUp(true)
        scheduleIdle()
      }
      whisperBusyRef.current = true
      const dreaming = mode === 'sleepTalk'
      try {
        const modelId = await resolveModelId('whisper')
        if (!modelId) {
          // No model is a normal state for a fresh profile. A pet that only shows
          // "cannot think of anything" reads as broken, so fall back to a canned line
          // and let the speaker say it: the voice service does not need a model.
          const canned = pickLine('pet.whisper.fallback') ?? t('pet.whisper.failed')
          showBubble(canned, 'info', WHISPER_HOLD_MS)
          void speak(canned, 'whisper')
          return
        }
        const weather = dreaming ? null : await weatherLine()
        const setting = weather ? `${timeContext()}当前天气：${weather}。` : timeContext()
        const system = dreaming
          ? `${personaPrompt}\n\n你的名字叫「${displayName}」。你此刻正在睡觉，说梦话。`
          : `${personaPrompt}\n\n你的名字叫「${displayName}」。${setting}`
        const wantSticker = whisperImageEnabled && !dreaming
        const prompt = dreaming
          ? '说一句梦话，20 字以内，只输出这句话本身。'
          : `说一句你现在想说的碎碎念，20 字以内，只输出这句话本身。${wantSticker ? `\n\n${memePrompt()}` : ''}`
        const { text } = await ipcApi.request('ai.text.generate', {
          uniqueModelId: modelId,
          reasoningEffort: 'none',
          system,
          prompt
        })
        const raw = (text ?? '').trim().replace(/^["'「]|["'」]$/g, '')
        const parsed = takeGesture(raw)
        const line = parsed.text.slice(0, WHISPER_MAX_CHARS)
        if (!line) return
        showBubble(line, 'info', WHISPER_HOLD_MS)
        if (!dreaming) {
          playBounce()
          if (whisperImageEnabled) showMeme(parsed.meme ?? pickMemeByText(line))
        }
        void speak(line, 'whisper')
      } catch {
        // The model call failing (no key, dead provider, safety filter) must not leave
        // the pet mute: say a canned line instead so the speaker path still runs.
        const canned = pickLine('pet.whisper.fallback') ?? t('pet.whisper.failed')
        showBubble(canned, 'info', WHISPER_HOLD_MS)
        void speak(canned, 'whisper')
      } finally {
        whisperBusyRef.current = false
      }
    },
    [
      displayName,
      personaPrompt,
      pickLine,
      playBounce,
      resolveModelId,
      scheduleIdle,
      showBubble,
      showMeme,
      sleepTalkEnabled,
      speak,
      t,
      takeGesture,
      timeContext,
      wakeUp,
      weatherLine,
      whisperEnabled,
      whisperImageEnabled
    ]
  )

  useEffect(() => {
    if (!whisperEnabled) return
    const minutes = Number(whisperIntervalMinutes)
    if (!Number.isFinite(minutes) || minutes <= 0) return
    const timer = setInterval(() => void runWhisper('auto'), Math.max(1, minutes) * 60_000)
    return () => clearInterval(timer)
  }, [runWhisper, whisperEnabled, whisperIntervalMinutes])

  // Sleep talk: its own, much faster schedule, only while the pet is actually asleep.
  useEffect(() => {
    if (!sleepTalkEnabled) return
    const minutes = Number(sleepTalkIntervalMinutes)
    if (!Number.isFinite(minutes) || minutes <= 0) return
    const timer = setInterval(() => void runWhisper('sleepTalk'), Math.max(1, minutes) * 60_000)
    return () => clearInterval(timer)
  }, [runWhisper, sleepTalkEnabled, sleepTalkIntervalMinutes])

  // Spontaneous fidgets while nothing else is going on. Scheduled with a fresh random
  // delay each round so the pet never looks like it is ticking on a timer.
  useEffect(() => {
    if (!idleActions) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const schedule = () => {
      const wait = IDLE_ACTION_MIN_MS + Math.random() * (IDLE_ACTION_MAX_MS - IDLE_ACTION_MIN_MS)
      timer = setTimeout(() => {
        if (
          !sleepingRef.current &&
          statusRef.current === 'idle' &&
          !chatOpenRef.current &&
          !menuOpenRef.current &&
          !bubbleTimer.current
        ) {
          playAction(FIDGET_ACTION_IDS[Math.floor(Math.random() * FIDGET_ACTION_IDS.length)]!)
        }
        schedule()
      }, wait)
    }
    schedule()
    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [idleActions, playAction])

  /** Ask the service to walk somewhere else on this monitor. */
  const wanderNow = useCallback(() => {
    if (sleepingRef.current) return
    noteActivity()
    void ipcApi.request('desktop_pet.wander').catch(() => undefined)
  }, [noteActivity])

  // Self-directed life: every couple of minutes the pet either walks to another spot
  // or occupies itself with something (eating, reading, writing its diary...). The
  // delay is randomized around the configured interval so it never looks scheduled.
  useEffect(() => {
    if (!autonomyEnabled) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const schedule = () => {
      const base = Math.max(1, Number(autonomyIntervalMinutes) || 3) * 60_000
      timer = setTimeout(
        () => {
          const quiet =
            !sleepingRef.current &&
            !baifanOnRef.current &&
            statusRef.current === 'idle' &&
            !chatOpenRef.current &&
            !menuOpenRef.current &&
            !walkingRef.current
          if (quiet) {
            // Alternating walk/activity keeps it from pacing non-stop or standing still.
            if (autoWander && Math.random() < AUTONOMY_WALK_CHANCE) {
              void ipcApi.request('desktop_pet.wander').catch(() => undefined)
            } else {
              doActivity(pickAutonomousAction())
            }
          }
          schedule()
        },
        Math.round(base * (0.6 + Math.random() * 0.8))
      )
    }
    schedule()
    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [autonomyEnabled, autoWander, autonomyIntervalMinutes, doActivity])

  // Corner pinning: re-apply whenever the preference changes, and once on startup so a
  // remembered window position cannot drift away from the chosen corner.
  useEffect(() => {
    if (!isCorner(cornerPosition)) return
    void ipcApi.request('desktop_pet.snap_corner', { corner: cornerPosition }).catch(() => undefined)
  }, [cornerPosition])

  // ─── Chat ────────────────────────────────────────────────────────────────

  /**
   * AI chat with optional short-term memory. The remembered turns are replayed as
   * model messages, so the pet can follow up on what was just said.
   */
  const askPet = async (question: string) => {
    if (sleepingRef.current) {
      // A sleeping pet does not answer: it only mumbles a refusal, like the classic
      // desktop companions (the menu's "叫醒它" is the way to get a reply).
      showBubble(manifestLine('sleepRefuse') ?? pickLine('pet.sleep.refuse') ?? '唔……我在睡觉……', 'info', 4000)
      return
    }
    setChatBusy(true)
    setChatOpen(false)
    chatOpenRef.current = false
    setStatus('busy')
    setBubble({ text: pickLine('pet.work.waiting') ?? '···', kind: 'info' })
    clearBubbleTimer()
    try {
      const modelId = await resolveModelId()
      if (!modelId) throw new Error(t('error.model.not_exists'))
      const rounds = Math.max(0, Math.floor(Number(chatMemoryRounds) || 0))
      const memory = rounds > 0 ? historyRef.current.slice(-rounds * 2) : []
      const messages: ModelMessage[] = [
        ...memory.map((entry) => ({
          role: entry.role,
          content: [{ type: 'text' as const, text: entry.content }]
        })),
        { role: 'user' as const, content: [{ type: 'text' as const, text: question }] }
      ]
      const systemParts = [personaPrompt, `你的名字叫「${displayName}」。`, timeContext()]
      // The whisper path always had the weather; a chat answer about "what's it like
      // outside" reads as evasive without it.
      const weather = await weatherLine()
      if (weather) {
        systemParts.push(prefersChinese(i18n.language) ? `当前天气：${weather}。` : `Current weather: ${weather}.`)
      }
      if (chatAnimation) {
        const hints = CHAT_GESTURES.map((gesture) => `${gesture.id}（${gesture.hint}）`).join('、')
        systemParts.push(
          '如果这句话适合配一个动作，就在回复最后写上标记，格式严格为 [act:动作id]，' +
            `例如「好呀～[act:hop]」。动作 id 只能取：${hints}。` +
            '不需要动作时不要加任何标记。'
        )
      }
      if (chatImageEnabled) systemParts.push(memePrompt())
      const { text } = await ipcApi.request('ai.text.generate', {
        uniqueModelId: modelId,
        reasoningEffort: 'none',
        system: systemParts.join('\n\n'),
        messages
      })
      const parsed = takeGesture(text || '')
      const answer = parsed.text || t('pet.chat.empty')
      if (rounds > 0) {
        historyRef.current = [
          ...historyRef.current,
          { role: 'user' as const, content: question },
          { role: 'assistant' as const, content: answer }
        ].slice(-rounds * 2)
      }
      settle('done', answer, 'done')
      if (chatAnimation && parsed.gesture) playAction(parsed.gesture)
      // The model often writes a fitting sticker; when it stays silent, look for
      // one whose tags match the answer so the pet still reacts visually.
      if (chatImageEnabled) showMeme(parsed.meme ?? pickMemeByText(answer))
      void speak(answer, 'reply')
    } catch (error) {
      // The bubble is 240px wide: a provider stack trace would cover the whole sprite.
      settle('error', getErrorMessage(error).slice(0, ERROR_MAX_CHARS), 'error')
    } finally {
      setChatBusy(false)
      setChatInput('')
    }
  }

  /**
   * Single click wakes the pet and plays a reaction, nothing more; delayed so a
   * double-click can cancel it. Chat lives in the context menu now, so a plain click
   * no longer opens an input the menu already offers.
   */
  const handleClick = () => {
    if (clickTimer.current) clearTimeout(clickTimer.current)
    clickTimer.current = setTimeout(() => {
      playClick()
      if (sleepingRef.current) {
        showBubble(pickLine('pet.sleep.refuse') ?? '唔……我在睡觉……', 'info', 4000)
        return
      }
      // A hop clip already contains the hop; stacking the CSS bounce on top of it reads
      // as a double jump, so the fallback only runs when no clip covers it.
      if (!hasPetClip('hop')) playBounce()
      playAction(CLICK_ACTION_IDS[Math.floor(Math.random() * CLICK_ACTION_IDS.length)]!)
    }, CLICK_DELAY_MS)
  }

  const handleDoubleClick = () => {
    if (clickTimer.current) clearTimeout(clickTimer.current)
    setChatOpen(false)
    void ipcApi.request('desktop_pet.open_main_window')
  }

  /**
   * Pin the window to "interactive" while an overlay (chat input, context menu) is
   * open. The main process otherwise follows the sprite mask and lets clicks through.
   */
  const setInputLock = useCallback((locked: boolean) => {
    if (inputLockRef.current === locked) return
    inputLockRef.current = locked
    void ipcApi.request('desktop_pet.set_input_lock', { locked })
  }, [])

  // Derived, not hand-maintained: a menu closed by its own toggle used to skip the
  // unlock call, leaving the window permanently interactive and eating desktop clicks.
  useEffect(() => {
    setInputLock(chatOpen || menuOpen)
  }, [chatOpen, menuOpen, setInputLock])

  /** True when the cursor is over an opaque pixel of the sprite. */
  const isOverPet = (clientX: number, clientY: number): boolean => {
    const box = spriteBoxRef.current
    const mask = maskRef.current
    if (!box || !mask) return true // be conservative until the mask is ready
    const rect = box.getBoundingClientRect()
    if (!rect.width || !rect.height) return true
    // object-contain: map the viewport point into the drawn image rect.
    const scale = Math.min(rect.width / mask.w, rect.height / mask.h)
    const drawnW = mask.w * scale
    const drawnH = mask.h * scale
    const ox = rect.left + (rect.width - drawnW) / 2
    const oy = rect.top + (rect.height - drawnH) / 2
    const px = Math.floor(((clientX - ox) / drawnW) * mask.w)
    const py = Math.floor(((clientY - oy) / drawnH) * mask.h)
    if (px < 0 || py < 0 || px >= mask.w || py >= mask.h) return false
    return mask.data[(py * mask.w + px) * 4 + 3] > HIT_MASK_ALPHA
  }

  /** Font stacks for the pet's own text surfaces; ids keep the setting checkable. */
  const FONT_STACKS: Record<string, string> = {
    candy: '"Comic Sans MS", "Segoe UI", "Microsoft YaHei", system-ui, sans-serif',
    yahei: '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif',
    youyuan: '"YouYuan", "幼圆", "Microsoft YaHei", sans-serif',
    kaiti: '"KaiTi", "楷体", "STKaiti", serif',
    simsun: '"SimSun", "宋体", serif',
    comic: '"Comic Sans MS", "Chalkboard SE", cursive',
    system: 'system-ui, -apple-system, "Segoe UI", sans-serif'
  }
  const petFont = FONT_STACKS[typeof fontFamily === 'string' ? fontFamily : 'candy'] ?? FONT_STACKS.candy
  const baseFontSize = Number(bubbleFontSize) || 12
  const scaleFactor = Number(petScale) || 1
  const bubbleFontPx = fontFollowScale ? Math.round(baseFontSize * scaleFactor) : baseFontSize

  const settle = (next: 'done' | 'error', text: string, kind: Bubble['kind']) => {
    setStatus(next)
    showBubble(text, kind, STATE_HOLD_MS[next])
    if (statusTimer.current) clearTimeout(statusTimer.current)
    statusTimer.current = setTimeout(() => {
      setStatus('idle')
      setBubble(null)
    }, STATE_HOLD_MS[next])
  }

  // App activity drives the pet's mood. The hook keeps the handler fresh, so `t`
  // always resolves against the current language.
  useIpcOn('desktop_pet.trace_progress', (event) => {
    if (!workStatusEnabled) return
    const { id, phase, label, fraction, detail } = event

    if (phase === 'start' || phase === 'progress') {
      // Work in the app counts as "the owner is here": wake up and stay awake.
      if (sleepingRef.current) wakeUp(false)
      scheduleIdle()
      activeOps.current.add(id)
      setStatus('busy')
      const statusLine =
        phase === 'start' ? (manifestLine('busy') ?? pickLine('pet.work.thinking') ?? label) : busyText(label, fraction)
      showBubble(statusLine, 'info')
      if (statusTimer.current) clearTimeout(statusTimer.current)
      // Real-time progress: a task that runs for a minute should be narrated while it
      // runs, not only when it ends. Speech is rate-limited so the pet does not read
      // every tick out loud.
      if (phase === 'start') {
        progressSpeechRef.current[id] = { at: Date.now(), step: -1, stage: null }
        void speak(t('pet.work.start', { label }), 'status')
      } else {
        const spoken = progressSpeechRef.current[id] ?? { at: 0, step: -1 }
        // Subprocess work reports its own step counter ("download (2/3)"). That is the
        // only place the app knows where a task actually stands, so prefer it over a
        // percentage when it is there.
        const stage = detail ? /(\d+)\s*\/\s*(\d+)/.exec(detail) : null
        const stageKey = stage ? `${stage[1]}/${stage[2]}` : null
        const percent = typeof fraction === 'number' ? Math.round(fraction * 100) : null
        const step = percent === null ? spoken.step : Math.floor(percent / PROGRESS_SPEAK_STEP)
        const stageMoved = stageKey !== null && stageKey !== spoken.stage
        if ((stageMoved || step > spoken.step) && Date.now() - spoken.at >= PROGRESS_SPEAK_GAP_MS) {
          progressSpeechRef.current[id] = { at: Date.now(), step, stage: stageKey ?? spoken.stage }
          void speak(
            stage
              ? t('pet.work.stage', { label, step: stage[1], total: stage[2] })
              : percent === null
                ? t('pet.work.progress_unknown', { label })
                : t('pet.work.progress', { label, percent }),
            'status'
          )
        }
      }
      return
    }

    activeOps.current.delete(id)
    if (activeOps.current.size > 0) {
      // Other operations are still running — stay busy, keep their bubble.
      return
    }

    delete progressSpeechRef.current[id]

    if (phase === 'done') {
      const line = manifestLine('done') ?? pickLine('pet.work.done') ?? t('pet.status.done')
      settle('done', line, 'done')
      notify('success', line)
      if (speakStatusEnabled) void speak(line, 'status')
    } else {
      const reason = detail ? ` · ${summarizeDetail(detail)}` : ''
      const line = `${manifestLine('error') ?? pickLine('pet.work.error') ?? t('pet.status.error')}${reason}`
      settle('error', line, 'error')
      notify('error', line)
      if (speakStatusEnabled) void speak(line, 'status')
    }
  })

  // Model calls and agent turns, mirrored from RuntimeActivityService. Downloads and
  // installs already arrive through the trace stream above; this is what makes the pet
  // react to a conversation instead of only to installing something.
  useIpcOn('desktop_pet.ai_activity', (event) => {
    if (!workStatusEnabled) return
    const opId = 'ai-activity'
    if (event.active) {
      if (sleepingRef.current) wakeUp(false)
      scheduleIdle()
      activeOps.current.add(opId)
      setStatus('busy')
      showBubble(manifestLine('busy') ?? pickLine('pet.work.thinking') ?? t('pet.status.done'), 'info')
      if (statusTimer.current) clearTimeout(statusTimer.current)
      return
    }
    if (!activeOps.current.delete(opId)) return
    if (activeOps.current.size > 0) return
    const line = manifestLine('done') ?? pickLine('pet.work.done') ?? t('pet.status.done')
    settle('done', line, 'done')
    if (speakStatusEnabled) void speak(line, 'status')
  })

  // Walking edges come from the service, which owns the window movement.
  // The voice service drives every playback it leases: when it asks this window to
  // pause, resume or stop, the audio has to follow and say so. An unanswered command
  // keeps the lease pending, and a pending lease blocks the next line.
  useIpcOn('ai.voice.session_event', (event) => {
    if (event.type !== 'command') return
    const run = speechRunRef.current
    if (!run || run.sessionId !== event.sessionId) return
    if (event.playback) {
      run.attemptId = event.playback.attemptId
      run.commandRevision = event.playback.commandRevision
    }
    if (event.command === 'stop' || event.command === 'retry') {
      run.audio.pause()
      void reportSpeech(run, 'stopped').then(() => {
        speechAudioRef.current = null
        speechSessionRef.current = null
        speechRunRef.current = null
        releaseSpeech({ sessionId: run.sessionId, outputId: run.outputId })
      })
      return
    }
    if (event.command === 'pause') {
      run.audio.pause()
      void reportSpeech(run, 'paused')
      return
    }
    void run.audio
      .play()
      .then(() => reportSpeech(run, 'playing'))
      .catch(() => undefined)
  })

  useIpcOn('desktop_pet.walk_state', (state) => {
    walkingRef.current = state.walking
    setWalking(state.walking)
    setWalkDir(state.dir)
    if (state.walking) {
      setActivityProp(null)
      scheduleIdle()
      return
    }
    // Arriving at the cursor is worth a small hello, otherwise the pet just stops.
    if (chaseArrival.current) {
      chaseArrival.current = false
      playAction('greet')
    }
    // The escape run moved the pet away from the cursor without a proximity edge to
    // report it, so an idle pet that ended up alone walks back by itself.
    const now = Date.now()
    if (
      interactiveEnabled &&
      followMouse &&
      !cursorNearRef.current &&
      !sleepingRef.current &&
      statusRef.current === 'idle' &&
      !chatOpenRef.current &&
      !menuOpenRef.current &&
      now - lastChaseAt.current > CHASE_COOLDOWN_MS
    ) {
      lastChaseAt.current = now
      chaseArrival.current = true
      void ipcApi.request('desktop_pet.chase_cursor').catch(() => undefined)
    }
  })

  // Interactive behaviour. The service watches the cursor and only reports the edges:
  // the renderer decides whether this moment is a good one to play along.
  useIpcOn('desktop_pet.cursor_near', (state) => {
    cursorNearRef.current = state.near
    if (!interactiveEnabled) return
    const quiet =
      !sleepingRef.current &&
      statusRef.current === 'idle' &&
      !chatOpenRef.current &&
      !menuOpenRef.current &&
      !walkingRef.current
    const now = Date.now()
    if (state.near) {
      if (!hideAndSeek || !quiet || now - lastHideAt.current < HIDE_AND_SEEK_COOLDOWN_MS) return
      lastHideAt.current = now
      // Flinch first, then run: the delay is what makes it look like a decision.
      playAction('surprise')
      if (hideTimer.current) clearTimeout(hideTimer.current)
      hideTimer.current = setTimeout(() => {
        void ipcApi.request('desktop_pet.dash_to_edge').catch(() => undefined)
      }, DASH_DELAY_MS)
      return
    }
    if (!followMouse || !quiet || now - lastChaseAt.current < CHASE_COOLDOWN_MS) return
    lastChaseAt.current = now
    chaseArrival.current = true
    void ipcApi.request('desktop_pet.chase_cursor').catch(() => undefined)
  })

  // A hard throw leaves the pet spinning with stars for a moment after it lands.
  useIpcOn('desktop_pet.thrown', (state) => {
    if (state.speed < DIZZY_MIN_SPEED) return
    playAction('dizzy')
  })

  // ─── Pointer plumbing ────────────────────────────────────────────────────

  const handlePointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0 || menuOpen) return
    if (!isOverPet(event.clientX, event.clientY)) return
    // A sleeping pet stays asleep through the press so a plain click can wake it with
    // a line; moving the window still works because drag_start is sent regardless.
    if (!sleepingRef.current) noteActivity()
    dragRef.current = { active: true, moved: false, startX: event.screenX, startY: event.screenY }
    // Pointer capture keeps moves coming once the cursor outruns the 240×280 window;
    // without it a fast throw dies the moment the sprite lags behind the cursor.
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Older Electron builds may refuse capture; dragging then just stays window-bound.
    }
    void ipcApi.request('desktop_pet.drag_start', { screenX: event.screenX, screenY: event.screenY })
  }

  const handlePointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag.active) return
    if (
      Math.abs(event.screenX - drag.startX) > DRAG_THRESHOLD ||
      Math.abs(event.screenY - drag.startY) > DRAG_THRESHOLD
    ) {
      drag.moved = true
      // Only a real drag shows the held pose; a plain click must not flash it.
      setDragging(true)
    }
    void ipcApi.request('desktop_pet.drag_move', { screenX: event.screenX, screenY: event.screenY })
  }

  const handlePointerUp = (event: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag.active) return
    void ipcApi.request('desktop_pet.drag_end')
    drag.active = false
    setDragging(false)
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (!drag.moved && !chatOpen) handleClick()
    event.stopPropagation()
  }

  const closeMenu = () => {
    menuOpenRef.current = false
    setMenuOpen(false)
    setMenuPath([])
    setMenuPanel(null)
  }

  const closeChat = () => {
    chatOpenRef.current = false
    setChatOpen(false)
    setChatInput('')
  }

  /** Run one menu-picked performance, waking the pet first so it is not a sleep mumble. */
  const performAction = (id: string) => {
    closeMenu()
    if (sleepingRef.current) {
      wakeUp(false)
      scheduleIdle()
    } else {
      noteActivity()
    }
    const action = getPetAction(id)
    if (action) {
      doActivity(action)
      return
    }
    // Video-only ids have no PetAction entry. Falling through to playAction keeps the
    // menu honest: a row that names an animation always plays that animation.
    playAction(id)
  }

  /**
   * 开一局「吃白饭」。主进程先把窗口拉成屏幕底部的横条舞台，等它落位之后再挂
   * 饭粒层——否则第一粒饭会按旧窗口的尺寸掉。
   */
  const startBaifan = () => {
    closeMenu()
    if (baifanOnRef.current) return
    baifanOnRef.current = true
    if (sleepingRef.current) {
      wakeUp(false)
      scheduleIdle()
    } else {
      noteActivity()
    }
    void (async () => {
      try {
        await ipcApi.request('desktop_pet.baifan_begin')
        const opening = pickLine('pet.baifan.line.start')
        if (opening) showBubble(opening, 'info', 2000)
        await new Promise((resolve) => setTimeout(resolve, 700))
        setBaifanOn(true)
      } catch {
        baifanOnRef.current = false
        setBaifanOn(false)
      }
    })()
  }

  /** 一局收场：还原窗口、把成绩报给主进程（顺带还原点击穿透）。 */
  const finishBaifan = (score: number) => {
    baifanOnRef.current = false
    setBaifanOn(false)
    if (stageRef.current) stageRef.current.style.transform = ''
    setActionClip('cheer')
    const closing = pickLine('pet.baifan.line.full')
    if (closing) showBubble(closing.replace('{{n}}', String(score)), 'info', 3600)
    void ipcApi.request('desktop_pet.baifan_end', { score }).catch(() => undefined)
  }

  const handleBaifanEat = (kind: BaifanRiceKind) => {
    setActionClip('eat')
    const line = pickLine(kind === 'bowl' ? 'pet.baifan.line.bowl' : 'pet.baifan.line.ball')
    if (line) showBubble(line, 'info', 1500)
  }

  /**
   * Open the wallet page. Cached balances paint immediately; only sources whose
   * number is missing or older than `WALLET_STALE_MS` hit the network, so a quick
   * look at the menu does not mean four API calls every time.
   */
  const openWallet = () => {
    setMenuPath([])
    setMenuPanel('wallet')
    if (walletBusyRef.current) return
    walletBusyRef.current = true
    setWalletBusy(true)
    void (async () => {
      // Provider balances ride along and are awaited separately: they read the keys
      // already configured under Settings → Model Providers, so they must paint even
      // when the user has never set up a wallet source of their own.
      const balances = ipcApi.request('provider.balance_list', {}).then(
        (listed) => listed.entries,
        () => null
      )
      try {
        const listed = await ipcApi.request('desktop_pet.wallet_list')
        setWalletSources(listed.sources)
        const stale = listed.sources.some((source) => !source.last || Date.now() - source.last.at > WALLET_STALE_MS)
        if (stale) {
          const fresh = await ipcApi.request('desktop_pet.wallet_refresh_all')
          setWalletSources(fresh.sources)
        }
      } catch {
        // A failed list leaves the previous rows; the next open retries.
      }
      const providerRows = await balances
      if (providerRows) setProviderBalances(providerRows)
      walletBusyRef.current = false
      setWalletBusy(false)
    })()
  }

  /** One row tapped: refresh just that provider. */
  const refreshWalletSource = async (id: string) => {
    try {
      const { source } = await ipcApi.request('desktop_pet.wallet_refresh', { id })
      setWalletSources((current) => current.map((item) => (item.id === id ? source : item)))
    } catch {
      // Keep the last number; the row already explains a failed query.
    }
  }

  /** One provider row tapped: re-read that vendor's balance with its configured key. */
  const refreshProviderBalance = async (providerId: string) => {
    try {
      const next = await ipcApi.request('provider.balance_get', { providerId, refresh: true })
      // `next` carries only the balance facts, so keep the row's name and console link.
      setProviderBalances((current) =>
        current.map((row) => (row.providerId === providerId ? { ...row, ...next } : row))
      )
    } catch {
      // Keep the last number; the row already explains a failed query.
    }
  }

  const walletValueText = (source: PetWalletSourceView): string => {
    const last = source.last
    if (!last) return '—'
    if (!last.ok) return t(WALLET_ERROR_KEYS[last.code] ?? WALLET_ERROR_KEYS.unknown)
    if (source.unit === 'token') {
      const amount = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }).format(last.value)
      return `${amount} ${t('pet.wallet.token_suffix')}`
    }
    return formatWalletCurrency(last.value, source.currency, i18n.language)
  }

  const providerValueText = (row: ProviderBalanceRow): string => {
    const last = row.balance
    if (!last) return '—'
    if (!last.ok) return t(WALLET_ERROR_KEYS[last.code] ?? WALLET_ERROR_KEYS.unknown)
    if (row.unit === 'token') {
      const amount = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }).format(last.value)
      return `${amount} ${t('pet.wallet.token_suffix')}`
    }
    return formatWalletCurrency(last.value, row.currency, i18n.language)
  }

  /** The tree the menu is currently showing, honouring the branch path walked so far. */
  const menuNodes = useMemo(
    () =>
      buildPetMenuTree({
        translate: t,
        locale: i18n.language,
        sleeping
      }),
    [t, i18n.language, sleeping]
  )

  const menuBranch = useMemo(() => resolvePetMenuPath(menuNodes, menuPath), [menuNodes, menuPath])

  /** Walk into a branch, or run a leaf. One entry point keeps the guards in one place. */
  const handleMenuSelect = (node: PetMenuNode) => {
    if (isPetMenuBranch(node)) {
      setMenuPath((current) => [...current, node.id])
      return
    }
    void runMenuLeaf(node)
  }

  /**
   * Everything a menu row can do.
   *
   * Each handler closes the menu first: the pet window is tiny and a menu left open
   * would keep the input lock on, so the next click on the sprite would be swallowed.
   */
  const runMenuLeaf = async (leaf: PetMenuLeaf): Promise<void> => {
    switch (leaf.action) {
      case 'open_main':
        closeMenu()
        void ipcApi.request('desktop_pet.open_main_window')
        return
      case 'wallet':
        openWallet()
        return
      case 'todo':
        setMenuPath([])
        setMenuPanel('todo')
        return
      case 'memes':
        setMenuPath([])
        setMenuPanel('memes')
        return
      case 'chat':
        closeMenu()
        setChatOpen(true)
        return
      case 'weather': {
        closeMenu()
        const line = await weatherLine()
        showBubble(line ?? t('pet.weather.failed'), 'info', line ? WHISPER_HOLD_MS : 4000)
        return
      }
      case 'whisper':
        closeMenu()
        void runWhisper('manual')
        return
      case 'sleep':
        closeMenu()
        goSleep()
        return
      case 'wake':
        closeMenu()
        wakeUp(true)
        scheduleIdle()
        return
      case 'baifan':
        startBaifan()
        return
      case 'walk':
        closeMenu()
        wanderNow()
        return
      case 'corner': {
        closeMenu()
        const corner = leaf.arg
        if (!corner || !isCorner(corner)) return
        // Persist first: the settings page reads the same key, and a remembered corner
        // must survive the next window creation.
        setCornerPosition(corner)
        void ipcApi.request('desktop_pet.snap_corner', { corner }).catch(() => undefined)
        return
      }
      case 'home':
        closeMenu()
        void ipcApi.request('desktop_pet.reset_position').catch(() => undefined)
        return
      case 'reload':
        closeMenu()
        void ipcApi.request('desktop_pet.reload').catch(() => undefined)
        return
      case 'action': {
        const id = leaf.arg
        if (id) performAction(id)
        return
      }
      case 'hide':
        closeMenu()
        void ipcApi.request('desktop_pet.hide')
        return
      case 'close':
        closeMenu()
        void ipcApi.request('desktop_pet.close')
        return
      default:
        closeMenu()
    }
  }

  const handleContextMenu = (event: React.MouseEvent) => {
    event.preventDefault()
    // Waking here would make the "叫醒它" menu entry unreachable: a sleeping pet keeps
    // sleeping until the menu (or a click) wakes it explicitly.
    if (!sleepingRef.current) noteActivity()
    // Keep the ref in sync with the click that opened the menu: a menu action may run
    // before React commits the state and its syncing effect (see the whisper guard).
    menuOpenRef.current = !menuOpen
    // Every open starts at the root; a stale branch would greet the user.
    setMenuPath([])
    setMenuPanel(null)
    setMenuOpen((open) => !open)
  }

  /**
   * A clip that carries the current mood already animates it. Keeping the CSS layer on
   * top would double the motion — two breaths on an idle pet, two gaits on a walking one —
   * so the CSS layer only runs for states whose artwork batch has not shipped yet.
   */
  const clipOwnsMood =
    clip.ready &&
    baseClip !== null &&
    ((baseClip === 'drag' && dragging) ||
      (baseClip === 'sleep' && sleeping) ||
      (baseClip === 'walk' && walking) ||
      (baseClip === 'busy' && status === 'busy') ||
      (baseClip === 'done' && status === 'done') ||
      (baseClip === 'error' && status === 'error') ||
      (baseClip === 'idle_a' && status === 'idle' && !dragging && !sleeping && !walking) ||
      ((baseClip === 'idle_b' || baseClip === 'idle_c') && status === 'idle' && !dragging && !sleeping && !walking))

  const animation = clipOwnsMood
    ? 'pet-pose'
    : sleeping
      ? 'pet-sleep'
      : status === 'busy'
        ? 'pet-busy'
        : status === 'done'
          ? 'pet-done'
          : status === 'error'
            ? 'pet-error'
            : bounce
              ? 'pet-bounce'
              : 'pet-idle'

  // The walk clip draws the steps itself; the CSS gait only covers batches that have no
  // walk sheet yet. Mirroring stays here because it is a whole-body flip, not art.
  // The canvas and the video layers are mutually exclusive: exactly one backend owns
  // the pixels, so neither can faintly show through while the other plays.
  const backend: 'video' | 'frames' | null = video.ready ? 'video' : clip.ready ? 'frames' : null
  const gaitClass = walking && !sleeping && !(backend && baseClip === 'walk') ? 'pet-gait pet-walk' : 'pet-gait'
  const spriteBoxClass = [
    'pet-sprite-box',
    walking && walkDir === 'left' ? 'pet-face-left' : '',
    backend ? 'pet-clip-on' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className="pet-root"
      style={{ fontFamily: petFont }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}>
      {bubble && !chatOpen && (
        <div
          className={`pet-bubble pet-bubble-${bubble.kind}`}
          title={bubble.text}
          style={{ fontSize: `${bubbleFontPx}px` }}>
          {bubble.text}
        </div>
      )}

      {sleeping && <div className="pet-zzz">z z Z</div>}

      {meme && !chatOpen && <img className="pet-meme" src={meme} alt="" draggable={false} />}

      {chatOpen && (
        <div className="pet-chat" onPointerDown={(e) => e.stopPropagation()}>
          <div className="pet-chat-head">
            <span>{t('pet.chat.title')}</span>
            <button type="button" className="pet-chat-close" onClick={closeChat} aria-label="close">
              ×
            </button>
          </div>
          <textarea
            className="pet-chat-input"
            value={chatInput}
            autoFocus
            rows={2}
            placeholder={t('pet.chat.placeholder')}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                const question = chatInput.trim()
                if (question && !chatBusy) void askPet(question)
              }
            }}
          />
          <button
            type="button"
            className="pet-chat-send"
            disabled={!chatInput.trim() || chatBusy}
            onClick={() => void askPet(chatInput.trim())}>
            {chatBusy ? '···' : t('pet.chat.send')}
          </button>
        </div>
      )}

      {activityProp && !chatOpen && <div className="pet-prop">{activityProp}</div>}

      {/* One animation owner per layer: the body carries window-following hops and leans,
          the gait layer steps, and the canvas inside draws exactly one clip frame. */}
      <div className="pet-stage" ref={stageRef}>
        <div ref={shadowRef} className="pet-shadow" aria-hidden="true" />
        <div ref={bodyRef} className="pet-body">
          <div className={gaitClass}>
            <div ref={squashRef} className="pet-squash">
              <div className={animation}>
                {/* The canvas draws the current clip; the static sprite underneath only shows
                    until the first sheet decodes, or when the artwork pack is missing. */}
                <div ref={spriteBoxRef} className={spriteBoxClass}>
                  <img
                    src={sleeping ? sleepSpriteUrl : spriteUrl}
                    alt="desktop pet"
                    draggable={false}
                    className={backend ? 'pet-sprite pet-clip-fallback is-hidden' : 'pet-sprite pet-clip-fallback'}
                  />
                  <canvas
                    ref={clipCanvasRef}
                    className={
                      backend === 'frames' ? 'pet-sprite pet-clip-canvas' : 'pet-sprite pet-clip-canvas is-hidden'
                    }
                    aria-hidden="true"
                  />
                  {/* VP9 alpha webm layers: the hook fades between the pair, so a clip
                      switch never shows a blank frame while the next webm decodes. */}
                  <video
                    ref={videoBackRef}
                    className={backend === 'video' ? 'pet-clip-video' : 'pet-clip-video is-hidden'}
                    muted
                    playsInline
                  />
                  <video
                    ref={videoFrontRef}
                    className={backend === 'video' ? 'pet-clip-video' : 'pet-clip-video is-hidden'}
                    muted
                    playsInline
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {baifanOn && (
        <BaifanLayer stageRef={stageRef} hint={t('pet.baifan.hint')} onEat={handleBaifanEat} onFinish={finishBaifan} />
      )}

      {menuOpen && menuPanel === null && (
        <PetMenu
          nodes={menuBranch}
          onSelect={handleMenuSelect}
          onBack={menuPath.length > 0 ? () => setMenuPath((current) => current.slice(0, -1)) : null}
          backLabel={t('pet.menu.back')}
        />
      )}

      {menuOpen && menuPanel === 'wallet' && (
        <PetMenu
          nodes={[]}
          wide
          onSelect={handleMenuSelect}
          onBack={() => setMenuPanel(null)}
          backLabel={t('pet.menu.back')}>
          {walletBusy && <div className="pet-wallet-hint">{t('pet.wallet.refreshing')}</div>}
          {providerBalances.map((row) => (
            <button
              key={row.providerId}
              type="button"
              className="pet-menu-item pet-wallet-row"
              title={
                row.supported
                  ? row.balance && !row.balance.ok
                    ? row.balance.detail
                    : row.consoleUrl
                  : t('pet.wallet.provider_unsupported')
              }
              onClick={() => void refreshProviderBalance(row.providerId)}>
              <span className="pet-wallet-name">{row.providerName}</span>
              <span
                className={
                  !row.supported || row.balance?.ok === false
                    ? 'pet-wallet-value pet-wallet-value-muted'
                    : 'pet-wallet-value'
                }>
                {row.supported ? providerValueText(row) : t('pet.wallet.provider_unsupported_short')}
              </span>
            </button>
          ))}
          {!walletBusy && walletSources.length === 0 && providerBalances.length === 0 && (
            <div className="pet-wallet-hint">{t('pet.wallet.empty')}</div>
          )}
          {walletSources.map((source) => (
            <button
              key={source.id}
              type="button"
              className="pet-menu-item pet-wallet-row"
              title={source.last && !source.last.ok ? source.last.detail : source.url}
              onClick={() => void refreshWalletSource(source.id)}>
              <span className="pet-wallet-name">{source.name}</span>
              <span
                className={source.last?.ok === false ? 'pet-wallet-value pet-wallet-value-muted' : 'pet-wallet-value'}>
                {walletValueText(source)}
              </span>
            </button>
          ))}
        </PetMenu>
      )}

      {menuOpen && menuPanel === 'todo' && (
        <div className="pet-panel" onPointerDown={(event) => event.stopPropagation()}>
          <div className="pet-panel-head">
            <span>{t('pet.todo.title')}</span>
            <button
              type="button"
              className="pet-panel-close"
              aria-label={t('pet.menu.close')}
              onClick={() => closeMenu()}>
              ×
            </button>
          </div>
          <PetTodoPanel />
        </div>
      )}

      {menuOpen && menuPanel === 'memes' && (
        <div className="pet-panel" onPointerDown={(event) => event.stopPropagation()}>
          <PetMemes
            onPick={(id) => {
              closeMenu()
              showMeme(id)
            }}
            onClose={() => closeMenu()}
          />
        </div>
      )}
    </div>
  )
}

/** Money in the source's own currency; an unknown ISO code must not blank the row. */
/**
 * One readable line out of a subprocess transcript.
 *
 * Installs report their failure as the whole captured output — dozens of lines of mise
 * noise around the one line that matters. The bubble holds a sentence, so prefer the line
 * that names the error and fall back to the first non-empty one.
 */
/**
 * Turn a message into something worth hearing.
 *
 * Fenced code, inline code, links and markup are dropped before the first sentence is
 * taken: a reply that answers with a patch of TypeScript should say "改好了" out loud, not
 * dictate the patch. Returns an empty string when nothing readable survives, which callers
 * treat as "stay silent".
 */
function speechGist(text: string, max = 120): string {
  const withoutBlocks = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/[*_~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!withoutBlocks) return ''
  const sentence = /[。！？!?\n]/.exec(withoutBlocks)
  const first = sentence ? withoutBlocks.slice(0, sentence.index + 1) : withoutBlocks
  const gist = first.trim()
  if (!gist) return ''
  return gist.length > max ? `${gist.slice(0, max - 1)}…` : gist
}

function summarizeDetail(detail: string, max = 80): string {
  const lines = detail
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const picked = lines.find((line) => /\berror\b/i.test(line)) ?? lines[0] ?? ''
  return picked.length > max ? `${picked.slice(0, max - 1)}…` : picked
}

function formatWalletCurrency(value: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)
  } catch {
    return `${value.toFixed(2)} ${currency}`
  }
}

/** One-line activity caption shown in the bubble while a task is running. */
function busyText(label: string, fraction?: number): string {
  const pct = typeof fraction === 'number' ? ` ${Math.round(fraction * 100)}%` : ''
  return `${label}${pct}`
}

export default DesktopPet
