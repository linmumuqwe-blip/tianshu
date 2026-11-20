import { useEffect, useMemo, useRef, useState } from 'react'

/**
 * Local model monitor pane.
 *
 * Data contract comes from the standalone dashboard served on 127.0.0.1:18090:
 *   GET /api/snapshot?since=<ms>  ->  { online, uptime, now: {...}, series: [[t, gen, prefill, ctxPct, mtp,
 *   gpuUtil, vramPct, temp, power], ...] }
 * The response carries `Access-Control-Allow-Origin: *`, so the renderer fetches it directly.
 */
const MONITOR_ORIGIN = 'http://127.0.0.1:18090'
const MAX_POINTS = 1800
const POLL_MS = 1500

type Snapshot = {
  online: boolean
  uptime?: number
  now?: {
    model?: { alias?: string; ftype?: string; path?: string }
    ctxTotal?: number
    ctxNow?: number
    ctxPct?: number
    gen?: number | null
    prefill?: number | null
    mtp?: number | null
    gpu?: {
      index?: number
      name?: string
      memUsed?: number
      memTotal?: number
      util?: number
      temp?: number
      power?: number
      pcieGen?: number
      pcieWidth?: number
      clkSm?: number
      clkMem?: number
    }
    cpu?: number
    ramUsedGB?: number
    ramTotalGB?: number
    proc?: { memMB?: number; pid?: number }
    processing?: number
    deferred?: number
    tokTotal?: number
    promptTotal?: number
    pos0?: number
    pos1?: number
    slot?: { params?: Record<string, unknown> }
  }
  series?: number[][]
}

type Point = number[]

const fmt = (value: unknown, digits = 1): string => {
  const n = typeof value === 'number' ? value : Number.NaN
  if (!Number.isFinite(n)) return '—'
  return n.toFixed(digits)
}

function Sparkline({ points, color, max }: { points: number[]; color: string; max?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const parent = canvas.parentElement
    if (!parent) return

    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const width = parent.clientWidth
      const height = canvas.clientHeight || 96
      if (!width || !height) return
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)

      const values = points.filter((v) => Number.isFinite(v))
      const hi = max ?? Math.max(10, ...values) * 1.15
      ctx.strokeStyle = 'rgba(148,163,184,0.18)'
      ctx.lineWidth = 1
      for (let i = 0; i <= 4; i += 1) {
        const y = 6 + ((height - 14) * i) / 4
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()
      }
      if (values.length < 2) return

      const px = (i: number) => (width * i) / (values.length - 1)
      const py = (v: number) => height - 8 - (Math.min(v, hi) / hi) * (height - 14)

      ctx.beginPath()
      values.forEach((v, i) => (i === 0 ? ctx.moveTo(px(i), py(v)) : ctx.lineTo(px(i), py(v))))
      ctx.strokeStyle = color
      ctx.lineWidth = 1.6
      ctx.stroke()

      const last = values[values.length - 1]
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(px(values.length - 1), py(last), 2.2, 0, Math.PI * 2)
      ctx.fill()
    }

    draw()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(draw)
    observer?.observe(parent)
    window.addEventListener('resize', draw)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', draw)
    }
  }, [points, color, max])

  return <canvas ref={canvasRef} className="h-24 w-full" />
}

function Metric({ label, value, unit, tone }: { label: string; value: string; unit?: string; tone?: string }) {
  return (
    <div className="bg-card rounded-xl border border-border-subtle px-3.5 py-3">
      <div className="text-foreground-tertiary text-[11px] tracking-wide">{label}</div>
      <div className={`mt-1 font-mono text-2xl leading-tight font-semibold ${tone ?? 'text-foreground'}`}>
        {value}
        {unit ? <small className="text-foreground-tertiary ml-1 text-xs font-normal">{unit}</small> : null}
      </div>
    </div>
  )
}

function Row({ label, value, wrap }: { label: string; value: string; wrap?: boolean }) {
  return (
    <div className="border-border-subtle flex items-baseline justify-between gap-3 border-b border-dashed py-1.5 last:border-b-0">
      <span className="text-foreground-tertiary shrink-0 text-xs">{label}</span>
      <span className={`font-mono text-xs text-right ${wrap ? 'break-all' : ''}`}>{value}</span>
    </div>
  )
}

export function ModelMonitorPanel({ active }: { active: boolean }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [series, setSeries] = useState<Point[]>([])
  const [error, setError] = useState<string | null>(null)
  const lastT = useRef(0)

  useEffect(() => {
    if (!active) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const pull = async () => {
      try {
        const response = await fetch(`${MONITOR_ORIGIN}/api/snapshot?since=${lastT.current}`, { cache: 'no-store' })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = (await response.json()) as Snapshot
        if (cancelled) return
        setSnapshot(data)
        setError(null)
        if (data.series?.length) {
          lastT.current = data.series[data.series.length - 1][0]
          setSeries((current) => [...current, ...data.series!].slice(-MAX_POINTS))
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause))
          setSnapshot((current) => (current ? { ...current, online: false } : { online: false }))
        }
      } finally {
        if (!cancelled) timer = setTimeout(pull, POLL_MS)
      }
    }

    void pull()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [active])

  const now = snapshot?.now
  const gpu = now?.gpu
  const online = Boolean(snapshot?.online)
  const modelName = useMemo(() => {
    const raw = (now?.model?.alias ?? '').trim() || (now?.model?.path ?? '').trim()
    return (
      raw
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.gguf$/i, '') || '—'
    )
  }, [now])

  const genSeries = useMemo(() => series.map((p) => p[1]).filter((v) => Number.isFinite(v)), [series])
  const gpuSeries = useMemo(() => series.map((p) => p[5]).filter((v) => Number.isFinite(v)), [series])
  const ctxSeries = useMemo(() => series.map((p) => p[3]).filter((v) => Number.isFinite(v)), [series])

  const vramPct = gpu?.memTotal ? ((gpu.memUsed ?? 0) / gpu.memTotal) * 100 : 0
  const params = now?.slot?.params ?? {}

  return (
    <div className="text-foreground flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2 border-border-subtle border-b pb-2.5">
        <span className={`size-2 shrink-0 rounded-full ${online ? 'bg-success' : 'bg-error'}`} aria-hidden />
        <span className="text-foreground-tertiary truncate rounded-full border border-border-subtle px-2 py-0.5 text-[11px]">
          {modelName}
          {now?.model?.ftype ? ` · ${String(now.model.ftype).toUpperCase()}` : ''}
        </span>
        <span className="text-foreground-tertiary rounded-full border border-border-subtle px-2 py-0.5 text-[11px]">
          上下文 {now?.ctxTotal ? `${Math.round(now.ctxTotal / 1024)}K` : '—'}
        </span>
        <span className="text-foreground-tertiary ml-auto text-[11px]">{online ? '运行中' : '监控服务未启动'}</span>
      </div>

      {error && !online ? (
        <div className="rounded-xl border border-error-border bg-error-subtle px-3.5 py-3 text-xs">
          无法连接 {MONITOR_ORIGIN}
          <div className="text-foreground-tertiary mt-1 break-all font-mono">{error}</div>
          <div className="text-foreground-tertiary mt-1">请先启动本地模型监控服务（18090 端口）。</div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Metric label="Token 生成速度" value={fmt(now?.gen)} unit="tok/s" />
        <Metric label="预填充速度" value={fmt(now?.prefill)} unit="tok/s" />
        <Metric
          label="上下文占用"
          value={String(now?.ctxNow ?? 0)}
          unit={`/ ${now?.ctxTotal ? `${Math.round(now.ctxTotal / 1024)}K` : '—'}`}
        />
        <Metric
          label="MTP 接受率"
          value={fmt(now?.mtp)}
          unit="%"
          tone={
            typeof now?.mtp === 'number'
              ? now.mtp >= 70
                ? 'text-success'
                : now.mtp >= 50
                  ? 'text-warning'
                  : 'text-error'
              : undefined
          }
        />
      </div>

      <div className="grid gap-2.5 xl:grid-cols-2">
        <div className="bg-card rounded-xl border border-border-subtle px-3.5 py-3">
          <div className="text-foreground-tertiary mb-2 flex items-baseline justify-between text-[11px] tracking-wide">
            <span>GPU</span>
            <span className="font-mono">
              #{gpu?.index ?? '—'} {(gpu?.name ?? '').replace('NVIDIA GeForce ', '')}
            </span>
          </div>
          <div className="font-mono text-xl font-semibold">
            {gpu?.memUsed ?? '—'}{' '}
            <small className="text-foreground-tertiary text-xs">/ {gpu?.memTotal ?? '—'} MiB</small>
          </div>
          <div className="bg-accent mt-2 h-1.5 overflow-hidden rounded">
            <div
              className={vramPct > 90 ? 'bg-error h-full' : 'bg-warning h-full'}
              style={{ width: `${Math.min(100, Math.max(0, vramPct))}%` }}
            />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="bg-accent/60 rounded-lg py-1.5">
              <div className="text-foreground-tertiary text-[10px]">利用率</div>
              <div className="font-mono text-sm">{fmt(gpu?.util, 0)}%</div>
            </div>
            <div className="bg-accent/60 rounded-lg py-1.5">
              <div className="text-foreground-tertiary text-[10px]">温度</div>
              <div className="font-mono text-sm">{fmt(gpu?.temp, 0)}°C</div>
            </div>
            <div className="bg-accent/60 rounded-lg py-1.5">
              <div className="text-foreground-tertiary text-[10px]">功耗</div>
              <div className="font-mono text-sm">{fmt(gpu?.power, 0)}W</div>
            </div>
          </div>
          <div className="mt-2">
            <Row label="PCIe" value={`${gpu?.pcieGen ?? '?'} × ${gpu?.pcieWidth ?? '?'}`} />
            <Row label="时钟" value={`${gpu?.clkSm ?? '—'} / ${gpu?.clkMem ?? '—'} MHz`} />
          </div>
        </div>

        <div className="bg-card rounded-xl border border-border-subtle px-3.5 py-3">
          <Row label="CPU" value={`${fmt(now?.cpu, 0)} %`} />
          <Row label="内存" value={`${fmt(now?.ramUsedGB)} / ${fmt(now?.ramTotalGB)} GB`} />
          <Row label="llama-server 内存" value={now?.proc ? `${now.proc.memMB} MB · PID ${now.proc.pid}` : '—'} />
          <Row label="请求（处理 / 排队）" value={`${now?.processing ?? 0} / ${now?.deferred ?? 0}`} />
          <Row label="累计生成 / 预填充" value={`${now?.tokTotal ?? 0} / ${now?.promptTotal ?? 0}`} />
          <Row label="草稿位命中（pos0 / pos1）" value={`${now?.pos0 ?? 0} / ${now?.pos1 ?? 0}`} />
          <Row
            label="采样参数"
            value={`T ${fmt(params.temperature, 2)} · top_p ${fmt(params.top_p, 2)} · top_k ${String(params.top_k ?? '—')}`}
            wrap
          />
        </div>
      </div>

      <div className="grid gap-2.5 xl:grid-cols-2">
        <div className="bg-card rounded-xl border border-border-subtle px-3.5 py-3">
          <div className="text-foreground-tertiary mb-1 flex items-baseline justify-between text-[11px]">
            <span>Token 生成速度 · 30 分钟</span>
            <span className="font-mono">峰值 {fmt(genSeries.length ? Math.max(...genSeries) : null)}</span>
          </div>
          <Sparkline points={genSeries} color="#35e0c8" />
        </div>
        <div className="bg-card rounded-xl border border-border-subtle px-3.5 py-3">
          <div className="text-foreground-tertiary mb-1 flex items-baseline justify-between text-[11px]">
            <span>GPU 利用率 · 30 分钟</span>
            <span className="font-mono">峰值 {fmt(gpuSeries.length ? Math.max(...gpuSeries) : null, 0)}%</span>
          </div>
          <Sparkline points={gpuSeries} color="#a78bfa" max={100} />
        </div>
      </div>

      <div className="bg-card rounded-xl border border-border-subtle px-3.5 py-3">
        <div className="text-foreground-tertiary mb-1 flex items-baseline justify-between text-[11px]">
          <span>上下文占用 · 30 分钟</span>
          <span className="font-mono">峰值 {fmt(ctxSeries.length ? Math.max(...ctxSeries) : null, 0)}%</span>
        </div>
        <Sparkline points={ctxSeries} color="#fbbf24" max={100} />
      </div>
    </div>
  )
}
