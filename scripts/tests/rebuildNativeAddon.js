/**
 * Rebuild `better-sqlite3` for a specific runtime, or skip it when nothing needs rebuilding.
 *
 * Since 13.x the package ships N-API prebuilds (`prebuilds/<platform>-<arch>.node`) and Node
 * or Electron load that file directly — it is ABI-stable, so a source rebuild buys nothing.
 * The old unconditional `pnpm rebuild better-sqlite3` / `electron-rebuild --force` therefore
 * only burned a node-gyp run: on a machine without the Visual Studio C++ workload it failed
 * outright and took `pnpm dev`, `pnpm test` and every `pretest:*` hook down with it.
 *
 * Behaviour:
 *   - a prebuild exists for this platform → nothing to do (exit 0, one-line notice)
 *   - no prebuild (source build in use) → run the real rebuild for the requested runtime
 *
 * Usage:
 *   node scripts/tests/rebuildNativeAddon.js node       # vitest / system Node
 *   node scripts/tests/rebuildNativeAddon.js electron   # pnpm dev, packaging
 */
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const { invalidateElectronRebuildMetadata } = require('../invalidate-electron-rebuild-metadata')

const REPO_ROOT = path.resolve(__dirname, '..', '..')

function resolveModuleDirectory() {
  return path.dirname(require.resolve('better-sqlite3/package.json', { paths: [REPO_ROOT] }))
}

/** The N-API prebuild this platform would load, if the package ships one. */
function prebuildPath(moduleDirectory = resolveModuleDirectory()) {
  const candidate = path.join(moduleDirectory, 'prebuilds', `${process.platform}-${process.arch}.node`)
  return fs.existsSync(candidate) ? candidate : null
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: REPO_ROOT, stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

function main() {
  const target = (process.argv[2] || 'node').toLowerCase()
  if (target !== 'node' && target !== 'electron') {
    throw new Error(`unsupported runtime "${target}" (expected node or electron)`)
  }

  const prebuilt = prebuildPath()
  if (prebuilt) {
    const size = fs.statSync(prebuilt).size
    console.log(
      `[native] skipping the ${target} rebuild: better-sqlite3 ships an N-API prebuild for ` +
        `${process.platform}-${process.arch} (${size} bytes, abi-independent)`
    )
    return
  }

  invalidateElectronRebuildMetadata()
  if (target === 'electron') {
    run('electron-rebuild', ['--force', '--only', 'better-sqlite3'])
    return
  }
  run('pnpm', ['rebuild', 'better-sqlite3'])
}

module.exports = { prebuildPath, invalidateElectronRebuildMetadata }

if (require.main === module) {
  try {
    main()
  } catch (error) {
    console.error(`[native] ${error.message}`)
    process.exit(1)
  }
}
