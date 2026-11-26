import { ipcApi, useIpcOn } from '@renderer/ipc'
import { getErrorMessage } from '@renderer/utils/error'
import { readDefaultModel } from '@renderer/utils/model'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import petImage from '@renderer/assets/images/desktopPet/pet.png'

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

/**
 * Desktop pet sprite.
 *
 * The transparent PNG is animated with CSS and its mood follows the trace console's
 * progress stream. Click-through is decided in the MAIN process: this renderer
 * uploads a coarse alpha mask of the drawn sprite (see sendHitMask) and the service
 * polls the cursor against it, toggling setIgnoreMouseEvents. We deliberately do not
 * use `setIgnoreMouseEvents(true, { forward: true })` — mousemove is not forwarded to
 * the renderer on Windows, so the window would stay click-through forever.
 *
 * Dragging is renderer-driven via IPC because a CSS `-webkit-app-region: drag` strip
 * would conflict with the passthrough toggling.
 */
const DesktopPet: React.FC = () => {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [bounce, setBounce] = useState(false)
  const [status, setStatus] = useState<PetStatus>('idle')
  const [bubble, setBubble] = useState<Bubble | null>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatInput, setChatInput] = useState('')
  const [chatBusy, setChatBusy] = useState(false)

  const imgRef = useRef<HTMLImageElement>(null)
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const maskRef = useRef<{ data: Uint8ClampedArray; w: number; h: number } | null>(null)
  const inputLockRef = useRef(false)
  const dragRef = useRef({ active: false, moved: false, startX: 0, startY: 0 })
  const bounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Operations currently in flight. The pet stays busy while this is non-empty. */
  const activeOps = useRef(new Set<string>())

  /**
   * Rasterise the sprite's alpha channel into a coarse grid covering the window and
   * hand it to the main process, which uses it for cursor hit-testing. Recomputed on
   * image load and on resize, because the grid is relative to the client area.
   */
  const sendHitMask = useCallback(() => {
    const img = imgRef.current
    const mask = maskRef.current
    const vw = window.innerWidth
    const vh = window.innerHeight
    if (!img || !mask || !vw || !vh) return
    const rect = img.getBoundingClientRect()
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
    }
    image.src = petImage
  }, [sendHitMask])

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
      if (clickTimer.current) clearTimeout(clickTimer.current)
    }
  }, [])

  /** One-shot AI chat, reusing the user's current default model (no new topic). */
  const askPet = async (question: string) => {
    setChatBusy(true)
    setChatOpen(false)
    setStatus('busy')
    setBubble({ text: '···', kind: 'info' })
    try {
      const model = await readDefaultModel()
      if (!model) throw new Error(t('error.model.not_exists'))
      const { text } = await ipcApi.request('ai.text.generate', {
        uniqueModelId: model.id,
        reasoningEffort: 'none',
        system: t('pet.chat.system_prompt'),
        prompt: question
      })
      settle('done', text || t('pet.chat.empty'), 'done')
    } catch (error) {
      settle('error', getErrorMessage(error), 'error')
    } finally {
      setChatBusy(false)
      setChatInput('')
    }
  }

  /** Single click opens chat; delayed so a double-click can cancel it. */
  const handleClick = () => {
    if (clickTimer.current) clearTimeout(clickTimer.current)
    clickTimer.current = setTimeout(() => {
      playBounce()
      setInputLock(true) // keep the window interactive while the input is open
      setChatOpen(true)
    }, 220)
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

  /** True when the cursor is over an opaque pixel of the sprite. */
  const isOverPet = (clientX: number, clientY: number): boolean => {
    const img = imgRef.current
    const mask = maskRef.current
    if (!img || !mask) return true // be conservative until the mask is ready
    const rect = img.getBoundingClientRect()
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

  const playBounce = () => {
    setBounce(true)
    if (bounceTimer.current) clearTimeout(bounceTimer.current)
    bounceTimer.current = setTimeout(() => setBounce(false), 420)
  }

  const settle = (next: 'done' | 'error', text: string, kind: Bubble['kind']) => {
    setStatus(next)
    setBubble({ text, kind })
    if (statusTimer.current) clearTimeout(statusTimer.current)
    statusTimer.current = setTimeout(() => {
      setStatus('idle')
      setBubble(null)
    }, STATE_HOLD_MS[next])
  }

  // App activity drives the pet's mood. The hook keeps the handler fresh, so `t`
  // always resolves against the current language.
  useIpcOn('desktop_pet.trace_progress', (event) => {
    const { id, phase, label, fraction, detail } = event

    if (phase === 'start' || phase === 'progress') {
      activeOps.current.add(id)
      setStatus('busy')
      setBubble({ text: busyText(label, fraction), kind: 'info' })
      if (statusTimer.current) clearTimeout(statusTimer.current)
      return
    }

    activeOps.current.delete(id)
    if (activeOps.current.size > 0) {
      // Other operations are still running — stay busy, keep their bubble.
      return
    }

    if (phase === 'done') {
      settle('done', t('pet.status.done'), 'done')
    } else {
      const reason = detail ? ` · ${detail}` : ''
      settle('error', `${t('pet.status.error')}${reason}`, 'error')
    }
  })

  const handleMouseDown = (event: React.MouseEvent) => {
    if (event.button !== 0 || menuOpen) return
    if (!isOverPet(event.clientX, event.clientY)) return
    dragRef.current = { active: true, moved: false, startX: event.screenX, startY: event.screenY }
    void ipcApi.request('desktop_pet.drag_start', { screenX: event.screenX, screenY: event.screenY })
  }

  const handleMouseMove = (event: React.MouseEvent) => {
    const drag = dragRef.current
    if (!drag.active) return
    if (
      Math.abs(event.screenX - drag.startX) > DRAG_THRESHOLD ||
      Math.abs(event.screenY - drag.startY) > DRAG_THRESHOLD
    ) {
      drag.moved = true
    }
    void ipcApi.request('desktop_pet.drag_move', { screenX: event.screenX, screenY: event.screenY })
  }

  const handleMouseUp = (event: React.MouseEvent) => {
    const drag = dragRef.current
    if (!drag.active) return
    void ipcApi.request('desktop_pet.drag_end')
    drag.active = false
    if (!drag.moved && !chatOpen) handleClick()
    event.stopPropagation()
  }

  const closeMenu = () => {
    setMenuOpen(false)
    if (!chatOpen) setInputLock(false)
  }

  const closeChat = () => {
    setChatOpen(false)
    setChatInput('')
    if (!menuOpen) setInputLock(false)
  }

  const handleContextMenu = (event: React.MouseEvent) => {
    event.preventDefault()
    if (!menuOpen) setInputLock(true)
    setMenuOpen((open) => !open)
  }

  const animation =
    status === 'busy'
      ? 'pet-busy'
      : status === 'done'
        ? 'pet-done'
        : status === 'error'
          ? 'pet-error'
          : bounce
            ? 'pet-bounce'
            : 'pet-idle'

  return (
    <div
      className="pet-root"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}>
      {bubble && !chatOpen && (
        <div className={`pet-bubble pet-bubble-${bubble.kind}`} title={bubble.text}>
          {bubble.text}
        </div>
      )}

      {chatOpen && (
        <div className="pet-chat" onMouseDown={(e) => e.stopPropagation()}>
          <div className="pet-chat-head">
            <span>{t('pet.chat.title')}</span>
            <button className="pet-chat-close" onClick={closeChat} aria-label="close">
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
            className="pet-chat-send"
            disabled={!chatInput.trim() || chatBusy}
            onClick={() => void askPet(chatInput.trim())}>
            {chatBusy ? '···' : t('pet.chat.send')}
          </button>
        </div>
      )}

      <div className={animation}>
        <img
          ref={imgRef}
          src={petImage}
          alt="desktop pet"
          draggable={false}
          className="pet-sprite"
        />
      </div>

      {menuOpen && (
        <div className="pet-menu">
          <button className="pet-menu-item" onClick={() => { closeMenu(); void ipcApi.request('desktop_pet.open_main_window') }}>
            {t('pet.menu.open_main')}
          </button>
          <button
            className="pet-menu-item"
            onClick={() => {
              closeMenu()
              void ipcApi.request('desktop_pet.hide')
            }}>
            {t('pet.menu.hide')}
          </button>
          <button className="pet-menu-item" onClick={() => { closeMenu(); void ipcApi.request('desktop_pet.close') }}>
            {t('pet.menu.close')}
          </button>
        </div>
      )}
    </div>
  )
}

/** One-line activity caption shown in the bubble while a task is running. */
function busyText(label: string, fraction?: number): string {
  const pct = typeof fraction === 'number' ? ` ${Math.round(fraction * 100)}%` : ''
  return `${label}${pct}`
}

export default DesktopPet
