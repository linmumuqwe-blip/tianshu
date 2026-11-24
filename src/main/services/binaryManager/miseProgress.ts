/**
 * Parsers for mise's own step lines.
 *
 * mise only draws a progress bar on a TTY; behind a pipe it still prints one line per
 * install step, which is the only real-time signal a `mise use` gives us:
 *
 *   mise jq@1.8.2        [1/2] install
 *   mise jq@1.8.2        [1/2] download jq-windows-amd64.exe
 *   mise jq@1.8.2        [2/2] ✓ GitHub artifact attestations verified
 *   mise jq@1.8.2      ✓ installed
 *
 * There are no byte counts here, so a tool install reports completed steps rather
 * than a download percentage.
 */

export interface MiseProgressStep {
  /** 1-based step the line belongs to. */
  step: number
  /** How many steps mise reported for this operation. */
  total: number
  /** Text after the step tag, e.g. `download jq-windows-amd64.exe`. */
  action: string
  /** The line carried mise's ✓ marker — that step finished. */
  complete: boolean
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g
const STEP_LINE = /\[(\d+)\/(\d+)\]\s*(.*)$/

/** Strip the colour codes mise emits when it believes a terminal is attached. */
export function stripMiseAnsi(line: string): string {
  return line.replace(ANSI, '')
}

/** One progress line, or null for anything that is not a step tag. */
export function parseMiseProgressLine(rawLine: string): MiseProgressStep | null {
  const line = stripMiseAnsi(rawLine).trim()
  if (!line.startsWith('mise ')) return null
  const match = STEP_LINE.exec(line)
  if (!match) return null
  const step = Number(match[1])
  const total = Number(match[2])
  if (!Number.isFinite(step) || !Number.isFinite(total) || total <= 0 || step <= 0) return null
  const text = match[3].trim()
  const complete = text.startsWith('✓')
  const action = complete ? text.replace(/^✓\s*/, '').trim() : text
  if (!action) return null
  return { step: Math.min(step, total), total, action, complete }
}

/**
 * Fraction for the row: steps already behind us over the total.
 *
 * Only the step index moves the bar. mise prints several lines inside one step (verify,
 * checksum, extract) and marks them ✓ as they finish, so counting a ✓ would push the row
 * to 100% and then drop it back on the next line of the same step. The ✓ only shows up in
 * the detail text; the operation's own `done` event is what reaches 100%.
 */
export function miseProgressFraction(line: MiseProgressStep): number {
  return Math.max(0, Math.min(1, (line.step - 1) / line.total))
}

/** Detail shown beside the label: `✓ verified (2/2)`, `download … (1/2)`. */
export function formatMiseProgressDetail(line: MiseProgressStep): string {
  return `${line.complete ? '✓ ' : ''}${line.action} (${line.step}/${line.total})`
}
