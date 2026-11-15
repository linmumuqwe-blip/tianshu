import { spawnSync } from 'node:child_process'
import * as path from 'node:path'

import { describe, expect, it } from 'vitest'

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..')
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'tests', 'rebuildNativeAddon.js')

const { prebuildPath } = require(SCRIPT) as { prebuildPath: (dir?: string) => string | null }

const run = (runtime: string) => spawnSync(process.execPath, [SCRIPT, runtime], { cwd: REPO_ROOT, encoding: 'utf8' })

describe('rebuildNativeAddon', () => {
  it('finds the N-API prebuild that makes a rebuild unnecessary', () => {
    // better-sqlite3 13.x ships prebuilds/, and its loader prefers them over build/Release,
    // so both Node and Electron load the same ABI-independent file.
    const resolved = prebuildPath()
    expect(resolved).not.toBeNull()
    expect(resolved).toContain(`${process.platform}-${process.arch}.node`)
  })

  it('skips the rebuild for either runtime instead of failing without a C++ toolchain', () => {
    for (const runtime of ['node', 'electron']) {
      const result = run(runtime)
      expect(result.stderr).toBe('')
      expect(result.status).toBe(0)
      expect(result.stdout).toContain(`skipping the ${runtime} rebuild`)
      expect(result.stdout).toContain('N-API prebuild')
    }
  })

  it('rejects an unknown runtime rather than silently skipping', () => {
    const result = run('bogus')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('unsupported runtime "bogus"')
  })
})
