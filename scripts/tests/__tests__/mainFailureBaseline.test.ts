import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  baselinePathFor,
  classifyGrowth,
  compareFailures,
  countFailures,
  projectFromArgv,
  type FailureGrowth
} from '../mainFailureBaseline'

const growth = (file: string, before: number, now: number): FailureGrowth => ({ file, before, now })

describe('compareFailures', () => {
  it('reports growth per file and improvements', () => {
    const recorded = { 'src/main/a.test.ts': 2, 'src/main/b.test.ts': 1 }
    const current = new Map([
      ['src/main/a.test.ts', 5], // grew
      ['src/main/c.test.ts', 1] // new failure
    ])

    expect(compareFailures(recorded, current)).toEqual({
      grown: [growth('src/main/a.test.ts', 2, 5), growth('src/main/c.test.ts', 0, 1)],
      fixed: [{ file: 'src/main/b.test.ts', before: 1 }]
    })
  })

  it('treats an unchanged or improved count as no growth', () => {
    const recorded = { 'src/main/a.test.ts': 3 }
    const current = new Map([['src/main/a.test.ts', 3]])

    expect(compareFailures(recorded, current)).toEqual({ grown: [], fixed: [] })
    expect(compareFailures(recorded, new Map([['src/main/a.test.ts', 1]])).fixed).toEqual([])
    expect(compareFailures(recorded, new Map([['src/main/a.test.ts', 1]])).grown).toEqual([])
  })

  it('flags a previously unseen failing file and reports the whole recorded file as fixed', () => {
    const result = compareFailures({ 'src/main/gone.test.ts': 4 }, new Map())

    expect(result.grown).toEqual([])
    expect(result.fixed).toEqual([{ file: 'src/main/gone.test.ts', before: 4 }])
  })
})

describe('classifyGrowth', () => {
  it('keeps growth that reproduces in isolation as a regression', () => {
    const isolated = new Map([['src/main/a.test.ts', 4]])

    const result = classifyGrowth([growth('src/main/a.test.ts', 1, 4)], isolated)

    expect(result.regressions).toEqual([{ file: 'src/main/a.test.ts', before: 1, now: 4, isolatedCount: 4 }])
    expect(result.flaky).toEqual([])
  })

  it('treats growth that vanishes in isolation as full-run flakiness', () => {
    // Failed 3 times alongside the whole suite, passes when run alone.
    const result = classifyGrowth([growth('src/main/flaky.test.ts', 0, 3)], new Map())

    expect(result.regressions).toEqual([])
    expect(result.flaky).toEqual([{ file: 'src/main/flaky.test.ts', before: 0, now: 3, isolatedCount: 0 }])
  })

  it('counts partial recovery as a regression while it still exceeds the record', () => {
    // 5 failures alongside the suite, 2 alone: still one more than the recorded
    // count, so something new is broken even though the noise mostly vanished.
    const isolated = new Map([['src/main/a.test.ts', 2]])

    const result = classifyGrowth([growth('src/main/a.test.ts', 1, 5)], isolated)

    expect(result.regressions).toEqual([{ file: 'src/main/a.test.ts', before: 1, now: 5, isolatedCount: 2 }])
    expect(result.flaky).toEqual([])
  })
})

describe('countFailures', () => {
  it('counts failed assertions per repo-relative file', () => {
    const report = {
      numTotalTestSuites: 2,
      numTotalTests: 4,
      testResults: [
        {
          name: `${process.cwd()}/src/main/a.test.ts`,
          status: 'failed',
          assertionResults: [{ status: 'passed' }, { status: 'failed' }, { status: 'failed' }]
        },
        {
          name: `${process.cwd()}/src/main/b.test.ts`,
          status: 'passed',
          assertionResults: [{ status: 'passed' }]
        }
      ]
    }

    const failures = countFailures(report)

    expect([...failures.entries()]).toEqual([['src/main/a.test.ts', 2]])
  })

  it('treats a file that failed to load as one failure', () => {
    const report = {
      testResults: [{ name: `${process.cwd()}/src/main/broken.test.ts`, status: 'failed', assertionResults: [] }]
    }

    expect([...countFailures(report).entries()]).toEqual([['src/main/broken.test.ts', 1]])
  })

  it('returns an empty map for a missing report', () => {
    expect(countFailures(null).size).toBe(0)
  })
})

describe('project selection', () => {
  it('defaults to the main project when --project is absent', () => {
    expect(projectFromArgv(['node', 'script.ts'])).toBe('main')
  })

  it('reads the project name that follows --project', () => {
    expect(projectFromArgv(['node', 'script.ts', '--project', 'renderer', '--update'])).toBe('renderer')
  })

  it('falls back to main when --project has no value', () => {
    expect(projectFromArgv(['node', 'script.ts', '--project'])).toBe('main')
    expect(projectFromArgv(['node', 'script.ts', '--project', '--update'])).toBe('main')
  })

  it('keeps the original record filename for main and names others after the project', () => {
    expect(path.basename(baselinePathFor('main'))).toBe('main-failures.json')
    expect(path.basename(baselinePathFor('renderer'))).toBe('renderer-failures.json')
    expect(path.basename(baselinePathFor('scripts'))).toBe('scripts-failures.json')
    expect(path.dirname(baselinePathFor('scripts'))).toBe(path.join(process.cwd(), 'tests', 'baseline'))
  })
})
