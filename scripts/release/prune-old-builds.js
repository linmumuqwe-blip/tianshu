#!/usr/bin/env node
/**
 * Keep only the newest build on disk.
 *
 * `dist/` holds electron-builder output (gitignored) and `releases/<version>-tianshu.<n>/` holds the
 * archived copy. Rebuilding every patch number used to leave ~300 MB per artifact behind, so this
 * script deletes everything that does not belong to the version in package.json.
 *
 * Usage: node scripts/release/prune-old-builds.js [--dry-run]
 */
const fs = require('node:fs')
const path = require('node:path')

const repoRoot = path.resolve(__dirname, '..', '..')
const dryRun = process.argv.includes('--dry-run')

const readVersion = () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  if (!pkg.version) throw new Error('package.json has no version')
  return pkg.version
}

const sizeOf = (target) => {
  const stat = fs.statSync(target)
  if (!stat.isDirectory()) return stat.size
  return fs.readdirSync(target).reduce((sum, entry) => sum + sizeOf(path.join(target, entry)), 0)
}

const format = (bytes) => `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`

const version = readVersion()
const artifacts = [`天枢-${version}-win-x64-setup.exe`, `天枢-${version}-win-x64-portable.exe`]
const releaseDirPrefix = `${version}-`

let freed = 0
let removed = 0

const remove = (target) => {
  const size = sizeOf(target)
  if (!dryRun) fs.rmSync(target, { recursive: true, force: true })
  freed += size
  removed += 1
  console.log(
    `${dryRun ? 'would remove' : 'removed'}: ${path.relative(repoRoot, target)} (${Math.round(size / 1024 / 1024)} MB)`
  )
}

// dist/: keep only this version's installers and blockmap.
const distDir = path.join(repoRoot, 'dist')
if (fs.existsSync(distDir)) {
  for (const entry of fs.readdirSync(distDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    if (artifacts.some((name) => entry.name.startsWith(name.replace('.exe', '')))) continue
    if (entry.name === `天枢-${version}-win-x64-setup.exe.blockmap`) continue
    remove(path.join(distDir, entry.name))
  }
}

// releases/: keep only the directory for this version.
const releasesDir = path.join(repoRoot, 'releases')
if (fs.existsSync(releasesDir)) {
  for (const entry of fs.readdirSync(releasesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith(releaseDirPrefix)) continue
    remove(path.join(releasesDir, entry.name))
  }
}

console.log(`\nversion ${version}: ${removed} item(s), ${format(freed)} ${dryRun ? 'would be freed' : 'freed'}`)
if (removed === 0) console.log('nothing to prune — disk already holds only the newest build')
