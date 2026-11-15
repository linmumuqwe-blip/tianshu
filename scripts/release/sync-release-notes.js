/**
 * Regenerate `releaseInfo.releaseNotes` in electron-builder.yml from the bundled
 * release-history.json entry of the current package version.
 *
 * Why this exists: the in-app "release notes" page renders
 * `releaseInfo.releaseNotes` (electron.vite.config.ts injects it as
 * `__APP_RELEASE_NOTES__`), while the "what's new" history list renders
 * resources/cherry-studio/release-history.json. Both have to describe the same
 * version, and keeping them in sync by hand used to mean copying a ~8 KB block
 * of Markdown into YAML every release.
 *
 * Usage:
 *   node scripts/release/sync-release-notes.js           # rewrite the block
 *   node scripts/release/sync-release-notes.js --check   # verify, exit 1 on drift
 */
const fs = require('node:fs')
const path = require('node:path')
const { parse } = require('yaml')

const REPO_ROOT = path.resolve(__dirname, '..', '..')
const BUILDER_PATH = path.join(REPO_ROOT, 'electron-builder.yml')
const HISTORY_PATH = path.join(REPO_ROOT, 'resources', 'cherry-studio', 'release-history.json')
const PACKAGE_PATH = path.join(REPO_ROOT, 'package.json')

/** Read the notes this build should ship, from the history entry matching package.json. */
function readBundledNotes() {
  const { version } = JSON.parse(fs.readFileSync(PACKAGE_PATH, 'utf8'))
  const history = JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8'))
  if (!Array.isArray(history)) throw new Error('release-history.json must contain an array')
  const entry = history.find((item) => item && item.version === version)
  if (!entry) throw new Error(`release-history.json must describe ${version}`)
  if (typeof entry.releaseNotes !== 'string' || !entry.releaseNotes.trim()) {
    throw new Error(`release-history.json entry ${version} must have non-empty releaseNotes`)
  }
  return { version, notes: entry.releaseNotes.replace(/\s+$/, '') }
}

/**
 * Render the `releaseInfo:` block. A literal block scalar (`|-`, strip chomping)
 * keeps the Markdown readable in YAML and parses back to exactly these bytes — with
 * `|` the parser appends a newline, so the round-trip check below could never be exact.
 */
function renderReleaseInfoBlock(notes) {
  const body = notes
    .split('\n')
    .map((line) => (line.length === 0 ? '' : `    ${line}`))
    .join('\n')
  return `releaseInfo:\n  releaseNotes: |-\n${body}\n`
}

/**
 * Replace the trailing `releaseInfo:` block. The block must be the file tail: its
 * contents are a literal scalar, so a following top-level key means somebody moved
 * it and a blind rewrite would swallow that key.
 */
function replaceReleaseInfoBlock(yamlText, notes) {
  const lines = yamlText.split('\n')
  const start = lines.findIndex((line) => /^releaseInfo:\s*$/.test(line))
  if (start < 0) throw new Error('electron-builder.yml must contain a top-level releaseInfo: block')

  const trailingKey = lines
    .slice(start + 1)
    .find((line) => line.length > 0 && !line.startsWith(' ') && !line.startsWith('#'))
  if (trailingKey !== undefined) {
    throw new Error(
      `electron-builder.yml releaseInfo must be the last top-level block; found "${trailingKey}" after it`
    )
  }

  return `${lines.slice(0, start).join('\n')}\n${renderReleaseInfoBlock(notes)}`
}

function main() {
  const check = process.argv.includes('--check')
  const { version, notes } = readBundledNotes()
  const current = fs.readFileSync(BUILDER_PATH, 'utf8')
  const next = replaceReleaseInfoBlock(current, notes)
  const parsed = parse(next).releaseInfo?.releaseNotes
  if (typeof parsed !== 'string' || parsed.trim() !== notes.trim()) {
    throw new Error('round-trip mismatch: the rendered YAML does not parse back to the bundled notes')
  }

  if (current === next) {
    console.log(`[release-notes] up to date for ${version}`)
    return
  }
  if (check) {
    console.error(`[release-notes] electron-builder.yml drifted from release-history.json (${version})`)
    process.exit(1)
  }
  fs.writeFileSync(BUILDER_PATH, next)
  console.log(`[release-notes] rewrote electron-builder.yml for ${version} (${notes.length} chars)`)
}

module.exports = { readBundledNotes, renderReleaseInfoBlock, replaceReleaseInfoBlock }

if (require.main === module) {
  try {
    main()
  } catch (error) {
    console.error(`[release-notes] ${error.message}`)
    process.exit(1)
  }
}
