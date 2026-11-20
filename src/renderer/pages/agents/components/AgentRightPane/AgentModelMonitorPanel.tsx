import { useEffect, useMemo, useRef, useState } from 'react'

import { ipcApi } from '@renderer/ipc'

/**
 * Local model monitor pane.
 *
 * llama-server binds a different port per mount and reports the `.gguf` path as its model id,
 * so this panel never hardcodes an address: main discovers the running `llama-server.exe`
 * (PID + `--port`, falling back to the listening socket) and samples `/props`, `/slots`,
 * `/metrics` for us.
 */
const POLL_MS = 1500
const DISCOVERY_MS = 5000
const MAX_POINTS = 1200

type Target = { pid: number; port: number; model: string | null }

type Snapshot = {
  online: boolean
  target: Target | null
  metricsSupported: boolean
  error: string | null
  now: {
    gen: number | null
    prefill: number | null
    mtp: number | null
    ctxNow: number
    ctxTotal: number
    processing: number
    deferred: number
    tokTotal: number
    promptTotal: number
    pos0: number
    pos1: number
    cpu: number
    ramUsedGB: number
    ramTotalGB: number
    proc: { pid: number; memMB: number } | null
    params: Record<string, unknown>
    gpu: {
      index: number
      name: string
      memUsed: number
      memTotal: number
      util: number | null
      temp: number | null
      power: number | null
      pcieGen: string | null
      pcieWidth: string | null
      clkSm: number | null
      clkMem: number | null
    } | null
  } | null
}

type Point = { t: number; gen: number; gpu: number; ctx: number }

const fmt = (value: unknown, digits = 1): string => {
  const numeric = typeof value === 'number' ? value : Number.NaN
  if (!Number.isFinite(numeric)) return '—'
  return numeric.toFixed(digits)
}

function Sparkline({ points, color, max }: { points: number[]; color: string; max?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const parent = canvas?.parentElement
    if (!canvas || !parent) return

    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const width = parent.clientWidth
      const height = canvas.clientHeight || 96
      if (!width || !height) return
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      const context = canvas.getContext('2d')
      if (!context) return
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, width, height)

      const values = points.filter((value) => Number.isFinite(value))
      const ceiling = max ?? Math.max(10, ...values) * 1.15
      context.strokeStyle = 'rgba(148,163,184,0.18)'
      context.lineWidth = 1
      for (let i = 0; i <= 4; i += 1) {
        const y = 6 + ((height - 14) * i) / 4
        context.beginPath()
        context.moveTo(0, y)
        context.lineTo(width, y)
        context.stroke()
      }
      if (values.length < 2) return

      const px = (index: number) => (width * index) / (values.length - 1)
      const py = (value: number) => height - 8 - (Math.min(value, ceiling) / ceiling) * (height - 14)
      context.beginPath()
      values.forEach((value, index) =>
        index === 0 ? context.moveTo(px(index), py(value)) : context.lineTo(px(index), py(value))
      )
      context.strokeStyle = color
      context.lineWidth = 1.6
      context.stroke()
      context.fillStyle = color
      context.beginPath()
      context.arc(px(values.length - 1), py(values[values.length - 1]), 2.2, 0, Math.PI * 2)
      context.fill()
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
      <span className={`text-right font-mono text-xs ${wrap ? 'break-all' : ''}`}>{value}</span>
    </div>
  )
}

export function ModelMonitorPanel({ active }: { active: boolean }) {
  const [targets, setTargets] = useState<Target[]>([])
  const [port, setPort] = useState<number | null>(null)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [points, setPoints] = useState<Point[]>([])
  const [failure, setFailure] = useState<string | null>(null)

  // Discovery: llama-server may be started (and stopped) at any time on any port.
  useEffect(() => {
    if (!active) return
    let cancelled = false

    const discover = async () => {
      try {
        const result = await ipcApi.request('local_model.monitor_targets')
        if (cancelled) return
        setTargets(result.targets)
        setPort((current) =>
          current && result.targets.some((entry) => entry.port === current)
            ? current
            : (result.targets[0]?.port ?? null)
        )
      } catch (error) {
        if (!cancelled) setFailure(error instanceof Error ? error.message : String(error))
      }
    }

    void discover()
    const timer = setInterval(discover, DISCOVERY_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [active])

  // Sampling for the selected instance.
  useEffect(() => {
    if (!active || port === null) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    setPoints([])

    const pull = async () => {
      try {
        const next = await ipcApi.request('local_model.monitor_snapshot', { port })
        if (cancelled) return
        setSnapshot(next)
        setFailure(next.online ? null : next.error)
        if (next.online && next.now) {
          const now = next.now
          setPoints((current) =>
            [
              ...current,
              {
                t: Date.now(),
                gen: now.gen ?? 0,
                gpu: now.gpu?.util ?? 0,
                ctx: now.ctxTotal > 0 ? (now.ctxNow / now.ctxTotal) * 100 : 0
              }
            ].slice(-MAX_POINTS)
          )
        }
      } catch (error) {
        if (!cancelled) setFailure(error instanceof Error ? error.message : String(error))
      } finally {
        if (!cancelled) timer = setTimeout(pull, POLL_MS)
      }
    }

    void pull()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [active, port])

  const now = snapshot?.now
  const gpu = now?.gpu
  const online = Boolean(snapshot?.online)
  const modelName = useMemo(() => {
    const raw = snapshot?.target?.model ?? ''
    return raw.replace(/\.gguf$/i, '') || '—'
  }, [snapshot])

  const genSeries = useMemo(() => points.map((point) => point.gen), [points])
  const gpuSeries = useMemo(() => points.map((point) => point.gpu), [points])
  const ctxSeries = useMemo(() => points.map((point) => point.ctx), [points])

  const ramPct = now && now.ramTotalGB > 0 ? (now.ramUsedGB / now.ramTotalGB) * 100 : 0
  const params = now?.params ?? {}

  return (
    <div className="text-foreground flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4 text-sm">
      <div className="border-border-subtle flex flex-wrap items-center gap-2 border-b pb-2.5">
        <span className={`size-2 shrink-0 rounded-full ${online ? 'bg-success' : 'bg-error'}`} aria-hidden />
        <span className="truncate text-xs font-medium">{modelName}</span>
        {now ? (
          <span className="text-foreground-tertiary rounded-full border border-border-subtle px-2 py-0.5 text-[11px]">
            端口 {port} · PID {snapshot?.target?.pid ?? '—'}
          </span>
        ) : null}
        {targets.length > 1 ? (
          <select
            aria-label="选择本地模型实例"
            value={port ?? ''}
            onChange={(event) => setPort(Number(event.target.value))}
            className="border-border-subtle bg-card text-foreground ml-auto rounded-md border px-1.5 py-0.5 text-[11px]">
            {targets.map((entry) => (
              <option key={entry.port} value={entry.port}>
                {entry.port} · {entry.model ?? entry.pid}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-foreground-tertiary ml-auto text-[11px]">{online ? '运行中' : '未连接'}</span>
        )}
      </div>

      {!online ? (
        <div className="border-border-subtle bg-card rounded-xl border px-3.5 py-3 text-xs">
          {targets.length === 0 ? (
            <>
              <div className="font-medium">没有发现运行中的 llama-server</div>
              <div className="text-foreground-tertiary mt-1">
                面板会自己找进程和端口，启动本地模型后约 5 秒内自动连上，不需要填端口。
              </div>
              <div className="text-foreground-tertiary mt-1">
                想看到 tok/s 与 MTP，请给 llama-server 加 <code className="font-mono">--metrics</code> 启动参数。
              </div>
            </>
          ) : (
            <>
              <div className="font-medium">已发现实例，但连不上</div>
              <div className="text-foreground-tertiary mt-1 break-all font-mono">
                {failure ?? snapshot?.error ?? '—'}
              </div>
            </>
          )}
        </div>
      ) : null}

      {online && snapshot && !snapshot.metricsSupported ? (
        <div className="border-warning-border bg-warning-subtle rounded-xl border px-3.5 py-2.5 text-xs">
          llama-server 未开启 <code className="font-mono">--metrics</code>：生成速度、MTP
          与累计计数不可用，其余指标正常。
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
              className={
                gpu && gpu.memTotal > 0 && gpu.memUsed / gpu.memTotal > 0.9 ? 'bg-error h-full' : 'bg-warning h-full'
              }
              style={{ width: `${gpu && gpu.memTotal > 0 ? Math.min(100, (gpu.memUsed / gpu.memTotal) * 100) : 0}%` }}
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
          <Row label="内存" value={`${fmt(now?.ramUsedGB)} / ${fmt(now?.ramTotalGB)} GB (${fmt(ramPct, 0)}%)`} />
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
            <span>Token 生成速度</span>
            <span className="font-mono">峰值 {fmt(genSeries.length ? Math.max(...genSeries) : null)}</span>
          </div>
          <Sparkline points={genSeries} color="#35e0c8" />
        </div>
        <div className="bg-card rounded-xl border border-border-subtle px-3.5 py-3">
          <div className="text-foreground-tertiary mb-1 flex items-baseline justify-between text-[11px]">
            <span>GPU 利用率</span>
            <span className="font-mono">峰值 {fmt(gpuSeries.length ? Math.max(...gpuSeries) : null, 0)}%</span>
          </div>
          <Sparkline points={gpuSeries} color="#a78bfa" max={100} />
        </div>
      </div>

      <div className="bg-card rounded-xl border border-border-subtle px-3.5 py-3">
        <div className="text-foreground-tertiary mb-1 flex items-baseline justify-between text-[11px]">
          <span>上下文占用</span>
          <span className="font-mono">峰值 {fmt(ctxSeries.length ? Math.max(...ctxSeries) : null, 0)}%</span>
        </div>
        <Sparkline points={ctxSeries} color="#fbbf24" max={100} />
      </div>
    </div>
  )
}
