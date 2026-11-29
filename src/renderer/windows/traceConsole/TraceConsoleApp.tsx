import { ChevronDown, ChevronRight, Copy, Download, Pin, PinOff, Search, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Tooltip } from '@cherrystudio/ui'
import { useWindowInitData } from '@renderer/hooks/useWindowInitData'
import { ipcApi, useIpcOn } from '@renderer/ipc'
import { cn } from '@renderer/utils/style'
import {
  applyMessageProjectionUpdate,
  type MessageProjectionView,
  type TopicProjectionState
} from '@shared/ai/messageProjection'
import type { TraceConsoleInitData, TraceConsoleProgressEvent } from '@shared/types/traceConsole'

import {
  applyHistory,
  applyMessages,
  applyProgress,
  clearTraceLog,
  EMPTY_TRACE_LOG,
  formatTraceLogForClipboard,
  pushErrorLine,
  resolveTraceLogBody,
  resolveTraceLogLabel,
  settleTraceLog,
  type TraceLogLine,
  type TraceLogState
} from './traceLogModel'

type ProjectionView = MessageProjectionView<TopicProjectionState>

/**
 * Live part patches arrive in 80ms-coalesced bursts. A single trailing baseline refresh per
 * burst is cheaper than indexing every part id, and the log is rebuilt from the snapshot anyway.
 */
const BASELINE_REFRESH_MS = 200

/**
 * One row per log line. Reasoning rows render as prose, tool rows as a prompt line
 * (`$ command`) plus the result underneath — the "code box" reading the user asked for.
 */
function LogRow({ line, formatTime }: { line: TraceLogLine; formatTime: (at: number) => string }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)
  const multiline = line.text.includes('\n')
  const collapsible = multiline || line.text.length > 160

  const prefix =
    line.icon ?? (line.kind === 'tool' ? '$' : line.kind === 'result' ? '›' : line.kind === 'error' ? '!' : '·')
  const tone =
    line.kind === 'progress'
      ? 'text-amber-300'
      : line.kind === 'tool'
        ? 'text-sky-300'
        : line.kind === 'result'
          ? 'text-emerald-300/80'
          : line.kind === 'error'
            ? 'text-rose-400'
            : 'text-zinc-400'

  const label = resolveTraceLogLabel(line, t)
  const body = resolveTraceLogBody(line, t)

  return (
    <div className="group flex gap-2 py-[3px] leading-[1.55]">
      <span className="w-[52px] shrink-0 text-right text-[10px] text-zinc-600 tabular-nums select-none">
        {formatTime(line.at)}
      </span>
      <span className={cn('w-3 shrink-0 font-bold select-none', tone)}>{prefix}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <span className={cn('shrink-0 text-[11px] font-semibold', tone)}>{label}</span>
          {collapsible ? (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              className="mt-[1px] shrink-0 text-zinc-600 opacity-0 transition-opacity group-hover:opacity-100 hover:text-zinc-300"
              aria-label={expanded ? t('trace.console.action.collapse') : t('trace.console.action.expand')}>
              {expanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            </button>
          ) : null}
          <span
            className={cn(
              'min-w-0 break-words whitespace-pre-wrap',
              line.kind === 'thinking' ? 'text-zinc-300' : 'text-zinc-200',
              !expanded && collapsible && 'line-clamp-3'
            )}>
            {body}
            {line.streaming ? <span className="ml-[2px] inline-block animate-pulse text-zinc-500">▌</span> : null}
          </span>
        </div>
        {line.fraction !== undefined ? (
          <span className="mt-[3px] block h-[2px] w-full overflow-hidden rounded-full bg-zinc-800">
            <span
              className={cn(
                'block h-full rounded-full transition-[width] duration-200',
                line.kind === 'error' ? 'bg-red-500/70' : line.streaming ? 'bg-sky-500/70' : 'bg-emerald-500/70'
              )}
              style={{ width: `${Math.round(Math.min(1, Math.max(0, line.fraction)) * 100)}%` }}
            />
          </span>
        ) : null}
      </div>
    </div>
  )
}

function EmptyState({ hasTopic }: { hasTopic: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center text-zinc-600">
      <span className="text-[11px]">
        {hasTopic ? t('trace.console.empty.waiting') : t('trace.console.empty.unbound')}
      </span>
      <span className="text-[10px] leading-relaxed">
        {hasTopic ? t('trace.console.empty.hint') : t('trace.console.empty.unboundHint')}
      </span>
    </div>
  )
}

export default function TraceConsoleApp() {
  const { t, i18n } = useTranslation()
  const init = useWindowInitData<TraceConsoleInitData>()
  const [log, setLog] = useState<TraceLogState>(EMPTY_TRACE_LOG)
  const [view, setView] = useState<ProjectionView | null>(null)
  const [pinned, setPinned] = useState(false)
  const [follow, setFollow] = useState(true)
  const [filter, setFilter] = useState<'all' | 'active' | 'failed'>('all')
  const [query, setQuery] = useState('')

  const scrollRef = useRef<HTMLDivElement>(null)
  /** Latest projection view, so the event handler can fold patches without re-subscribing. */
  const viewRef = useRef<ProjectionView | null>(null)
  /** The live subscription. `ai.projection.changed` is window-wide, so events must be matched. */
  const subscriptionRef = useRef<string | null>(null)
  /** Target the log belongs to — a baseline re-fetch must not wipe rows or the clear mark. */
  const targetRef = useRef<string | null>(null)
  /** Re-runs the attach effect to fetch a fresh baseline when a patch cannot be applied. */
  const [baselineEpoch, setBaselineEpoch] = useState(0)
  const topicId = init?.topicId ?? null
  const targetKey = init?.stableId ?? null
  const language = i18n.language

  /** One formatter for the list and the clipboard, so the copy matches what is on screen. */
  const formatTime = useCallback(
    (at: number) => new Date(at).toLocaleTimeString(language, { hour12: false }),
    [language]
  )

  const acceptView = useCallback((next: ProjectionView | null) => {
    viewRef.current = next
    setView(next)
  }, [])

  /** A pending baseline refresh, so a burst of live part patches costs one attach. */
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestBaseline = useCallback(() => {
    if (refreshTimerRef.current !== null) return
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null
      setBaselineEpoch((epoch) => epoch + 1)
    }, BASELINE_REFRESH_MS)
  }, [])
  useEffect(
    () => () => {
      if (refreshTimerRef.current !== null) clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = null
    },
    []
  )

  /**
   * Progress that happened before this window existed is delivered with the init data —
   * folded once per window, so opening the console mid-download shows the rows that are
   * already running instead of an empty log.
   */
  const replayedRef = useRef(false)
  useEffect(() => {
    if (replayedRef.current) return
    replayedRef.current = true
    const replay = init?.progress
    if (!replay?.length) return
    setLog((current) => replay.reduce((state, event) => applyProgress(state, event), current))
  }, [init])

  /**
   * Attach to the conversation's message projection.
   *
   * Why not `ai.stream.attach`: an agent (pi) turn publishes its reasoning and tool calls
   * as whole `parts` snapshots through the projection, not as `ai.stream.chunk` deltas —
   * the only chunks it emits are `message-metadata`. The projection is also the one channel
   * that works *before* a turn starts: `attach` here creates/joins the topic projection and
   * subscribes, so a console opened ahead of time still sees the next turn, whereas a stream
   * attach on a topic with no live stream registers no listener at all.
   */
  useEffect(() => {
    if (!topicId) return
    let cancelled = false
    const subscriptionId = crypto.randomUUID()
    subscriptionRef.current = subscriptionId

    // Only a *new* target starts empty. Re-attaching after a revision gap must keep the
    // rows (and the clear mark) the user already has — that recovery is invisible otherwise.
    if (targetRef.current !== targetKey) {
      targetRef.current = targetKey
      setLog(EMPTY_TRACE_LOG)
      acceptView(null)
      setFollow(true)
    }

    /**
     * Backfill saved turns *before* attaching.
     *
     * Both writers target the same log and `upsert` appends on first sight, so the order of
     * these two steps is what keeps history above live rows. Requesting them in parallel
     * would let a fast first patch land first and leave the log out of order.
     */
    const backfill = async () => {
      try {
        const history = await ipcApi.request('trace_console.history', { topicId })
        if (cancelled || !history.entries.length) return
        setLog((current) => applyHistory(current, history.entries))
      } catch {
        // A conversation with no stored parts yet is not an error worth a row here.
      }
    }

    const attach = () => {
      void ipcApi
        .request('ai.projection.attach', { target: { kind: 'topic', topicId }, subscriptionId })
        .then((baseline) => {
          if (cancelled) return
          // The attach route is shared with child projections; a topic target always
          // answers with a topic view, so anything else means the target drifted.
          const topicView = baseline && baseline.kind === 'topic' ? baseline : null
          acceptView(topicView)
          if (topicView) setLog((current) => applyMessages(current, topicView.messages))
        })
        .catch((error: unknown) => {
          if (cancelled) return
          setLog((current) => pushErrorLine(current, error instanceof Error ? error.message : String(error)))
        })
    }

    void backfill().then(() => {
      if (!cancelled) attach()
    })

    return () => {
      cancelled = true
      if (subscriptionRef.current === subscriptionId) subscriptionRef.current = null
      void ipcApi
        .request('ai.projection.detach', { target: { kind: 'topic', topicId }, subscriptionId })
        .catch(() => undefined)
    }
  }, [topicId, targetKey, baselineEpoch, acceptView])

  useIpcOn('ai.projection.changed', (payload) => {
    if (!topicId) return
    // Re-targeting leaves a window where the retired subscription is still delivering.
    // Folding its patch onto the new view would land on a revision it does not belong to,
    // which reads as the log randomly resetting itself.
    if (payload.subscriptionId !== subscriptionRef.current) return
    const update = payload.update
    // `applyMessageProjectionUpdate` checks kind and revision but not the topic, so a
    // same-shaped update for another conversation would otherwise be folded in.
    if (update.kind !== 'topic' || update.topicId !== topicId) return
    const current = viewRef.current
    // A gap or a foreign kind can only be recovered from a new baseline, never partially.
    if (!current) return
    // Canonical turns publish most of their content as live *part* patches (agent reasoning and
    // tool calls are never sent as whole-message updates). Folding those needs a part index this
    // console deliberately does not keep, and the log ignores prose anyway, so one debounced
    // baseline refresh per burst recovers the same snapshot for free.
    if (update.type === 'parts') {
      requestBaseline()
      return
    }
    const next = applyMessageProjectionUpdate(current, update)
    if (!next) {
      setBaselineEpoch((epoch) => epoch + 1)
      return
    }
    acceptView(next)
    setLog((state) => applyMessages(state, next.messages))
  })

  // Download/install progress is not part of a turn: it arrives on its own channel and is
  // folded by operation id, so a download emitting hundreds of updates still occupies
  // exactly one row. Works even before a conversation is bound.
  useIpcOn('trace_console.progress', (event: TraceConsoleProgressEvent) => {
    setLog((state) => applyProgress(state, event))
  })

  const status = useMemo<'idle' | 'attached' | 'done' | 'error'>(() => {
    const executions = view?.executions ?? []
    if (executions.some((execution) => execution.status === 'active')) return 'attached'
    if (executions.length === 0) return 'idle'
    return executions.some((execution) => execution.status === 'error' || execution.status === 'unresolved')
      ? 'error'
      : 'done'
  }, [view])

  // A finished run must not leave a row blinking forever.
  useEffect(() => {
    if (status !== 'done') return
    setLog((current) => settleTraceLog(current))
  }, [status])

  // Stick to the bottom while the user has not scrolled away.
  //
  // The trigger is the state object, not `lines.length`: a reasoning row grows in place
  // while it streams without ever adding a row, so counting rows left the view pinned
  // above the very text it was supposed to follow.
  useLayoutEffect(() => {
    if (!follow) return
    const node = scrollRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [log, follow])

  const onScroll = useCallback(() => {
    const node = scrollRef.current
    if (!node) return
    const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 24
    setFollow(atBottom)
  }, [])

  const lines = log.lines

  /**
   * What the list shows. The log itself stays intact — filtering is a view, so clearing or
   * exporting acts on everything while a long run is easy to read while it is still going.
   */
  const visibleLines = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return lines.filter((line) => {
      if (filter === 'active' && !line.streaming) return false
      if (filter === 'failed' && line.kind !== 'error') return false
      if (!needle) return true
      return `${line.label} ${line.text}`.toLowerCase().includes(needle)
    })
  }, [lines, filter, query])

  const title = init?.title ?? null
  const statusLabel =
    status === 'attached'
      ? t('trace.console.status.live')
      : status === 'done'
        ? t('trace.console.status.done')
        : status === 'error'
          ? t('trace.console.status.error')
          : t('trace.console.status.idle')

  // `w-full` is required: the global `#root` (styles/index.css) is a row flex container, so a
  // plain `flex flex-col` child shrinks to its content width instead of filling the window.
  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[#0b0e14] font-mono text-[12px] text-zinc-300">
      {/* Frameless drag strip. `-webkit-app-region: drag` moves the window; the buttons
          below re-enable pointer events with `no-drag`. */}
      <div
        className="flex h-9 shrink-0 items-center gap-2 border-b border-white/[0.06] bg-[#0e1119] px-3"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
        <span className="size-1.5 shrink-0 rounded-full bg-emerald-400/80" />
        <span className="truncate text-[11px] font-semibold text-zinc-300">{t('trace.console.label')}</span>
        {title ? <span className="truncate text-[10px] text-zinc-600">· {title}</span> : null}
        <span className="ml-1 shrink-0 rounded bg-white/[0.06] px-1.5 py-[1px] text-[9px] text-zinc-500">
          {statusLabel}
        </span>

        <div className="ml-auto flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
          <Tooltip content={t('trace.console.action.copyAll')} placement="bottom" delay={400} asChild>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(formatTraceLogForClipboard(lines, t, formatTime))
              }}
              className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
              aria-label={t('trace.console.action.copyAll')}>
              <Copy className="size-3.5" />
            </button>
          </Tooltip>
          <Tooltip content={t('trace.console.action.export')} placement="bottom" delay={400} asChild>
            <button
              type="button"
              onClick={() => {
                // A plain Blob download: the console is a normal window, so no IPC round
                // trip or new main-process surface is needed to save its text.
                const text = formatTraceLogForClipboard(visibleLines, t, formatTime)
                const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
                const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
                const anchor = document.createElement('a')
                anchor.href = url
                anchor.download = `trace-${stamp}.txt`
                anchor.click()
                URL.revokeObjectURL(url)
              }}
              className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
              aria-label={t('trace.console.action.export')}>
              <Download className="size-3.5" />
            </button>
          </Tooltip>
          <Tooltip content={t('trace.console.action.clear')} placement="bottom" delay={400} asChild>
            <button
              type="button"
              onClick={() => {
                setLog(clearTraceLog)
                setFollow(true)
              }}
              className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
              aria-label={t('trace.console.action.clear')}>
              <Trash2 className="size-3.5" />
            </button>
          </Tooltip>
          <Tooltip
            content={pinned ? t('trace.console.action.unpin') : t('trace.console.action.pin')}
            placement="bottom"
            delay={400}
            asChild>
            <button
              type="button"
              onClick={() => {
                const next = !pinned
                setPinned(next)
                void ipcApi.request('trace_console.set_pin', { isPinned: next }).catch(() => undefined)
              }}
              className={cn(
                'rounded p-1 hover:bg-white/[0.06]',
                pinned ? 'text-sky-300' : 'text-zinc-500 hover:text-zinc-200'
              )}
              aria-label={pinned ? t('trace.console.action.unpin') : t('trace.console.action.pin')}>
              {pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
            </button>
          </Tooltip>
          <Tooltip content={t('trace.console.action.close')} placement="bottom" delay={400} asChild>
            <button
              type="button"
              onClick={() => {
                void ipcApi.request('trace_console.close').catch(() => undefined)
              }}
              className="rounded p-1 text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300"
              aria-label={t('trace.console.action.close')}>
              <X className="size-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="flex h-7 shrink-0 items-center gap-1 border-b border-white/[0.06] bg-[#0c0f16] px-2">
        {(['all', 'active', 'failed'] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setFilter(option)}
            className={cn(
              'rounded px-1.5 py-[1px] text-[10px]',
              filter === option ? 'bg-white/[0.1] text-zinc-200' : 'text-zinc-500 hover:text-zinc-300'
            )}>
            {t(`trace.console.filter.${option}`)}
          </button>
        ))}
        <label className="ml-2 flex min-w-0 flex-1 items-center gap-1 rounded bg-white/[0.04] px-1.5">
          <Search className="size-3 shrink-0 text-zinc-600" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('trace.console.filter.search')}
            className="min-w-0 flex-1 bg-transparent py-[2px] text-[10px] text-zinc-300 placeholder:text-zinc-600 focus:outline-none"
          />
        </label>
      </div>

      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {lines.length === 0 ? (
          <EmptyState hasTopic={!!topicId} />
        ) : visibleLines.length === 0 ? (
          <div className="flex h-full items-center justify-center text-[11px] text-zinc-600">
            {t('trace.console.filter.empty')}
          </div>
        ) : (
          visibleLines.map((line) => <LogRow key={line.id} line={line} formatTime={formatTime} />)
        )}
      </div>

      <div className="flex h-6 shrink-0 items-center gap-3 border-t border-white/[0.06] bg-[#0e1119] px-3 text-[10px] text-zinc-600">
        <span>
          {visibleLines.length === lines.length
            ? t('trace.console.footer.lines', { lines: lines.length })
            : t('trace.console.footer.linesFiltered', { shown: visibleLines.length, lines: lines.length })}
        </span>
        {!follow ? (
          <button
            type="button"
            onClick={() => {
              setFollow(true)
              const node = scrollRef.current
              if (node) node.scrollTop = node.scrollHeight
            }}
            className="text-sky-400 hover:underline">
            {t('trace.console.footer.jump')}
          </button>
        ) : (
          <span>{t('trace.console.footer.follow')}</span>
        )}
        {init?.traceId ? (
          <span className="ml-auto truncate">{t('trace.console.footer.trace', { id: init.traceId.slice(0, 8) })}</span>
        ) : null}
      </div>
    </div>
  )
}
