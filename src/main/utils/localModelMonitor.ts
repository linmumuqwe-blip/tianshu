import { execFile } from 'node:child_process'
import os from 'node:os'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const FETCH_TIMEOUT_MS = 1500
const DISCOVERY_TTL_MS = 3000

export interface LocalModelTarget {
  pid: number
  port: number
  model: string | null
}

export interface LocalModelSnapshot {
  online: boolean
  target: LocalModelTarget | null
  /** `/metrics` is only served when llama-server was started with `--metrics`. */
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

interface CounterState {
  tok: number
  sec: number
  ptok: number
  psec: number
  draft: number
  acc: number
  at: number
}

interface Rate {
  gen: number | null
  prefill: number | null
  mtp: number | null
}

const counters = new Map<number, CounterState>()
const rates = new Map<number, Rate>()
const props = new Map<number, { ctxTotal: number; model: string | null }>()
let prevCpu = os.cpus()
let discoveryCache: { at: number; targets: LocalModelTarget[] } | null = null

/** Prometheus text -> name{labels} -> value. */
function parseMetrics(text: string): Map<string, number> {
  const result = new Map<string, number>()
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const space = trimmed.lastIndexOf(' ')
    if (space < 1) continue
    const value = Number(trimmed.slice(space + 1))
    if (!Number.isFinite(value)) continue
    result.set(trimmed.slice(0, space), value)
  }
  return result
}

function metric(map: Map<string, number>, key: string): number {
  return map.get(key) ?? 0
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()) as T
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return await response.text()
}

function parsePort(commandLine: string): number | null {
  const match = commandLine.match(/--port[=\s]+(\d{2,5})/) ?? commandLine.match(/-p[=\s]+(\d{2,5})/)
  if (match) return Number(match[1])
  const hostMatch = commandLine.match(/--host[=\s]+\S+:(\d{2,5})/)
  if (hostMatch) return Number(hostMatch[1])
  return null
}

function modelFromCommandLine(commandLine: string): string | null {
  const match = commandLine.match(/(?:-m|--model)[=\s]+"([^"]+)"/) ?? commandLine.match(/(?:-m|--model)[=\s]+(\S+)/)
  if (!match?.[1]) return null
  return match[1].split(/[\\/]/).pop() ?? null
}

/** Listens on TCP and reports the owning PID -> ports, used when the command line has no `--port`. */
async function listeningPortsByPid(): Promise<Map<number, number[]>> {
  const result = new Map<number, number[]>()
  try {
    const { stdout } = await exec('netstat', ['-ano', '-p', 'tcp'], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 })
    for (const line of stdout.split('\n')) {
      const parts = line.trim().split(/\s+/)
      if (parts.length < 5) continue
      if (parts[0] !== 'TCP' || parts[3] !== 'LISTENING') continue
      const port = Number(parts[1].split(':').pop())
      const pid = Number(parts[4])
      if (!Number.isFinite(port) || !Number.isFinite(pid) || port <= 0) continue
      const list = result.get(pid) ?? []
      list.push(port)
      result.set(pid, list)
    }
  } catch {
    // netstat is best-effort; the command-line port usually exists.
  }
  return result
}

async function discoverTargetsUncached(): Promise<LocalModelTarget[]> {
  let processes: Array<{ pid: number; commandLine: string }> = []
  try {
    const script =
      'Get-CimInstance Win32_Process -Filter "Name=\'llama-server.exe\'" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress'
    const { stdout } = await exec('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024
    })
    const trimmed = stdout.trim()
    if (trimmed) {
      const parsed = JSON.parse(trimmed) as
        | { ProcessId: number; CommandLine: string }
        | Array<{ ProcessId: number; CommandLine: string }>
      processes = (Array.isArray(parsed) ? parsed : [parsed]).map((entry) => ({
        pid: Number(entry.ProcessId),
        commandLine: entry.CommandLine ?? ''
      }))
    }
  } catch {
    return []
  }

  if (processes.length === 0) return []

  const portsByPid = await listeningPortsByPid()
  const targets: LocalModelTarget[] = []
  for (const process of processes) {
    const fromArgs = parsePort(process.commandLine)
    const fromSockets = (portsByPid.get(process.pid) ?? []).find((port) => port >= 1024)
    const port = fromArgs ?? fromSockets
    if (!port) continue
    targets.push({ pid: process.pid, port, model: modelFromCommandLine(process.commandLine) })
  }
  return targets
}

export async function listLocalModelTargets(): Promise<LocalModelTarget[]> {
  if (discoveryCache && Date.now() - discoveryCache.at < DISCOVERY_TTL_MS) return discoveryCache.targets
  const targets = await discoverTargetsUncached()
  discoveryCache = { at: Date.now(), targets }
  return targets
}

async function readGpu() {
  try {
    const { stdout } = await exec(
      'nvidia-smi',
      [
        '--query-gpu=index,name,memory.total,memory.used,utilization.gpu,temperature.gpu,power.draw,pcie.link.gen.current,pcie.link.width.current,clocks.sm,clocks.mem',
        '--format=csv,noheader,nounits'
      ],
      { windowsHide: true, timeout: 2000 }
    )
    const line = stdout.trim().split(/\r?\n/)[0]
    if (!line) return null
    const parts = line.split(',').map((part) => part.trim())
    const num = (index: number): number | null => {
      const value = Number(parts[index])
      return Number.isFinite(value) ? value : null
    }
    return {
      index: num(0) ?? 0,
      name: parts[1] ?? '',
      memUsed: num(3) ?? 0,
      memTotal: num(2) ?? 0,
      util: num(4),
      temp: num(5),
      power: num(6),
      pcieGen: parts[7] ?? null,
      pcieWidth: parts[8] ?? null,
      clkSm: num(9),
      clkMem: num(10)
    }
  } catch {
    return null
  }
}

function readCpu(): number {
  const current = os.cpus()
  let busy = 0
  let total = 0
  for (let i = 0; i < current.length; i += 1) {
    const now = current[i].times
    const before = prevCpu[i]?.times ?? now
    const delta =
      now.user +
      now.nice +
      now.sys +
      now.idle +
      now.irq -
      (before.user + before.nice + before.sys + before.idle + before.irq)
    const idle = now.idle - before.idle
    total += delta
    busy += delta - idle
  }
  prevCpu = current
  return total > 0 ? Math.round((busy / total) * 1000) / 10 : 0
}

async function readProcess(pid: number): Promise<{ pid: number; memMB: number } | null> {
  try {
    const { stdout } = await exec('tasklist', ['/fi', `PID eq ${pid}`, '/fo', 'csv', '/nh'], { windowsHide: true })
    const line = stdout.trim().split(/\r?\n/)[0] ?? ''
    const fields = line.split('","').map((field) => field.replace(/^"|"$/g, '').trim())
    if (fields.length < 5) return null
    const memKb = Number(String(fields[4]).replace(/[^\d]/g, ''))
    return { pid, memMB: Math.round((memKb / 1024) * 10) / 10 }
  } catch {
    return null
  }
}

function computeRates(port: number, metrics: Map<string, number>): Rate {
  const previous = counters.get(port)
  const tok = metric(metrics, 'llamacpp:tokens_predicted_total')
  const sec = metric(metrics, 'llamacpp:tokens_predicted_seconds_total')
  const ptok = metric(metrics, 'llamacpp:prompt_tokens_total')
  const psec = metric(metrics, 'llamacpp:prompt_seconds_total')
  const draft = metric(metrics, 'llamacpp:spec_decode_num_draft_tokens_total')
  const acc = metric(metrics, 'llamacpp:spec_decode_num_accepted_tokens_total')
  const now = Date.now()
  counters.set(port, { tok, sec, ptok, psec, draft, acc, at: now })

  if (!previous) return rates.get(port) ?? { gen: null, prefill: null, mtp: null }

  const elapsed = (now - previous.at) / 1000
  if (elapsed <= 0) return rates.get(port) ?? { gen: null, prefill: null, mtp: null }

  const gen = tok > previous.tok ? (tok - previous.tok) / elapsed : null
  const prefill = ptok > previous.ptok ? (ptok - previous.ptok) / elapsed : null
  const draftDelta = draft - previous.draft
  const accDelta = acc - previous.acc
  const mtp = draftDelta > 0 ? (accDelta / draftDelta) * 100 : null
  const rate: Rate = {
    gen: gen === null ? null : Math.round(gen * 10) / 10,
    prefill: prefill === null ? null : Math.round(prefill * 10) / 10,
    mtp: mtp === null ? null : Math.round(mtp * 10) / 10
  }
  rates.set(port, rate)

  // Keep the cumulative seconds as a sanity signal for the next round.
  void sec
  void psec
  return rate
}

export async function sampleLocalModel(port: number): Promise<LocalModelSnapshot> {
  const targets = await listLocalModelTargets()
  const target = targets.find((entry) => entry.port === port) ?? null
  const base = `http://127.0.0.1:${port}`

  let slots: Array<Record<string, unknown>>
  try {
    slots = await fetchJson<Array<Record<string, unknown>>>(`${base}/slots`)
  } catch (error) {
    counters.delete(port)
    rates.delete(port)
    props.delete(port)
    return {
      online: false,
      target,
      metricsSupported: false,
      error: error instanceof Error ? error.message : String(error),
      now: null
    }
  }

  let metricsSupported = true
  let metrics = new Map<string, number>()
  try {
    metrics = parseMetrics(await fetchText(`${base}/metrics`))
  } catch {
    metricsSupported = false
  }

  if (!props.has(port)) {
    try {
      const value = await fetchJson<Record<string, any>>(`${base}/props`)
      props.set(port, {
        ctxTotal: Number(value?.default_generation_settings?.n_ctx ?? value?.n_ctx ?? 0),
        model: (value?.model_path as string | undefined)?.split(/[\\/]/).pop() ?? null
      })
    } catch {
      props.set(port, { ctxTotal: 0, model: null })
    }
  }
  const property = props.get(port)
  const slot = (slots?.[0] ?? {}) as Record<string, any>
  const ctxTotal = property?.ctxTotal || Number(slot?.n_ctx ?? 0)
  const rate = metricsSupported
    ? computeRates(port, metrics)
    : (rates.get(port) ?? { gen: null, prefill: null, mtp: null })

  return {
    online: true,
    target: target ? { ...target, model: target.model ?? property?.model ?? null } : null,
    metricsSupported,
    error: null,
    now: {
      gen: rate.gen,
      prefill: rate.prefill,
      mtp: rate.mtp,
      ctxNow: Number(slot?.n_prompt_tokens ?? 0),
      ctxTotal,
      processing: Array.isArray(slots) ? slots.filter((entry) => (entry as any)?.is_processing).length : 0,
      deferred: Number((slot?.params?.n_queued ?? 0) as number),
      tokTotal: metricsSupported ? metric(metrics, 'llamacpp:tokens_predicted_total') : 0,
      promptTotal: metricsSupported ? metric(metrics, 'llamacpp:prompt_tokens_total') : 0,
      pos0: metricsSupported
        ? metric(metrics, 'llamacpp:spec_decode_num_accepted_tokens_per_pos_total{position="0"}')
        : 0,
      pos1: metricsSupported
        ? metric(metrics, 'llamacpp:spec_decode_num_accepted_tokens_per_pos_total{position="1"}')
        : 0,
      cpu: readCpu(),
      ramUsedGB: Math.round(((os.totalmem() - os.freemem()) / 1024 ** 3) * 10) / 10,
      ramTotalGB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      proc: target ? await readProcess(target.pid) : null,
      params: (slot?.params ?? {}) as Record<string, unknown>,
      gpu: await readGpu()
    }
  }
}
