import { describe, expect, it } from 'vitest'

import {
  formatMiseProgressDetail,
  miseProgressFraction,
  parseMiseProgressLine,
  stripMiseAnsi
} from '../miseProgress'

/**
 * Every fixture below is a line mise 2026.7.14 actually printed for `mise use -g jq@latest`
 * with stderr behind a pipe — that is the only form the app ever sees, since
 * runMiseStreaming always reads a pipe.
 */
const REAL_OUTPUT = [
  'mise jq@1.8.2        [1/2] install',
  'mise jq@1.8.2        [1/2] download jq-windows-amd64.exe',
  'mise jq@1.8.2        [2/2] verify GitHub artifact attestations',
  'mise jq@1.8.2        [2/2] ✓ GitHub artifact attestations verified',
  'mise jq@1.8.2        [2/2] checksum jq-windows-amd64.exe',
  'mise jq@1.8.2        [2/2] extract jq-windows-amd64.exe',
  'mise jq@1.8.2      ✓ installed'
]

describe('parseMiseProgressLine', () => {
  it('reads the step tag, its total and the action from a real step line', () => {
    expect(parseMiseProgressLine('mise jq@1.8.2        [1/2] download jq-windows-amd64.exe')).toEqual({
      step: 1,
      total: 2,
      action: 'download jq-windows-amd64.exe',
      complete: false
    })
  })

  it('marks a line carrying mise ok marker as complete and drops the marker from the action', () => {
    expect(parseMiseProgressLine('mise jq@1.8.2        [2/2] ✓ GitHub artifact attestations verified')).toEqual({
      step: 2,
      total: 2,
      action: 'GitHub artifact attestations verified',
      complete: true
    })
  })

  it('ignores lines that are not a step tag — the tool-installed summary and stray warnings', () => {
    expect(parseMiseProgressLine('mise jq@1.8.2      ✓ installed')).toBeNull()
    expect(parseMiseProgressLine('mise WARN  mise version 2026.11.14 available')).toBeNull()
    expect(parseMiseProgressLine('')).toBeNull()
  })

  it('rejects tags whose numbers cannot describe a step', () => {
    expect(parseMiseProgressLine('mise jq@1.8.2 [0/2] install')).toBeNull()
    expect(parseMiseProgressLine('mise jq@1.8.2 [1/0] install')).toBeNull()
    expect(parseMiseProgressLine('mise jq@1.8.2 [1/2]')).toBeNull()
  })

  it('strips the colour codes mise emits when it believes a terminal is attached', () => {
    const coloured = '\u001b[32mmise jq@1.8.2\u001b[0m  [1/2] download jq-windows-amd64.exe'
    expect(stripMiseAnsi(coloured)).toBe('mise jq@1.8.2  [1/2] download jq-windows-amd64.exe')
    expect(parseMiseProgressLine(coloured)?.action).toBe('download jq-windows-amd64.exe')
  })
})

describe('miseProgressFraction', () => {
  it('never runs ahead of the work: a step start counts only the steps before it', () => {
    const fractions = REAL_OUTPUT.map(parseMiseProgressLine)
      .filter((line) => line !== null)
      .map(miseProgressFraction)

    // jq reported 2 steps: step 1 starts at 0, step 2 starts at 50%, the ✓ closes at 100%.
    expect(fractions.slice(0, 6)).toEqual([0, 0, 0.5, 0.5, 0.5, 0.5])
  })

  it('only moves on the step index — a ✓ inside a step must not push the bar past it', () => {
    // jq prints ✓ on its second step and then keeps reporting that step; counting the ✓
    // made the row jump to 100% and fall back to 50% two lines later.
    expect(miseProgressFraction({ step: 1, total: 2, action: 'install', complete: true })).toBe(0)
    expect(miseProgressFraction({ step: 2, total: 2, action: 'extract', complete: true })).toBe(0.5)
  })
})

describe('formatMiseProgressDetail', () => {
  it('carries the step the row is on, so two lines inside one step still differ', () => {
    expect(
      formatMiseProgressDetail({ step: 2, total: 2, action: 'extract jq-windows-amd64.exe', complete: false })
    ).toBe('extract jq-windows-amd64.exe (2/2)')
    expect(formatMiseProgressDetail({ step: 2, total: 2, action: 'checksum verified', complete: true })).toBe(
      '✓ checksum verified (2/2)'
    )
  })
})
