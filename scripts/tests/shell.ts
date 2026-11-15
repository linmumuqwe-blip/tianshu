import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

/**
 * Locate a bash-compatible shell for the workflow tests.
 *
 * Those tests execute the `run:` bodies of the GitHub workflows verbatim, so they need a POSIX
 * shell. Linux and macOS always have one on PATH; Windows frequently does not, and a minimal Git
 * for Windows install keeps it out of PATH entirely as `usr\bin\sh.exe` — which is bash running
 * in POSIX mode, so `[[ ]]`, arrays and `-o pipefail` all still work.
 *
 * Returns `'bash'` when nothing usable is found, so a missing shell still surfaces as
 * `spawnSync bash ENOENT` rather than silently passing.
 */
function probes(candidate: string): boolean {
  const result = spawnSync(candidate, ['-c', 'printf %s "$BASH_VERSION"'], { encoding: 'utf8' })
  return result.status === 0 && !!result.stdout?.trim()
}

function gitRoot(): string | null {
  const git = spawnSync('git', ['--exec-path'], { encoding: 'utf8' })
  if (git.status !== 0 || !git.stdout) return null
  // `git --exec-path` points at <root>/<toolchain>/libexec/git-core, so three hops reach <root>.
  return join(git.stdout.trim(), '..', '..', '..')
}

function candidates(): string[] {
  const list: string[] = []
  if (process.platform !== 'win32') list.push('bash')
  const root = gitRoot()
  if (root) {
    list.push(join(root, 'bin', 'bash.exe'))
    list.push(join(root, 'usr', 'bin', 'bash.exe'))
    list.push(join(root, 'usr', 'bin', 'sh.exe'))
  }
  list.push('bash')
  return list
}

const found = candidates().find((candidate) => probes(candidate))

/** Path to a bash-compatible shell, or `'bash'` when the platform has none. */
export const BASH = found ?? 'bash'

/** True when a real shell was found, so tests can skip instead of failing on ENOENT. */
export const HAS_BASH = found !== undefined

/**
 * Convert a Windows path to the POSIX form bash understands (`D:\work\x` -> `/d/work/x`).
 *
 * A POSIX host returns the input unchanged, so tests can call this unconditionally.
 */
export function toPosixPath(value: string): string {
  if (process.platform !== 'win32') return value
  return value.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`)
}

/**
 * Convert a POSIX mount path back to the Windows form Node helpers expect (`/d/devtools/bin/jq.exe`
 * -> `D:/devtools/bin/jq.exe`). Paths without a drive prefix fall through unchanged.
 */
export function toWindowsPath(value: string): string {
  if (process.platform !== 'win32') return value
  return value.replace(/^\/([A-Za-z])\//, (_, drive: string) => `${drive.toUpperCase()}:/`)
}

/**
 * Environment for a bash child process.
 *
 * `PATH` reaches bash with Windows semantics (`;` separators, backslashes, `C:` prefixes) when it is
 * inherited from Node, which makes shims that the test prepends invisible to `command -v` and to
 * shebang lookup. Rebuilding it in POSIX form keeps the prepended directory first and puts the
 * shell's own bin directories *before* the inherited Windows `PATH`.
 *
 * Ordering matters: Git-for-Windows ships `sort`, `find`, `comm`, … next to the shell, and Windows
 * also has `C:\Windows\system32\sort.exe`, whose command line is `sort /R …` — so a Windows-first
 * lookup silently breaks POSIX pipelines (`sort -u` reads `-u` as a filename).
 *
 * @param prepend directories to put in front of `PATH` (given in host form)
 * @param base environment to copy; defaults to `process.env`
 */
export function bashEnv(prepend: string[] = [], base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const inherited = base.PATH ?? base.Path ?? ''
  const parts = [...prepend.map(toPosixPath)]
  if (process.platform === 'win32') parts.push('/usr/bin', '/bin')
  parts.push(toPosixPath(inherited))
  return { ...base, PATH: parts.filter(Boolean).join(':') }
}
