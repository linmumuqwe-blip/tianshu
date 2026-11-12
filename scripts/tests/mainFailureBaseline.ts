/**
 * Main-process test failure baseline.
 *
 * The forked suite carries a large, known set of failures: some describe upstream
 * behaviour this branch deliberately changed (analytics/privacy removal, update
 * feed, bundled binaries), some are platform assumptions (POSIX separators, Linux
 * autostart), some need downloads this environment does not have. A red run is
 * therefore not information — a *change* in the red set is.
 *
 * Records the failing files and their counts, then compares later runs against it:
 *   - a file that starts failing, or whose count grows → re-run isolated; only a
 *     reproducible failure fails the check (full-suite-only failures are flaky)
 *   - a file that stops failing                       → reported as an improvement
 *
 * Usage:
 *   pnpm test:baseline                     # compare the `main` record
 *   pnpm test:baseline:update              # rewrite the `main` record
 *   pnpm test:baseline:scripts[:update]    # same for the `scripts` project
 *
 * Any vitest project can be ratcheted: `--project <name>` selects it and the record
 * lands in `tests/baseline/<name>-failures.json` (`main` keeps `main-failures.json`).
 *
 * Requires the Node-ABI native build; both pnpm scripts run `pnpm rebuild:node` first, and
 * the recorder re-checks the ABI itself so a direct `tsx` invocation cannot record
 * hundreds of fake failures from a packaging build.
 *
 * Not wired into ci.yml on purpose: CI runs the sharded `check --group main` on
 * Linux, where the failing set differs. This is a local triage ratchet.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

import { ensureNodeAbi } from './abiPreflight'

// `tsx` transpiles this file to CJS and provides `import.meta` without `dirname`,
// while plain Node and vitest provide both. Resolve the module dir once, either way.
const MODULE_DIR =
  (import.meta as unknown as { dirname?: string }).dirname ??
  path.dirname(fileURLToPath((import.meta as unknown as { url: string }).url))
const REPO_ROOT = path.resolve(MODULE_DIR, '..', '..')
const DEFAULT_PROJECT = 'main'

/** Record file for one vitest project; `main` keeps the original filename. */
export function baselinePathFor(project: string): string {
  const name = project === DEFAULT_PROJECT ? 'main-failures.json' : `${project}-failures.json`
  return path.join(REPO_ROOT, 'tests', 'baseline', name)
}

/** Read `--project <name>` from argv, defaulting to the main-process project. */
export function projectFromArgv(argv: readonly string[]): string {
  const index = argv.indexOf('--project')
  if (index < 0) return DEFAULT_PROJECT
  const value = argv[index + 1]
  if (!value || value.startsWith('--')) return DEFAULT_PROJECT
  return value
}

export interface FailureGrowth {
  file: string
  before: number
  now: number
}

export interface FailureComparison {
  /** Files that fail more than the record allows. */
  grown: FailureGrowth[]
  /** Files that no longer fail; the record can shrink. */
  fixed: Array<{ file: string; before: number }>
}

export interface ConfirmedComparison {
  /** Growth that reproduced in an isolated re-run. */
  regressions: Array<FailureGrowth & { isolatedCount: number }>
  /** Growth that vanished when the file ran alone: parallel-run flakiness. */
  flaky: Array<FailureGrowth & { isolatedCount: number }>
}

/** Compare a run's per-file failure counts against the recorded set. */
export function compareFailures(
  recorded: Readonly<Record<string, number>>,
  current: ReadonlyMap<string, number>
): FailureComparison {
  const grown: FailureGrowth[] = []
  const fixed: Array<{ file: string; before: number }> = []
  for (const [file, now] of current) {
    const before = recorded[file] ?? 0
    if (now > before) grown.push({ file, before, now })
  }
  for (const [file, before] of Object.entries(recorded)) {
    if (!current.has(file)) fixed.push({ file, before })
  }
  return { grown, fixed }
}

/** Split apparent growth by whether it reproduces when the file runs on its own. */
export function classifyGrowth(
  grown: readonly FailureGrowth[],
  isolated: ReadonlyMap<string, number>
): ConfirmedComparison {
  const regressions: ConfirmedComparison['regressions'] = []
  const flaky: ConfirmedComparison['flaky'] = []
  for (const entry of grown) {
    const isolatedCount = isolated.get(entry.file) ?? 0
    if (isolatedCount > entry.before) regressions.push({ ...entry, isolatedCount })
    else flaky.push({ ...entry, isolatedCount })
  }
  return { regressions, flaky }
}

/** Run a vitest invocation and return the parsed JSON report (null when unavailable). */
function runVitest(args: string[]): { report: VitestJsonReport | null; status: number | null } {
  const reportPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cs-main-baseline-')), 'report.json')
  const result = spawnSync(
    process.execPath,
    [
      path.join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs'),
      'run',
      '--reporter=json',
      `--outputFile=${reportPath}`,
      ...args
    ],
    { cwd: REPO_ROOT, stdio: 'inherit', env: process.env }
  )
  if (!fs.existsSync(reportPath)) return { report: null, status: result.status }
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as VitestJsonReport
  fs.rmSync(path.dirname(reportPath), { recursive: true, force: true })
  return { report, status: result.status }
}

interface VitestJsonReport {
  numTotalTestSuites?: number
  numTotalTests?: number
  testResults?: Array<{
    name: string
    status?: string
    assertionResults?: Array<{ status?: string }>
  }>
}

/** Per-file failure counts from a vitest JSON report, keyed by repo-relative path. */
export function countFailures(report: VitestJsonReport | null): Map<string, number> {
  const failures = new Map<string, number>()
  for (const file of report?.testResults ?? []) {
    const relative = path.relative(REPO_ROOT, file.name).split(path.sep).join('/')
    const failed = (file.assertionResults ?? []).filter((test) => test.status === 'failed').length
    if (failed === 0 && file.status === 'failed') {
      // A file that failed to load reports an error and no assertion results.
      failures.set(relative, 1)
      continue
    }
    if (failed > 0) failures.set(relative, failed)
  }
  return failures
}

function main(): void {
  // The recorder trusts whatever the suite says; a native-ABI mismatch would happily record
  // hundreds of fake failures (this already happened once with a packaging build).
  try {
    ensureNodeAbi()
  } catch (error) {
    console.error(`[baseline] ${(error as Error).message}`)
    process.exit(2)
  }

  const project = projectFromArgv(process.argv)
  const BASELINE_PATH = baselinePathFor(project)
  const update = process.argv.includes('--update')
  // Local triage: only run (and compare) the given paths, e.g. a directory you
  // just touched. Requires the full record to stay meaningful, so it cannot be
  // combined with --update.
  const filterFlag = process.argv.indexOf('--filter')
  const filters = filterFlag >= 0 ? process.argv.slice(filterFlag + 1) : []
  if (update && filters.length > 0) {
    console.error('[baseline] --update always runs the whole project; drop --filter')
    process.exit(2)
  }

  // Vitest's arg parser reads `--silent <positional>` as `--silent=<positional>`,
  // so the flag must stay last whenever filters are appended.
  const { report, status } = runVitest(['--project', project, ...filters, '--silent'])
  if (!report) {
    console.error('[baseline] vitest produced no report — fix the harness before recording anything')
    process.exit(status ?? 1)
  }
  const failures = countFailures(report)

  if (update) {
    fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true })
    const record = {
      $comment:
        `Known-failing "${project}" project tests on this branch. Regenerate with ` +
        '`pnpm test:baseline:update` (add --project <name> for other projects); ' +
        'compare mode only fails when the set grows. See scripts/tests/mainFailureBaseline.ts.',
      recordedAt: new Date().toISOString().slice(0, 10),
      totals: { files: report.numTotalTestSuites, tests: report.numTotalTests },
      files: Object.fromEntries([...failures.entries()].sort(([a], [b]) => a.localeCompare(b)))
    }
    fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(record, null, 2)}\n`)
    const total = [...failures.values()].reduce((sum, count) => sum + count, 0)
    console.log(`[baseline] recorded ${failures.size} failing files (${total} tests)`)
    return
  }

  if (!fs.existsSync(BASELINE_PATH)) {
    console.error(`[baseline] no record at ${path.relative(REPO_ROOT, BASELINE_PATH)} — run with --update first`)
    process.exit(1)
  }
  const recorded =
    (JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) as { files?: Record<string, number> }).files ?? {}
  const { grown, fixed } = compareFailures(recorded, failures)
  // A filtered run only speaks about the files it ran: anything else in the record
  // is simply "not observed", not fixed.
  const relevantFixed = filters.length > 0 ? [] : fixed

  if (filters.length > 0) {
    console.log(`[baseline] filtered run: ${failures.size} recorded file(s) observed`)
  }
  if (relevantFixed.length) {
    console.log(`[baseline] ${relevantFixed.length} file(s) no longer fail (record can shrink):`)
    for (const entry of relevantFixed) console.log(`  - ${entry.file} (was ${entry.before})`)
  }
  if (grown.length === 0) {
    console.log('[baseline] no new failures beyond the recorded set')
    return
  }

  // Confirm before failing: re-run just the suspects, isolated from the parallel run.
  const isolatedReport = runVitest(['--project', project, ...grown.map((entry) => entry.file), '--silent']).report
  const { regressions, flaky } = classifyGrowth(grown, countFailures(isolatedReport))

  if (flaky.length) {
    console.log(`[baseline] ${flaky.length} file(s) failed only under the full parallel run (flaky):`)
    for (const entry of flaky) {
      console.log(`  ~ ${entry.file}: full-run ${entry.before} -> ${entry.now}, isolated ${entry.isolatedCount}`)
    }
  }
  if (regressions.length === 0) {
    console.log('[baseline] no reproducible regressions beyond the recorded set')
    return
  }
  console.error(`[baseline] ${regressions.length} file(s) exceed the recorded baseline:`)
  for (const entry of regressions) {
    console.error(`  + ${entry.file}: recorded ${entry.before}, full-run ${entry.now}, isolated ${entry.isolatedCount}`)
  }
  process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
