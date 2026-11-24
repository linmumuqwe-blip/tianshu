import { spawn } from 'node:child_process'

/**
 * Run a child process with its output streamed line by line.
 *
 * Only callers that need live output (the trace console) opt in. The rejection mirrors
 * the buffered execFile contract — same "Command failed: …" message carrying `stderr`
 * and `killed` — so a caller that switches between the two paths keeps identical error
 * handling, including the timeout rewrite BinaryManager applies in its catch block.
 */
export function runCommandStreaming(
  bin: string,
  args: string[],
  opts: { cwd: string; env: Record<string, string>; timeoutMs: number; signal?: AbortSignal },
  onLine: (line: string) => void
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: opts.cwd, env: opts.env, windowsHide: true })
    let stdout = ''
    let stderr = ''
    let pending = ''
    let settled = false
    let timedOut = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const feed = (chunk: string, isStderr: boolean) => {
      if (isStderr) stderr += chunk
      else stdout += chunk
      pending += chunk
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ''
      for (const line of lines) {
        if (line.trim()) onLine(line)
      }
    }

    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else resolve({ stdout, stderr })
    }

    const onAbort = () => child.kill('SIGKILL')
    timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, opts.timeoutMs)
    opts.signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => feed(chunk, false))
    child.stderr?.on('data', (chunk: string) => feed(chunk, true))

    child.on('error', (error) => finish(error))
    child.on('close', (code) => {
      if (pending.trim()) onLine(pending)
      if (code === 0) {
        finish()
        return
      }
      const error = Object.assign(new Error(`Command failed: ${bin} ${args.join(' ')}\n${stderr.trim()}`), {
        code,
        stdout,
        stderr,
        killed: timedOut
      })
      finish(error)
    })
  })
}
