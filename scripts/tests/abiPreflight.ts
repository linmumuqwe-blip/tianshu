/**
 * Native-ABI preflight for the test suite.
 *
 * `better-sqlite3` is a NAN/V8 addon rebuilt for exactly one ABI at a time: Node (137 on
 * this toolchain) for `vitest`, Electron (149) for `dev` and packaging. Running a suite
 * against the wrong build does not fail cleanly — every DB-touching file fails with
 * `NODE_MODULE_VERSION …`, which reads like a mass regression. It has already cost one
 * bogus "227 failing files" baseline record.
 *
 * This module answers two questions without importing the addon into the current process:
 *   - which ABI is actually built on disk (`detectBuiltAbi`)
 *   - does it match the running Node (`abiMismatch`), and can we repair it (`ensureNodeAbi`)
 *
 * Usage:
 *   pnpm exec tsx scripts/tests/abiPreflight.ts          # report only, exit 1 on mismatch
 *   pnpm exec tsx scripts/tests/abiPreflight.ts --fix    # rebuild for Node when mismatched
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const MODULE_DIR =
  (import.meta as unknown as { dirname?: string }).dirname ??
  path.dirname(fileURLToPath((import.meta as unknown as { url: string }).url))
const REPO_ROOT = path.resolve(MODULE_DIR, '..', '..')
const ADDON_PATH = path.join(REPO_ROOT, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node')

/** `NODE_MODULE_VERSION 149. This version of Node.js requires NODE_MODULE_VERSION 137`. */
export interface AbiMismatch {
  built: number
  expected: number
}

/**
 * Parse the V8 error text for both ABI numbers. The message is the only place Node reports
 * them, so this stays a pure function with unit coverage. The two numbers are separated by a
 * sentence and a line break, e.g. `NODE_MODULE_VERSION 149. This version of Node.js requires
 * NODE_MODULE_VERSION 137`.
 */
export function parseAbiMismatch(text: string): AbiMismatch | null {
  const match = text.match(/NODE_MODULE_VERSION (\d+)[\s\S]*?requires\s+NODE_MODULE_VERSION (\d+)/i)
  if (!match) return null
  const built = Number(match[1])
  const expected = Number(match[2])
  if (!Number.isFinite(built) || !Number.isFinite(expected)) return null
  return { built, expected }
}

export interface AbiReport {
  /** The addon is not on disk at all (fresh checkout before install). */
  missing: boolean
  /** ABI the addon was built for, or null when it loads fine / cannot be determined. */
  built: number | null
  /** ABI the current Node expects, i.e. `process.versions.modules`. */
  expected: number
  /** Full stderr of the probe, kept for diagnostics. */
  diagnostics: string
}

/** Load the addon in a child process and report the ABI it was compiled for. */
export function detectBuiltAbi(runner: string = process.execPath): AbiReport {
  const expected = Number(process.versions.modules)
  if (!fs.existsSync(ADDON_PATH)) {
    return { missing: true, built: null, expected, diagnostics: `missing ${ADDON_PATH}` }
  }

  const probe = spawnSync(runner, ['-e', `require(${JSON.stringify('better-sqlite3')})`], {
    cwd: REPO_ROOT,
    encoding: 'utf8'
  })
  const diagnostics = `${probe.stdout ?? ''}${probe.stderr ?? ''}`.trim()
  if (probe.status === 0) return { missing: false, built: null, expected, diagnostics }

  const parsed = parseAbiMismatch(diagnostics)
  return { missing: false, built: parsed?.built ?? null, expected: parsed?.expected ?? expected, diagnostics }
}

/** True when the on-disk addon cannot be loaded by this Node. */
export function isAbiMismatch(report: AbiReport): boolean {
  return !report.missing && report.built !== null && report.built !== report.expected
}

/**
 * Guarantee the addon matches the running Node. With `fix`, a mismatched build is rebuilt
 * for Node once and re-checked; without it the caller gets a clear, actionable error instead
 * of a suite full of `NODE_MODULE_VERSION` failures.
 */
export interface EnsureNodeAbiOptions {
  fix?: boolean
  log?: (message: string) => void
  /** Injection seams for the unit tests; production uses the real probe and pnpm. */
  detect?: () => AbiReport
  rebuild?: () => number
}

export function ensureNodeAbi(options: EnsureNodeAbiOptions = {}): AbiReport {
  const log = options.log ?? ((message: string) => console.log(message))
  const detect = options.detect ?? (() => detectBuiltAbi())
  const rebuild =
    options.rebuild ??
    (() => spawnSync('pnpm', ['rebuild:node'], { cwd: REPO_ROOT, stdio: 'inherit', shell: true }).status ?? 1)

  let report = detect()
  if (report.missing) return report
  if (!isAbiMismatch(report)) return report

  if (!options.fix) {
    throw new Error(
      `better-sqlite3 is built for ABI ${report.built} but Node expects ${report.expected}. ` +
        'Run `pnpm rebuild:node` (or re-run with --fix) before the tests.'
    )
  }

  log(`[abi] addon ABI ${report.built} != Node ${report.expected}; rebuilding for Node…`)
  const status = rebuild()
  if (status !== 0) throw new Error(`pnpm rebuild:node failed with exit code ${status}`)

  report = detect()
  if (isAbiMismatch(report)) {
    throw new Error(`better-sqlite3 still reports ABI ${report.built} after the rebuild`)
  }
  return report
}

function main(): void {
  const fix = process.argv.includes('--fix')
  const report = ensureNodeAbi({ fix })
  if (report.missing) {
    console.error(`[abi] better-sqlite3 is not installed (${ADDON_PATH})`)
    process.exit(1)
  }
  console.log(
    report.built === null
      ? `[abi] ok: child process loaded better-sqlite3 (Node ABI ${report.expected})`
      : `[abi] ok: rebuilt to Node ABI ${report.expected}`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (error) {
    console.error(`[abi] ${(error as Error).message}`)
    process.exit(1)
  }
}
