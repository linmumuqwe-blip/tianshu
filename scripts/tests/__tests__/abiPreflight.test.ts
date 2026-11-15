import { describe, expect, it } from 'vitest'

import { ensureNodeAbi, isAbiMismatch, parseAbiMismatch, prebuildPath, type AbiReport } from '../abiPreflight'

const REAL_ERROR = `Error: The module '\\\\?\\D:\\work\\tianshu\\node_modules\\.pnpm\\better-sqlite3@12.11.1\\node_modules\\better-sqlite3\\build\\Release\\better_sqlite3.node'
was compiled against a different Node.js version using
NODE_MODULE_VERSION 149. This version of Node.js requires
NODE_MODULE_VERSION 137. Please try re-compiling or re-installing
the module (for instance, using \`npm rebuild\` or \`npm install\`).`

const report = (over: Partial<AbiReport> = {}): AbiReport => ({
  missing: false,
  built: null,
  expected: 137,
  prebuilt: false,
  diagnostics: '',
  ...over
})

describe('parseAbiMismatch', () => {
  it('extracts both ABI numbers from the V8 error text', () => {
    expect(parseAbiMismatch(REAL_ERROR)).toEqual({ built: 149, expected: 137 })
  })

  it('returns null for unrelated output', () => {
    expect(parseAbiMismatch('')).toBeNull()
    expect(parseAbiMismatch('Error: Cannot find module better-sqlite3')).toBeNull()
    expect(parseAbiMismatch('NODE_MODULE_VERSION is fine')).toBeNull()
  })
})

describe('isAbiMismatch', () => {
  it('flags a built ABI that differs from this Node', () => {
    expect(isAbiMismatch(report({ built: 149 }))).toBe(true)
    expect(isAbiMismatch(report({ built: 137 }))).toBe(false)
  })

  it('treats a loadable or absent addon as no mismatch', () => {
    // `built: null` means the child process imported it successfully.
    expect(isAbiMismatch(report())).toBe(false)
    expect(isAbiMismatch(report({ missing: true, built: null }))).toBe(false)
  })
})

describe('ensureNodeAbi', () => {
  it('passes a matching build through without rebuilding', () => {
    let rebuilds = 0
    const result = ensureNodeAbi({
      detect: () => report({ built: null }),
      rebuild: () => {
        rebuilds += 1
        return 0
      }
    })

    expect(result.built).toBeNull()
    expect(rebuilds).toBe(0)
  })

  it('reports both ABIs instead of running the suite against the wrong build', () => {
    expect(() => ensureNodeAbi({ detect: () => report({ built: 149 }) })).toThrow(
      /built for ABI 149 but Node expects 137/
    )
  })

  it('rebuilds once when asked to fix, then re-checks', () => {
    const logs: string[] = []
    let calls = 0
    const result = ensureNodeAbi({
      fix: true,
      log: (message) => logs.push(message),
      detect: () => {
        calls += 1
        return calls === 1 ? report({ built: 149 }) : report({ built: null })
      },
      rebuild: () => 0
    })

    expect(result.built).toBeNull()
    expect(calls).toBe(2)
    expect(logs.join('\n')).toContain('rebuilding for Node')
  })

  it('surfaces a failed rebuild and a rebuild that did not take', () => {
    expect(() => ensureNodeAbi({ fix: true, detect: () => report({ built: 149 }), rebuild: () => 1 })).toThrow(
      /rebuild:node failed with exit code 1/
    )

    expect(() => ensureNodeAbi({ fix: true, detect: () => report({ built: 149 }), rebuild: () => 0 })).toThrow(
      /still reports ABI 149/
    )
  })

  it('returns the missing-install report untouched', () => {
    let rebuilds = 0
    const result = ensureNodeAbi({
      detect: () => report({ missing: true, diagnostics: 'missing' }),
      rebuild: () => {
        rebuilds += 1
        return 0
      }
    })

    expect(result.missing).toBe(true)
    expect(rebuilds).toBe(0)
  })

  it('never spends a node-gyp run on a N-API prebuild', () => {
    // The prebuilt binary is ABI-independent, so rebuilding cannot change the outcome — a
    // rebuild there would only fail on machines without the C++ toolchain.
    let rebuilds = 0
    expect(() =>
      ensureNodeAbi({
        fix: true,
        detect: () => report({ built: 149, prebuilt: true }),
        rebuild: () => {
          rebuilds += 1
          return 0
        }
      })
    ).toThrow(/prebuilt binary does not load[\s\S]*pnpm install --force/)
    expect(rebuilds).toBe(0)
  })
})

describe('prebuildPath', () => {
  it('resolves the N-API prebuild this platform would load', () => {
    const resolved = prebuildPath()
    expect(resolved).not.toBeNull()
    expect(resolved).toContain(`prebuilds${require('node:path').sep}${process.platform}-${process.arch}.node`)
  })

  it('returns null for a module directory that ships no prebuild', () => {
    expect(prebuildPath(require('node:path').join(__dirname, 'no-such-module'))).toBeNull()
  })
})
