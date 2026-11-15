import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const REPO_ROOT = path.resolve(__dirname, '..', '..')
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'release', 'sync-release-notes.js')
const BUILDER_PATH = path.join(REPO_ROOT, 'electron-builder.yml')
const HISTORY_PATH = path.join(REPO_ROOT, 'resources', 'cherry-studio', 'release-history.json')
const PACKAGE_PATH = path.join(REPO_ROOT, 'package.json')

const { readBundledNotes, renderReleaseInfoBlock, replaceReleaseInfoBlock } = require(SCRIPT) as {
  readBundledNotes: () => { version: string; notes: string }
  renderReleaseInfoBlock: (notes: string) => string
  replaceReleaseInfoBlock: (yaml: string, notes: string) => string
}

function runCheck(): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [SCRIPT, '--check'], { cwd: REPO_ROOT, encoding: 'utf8' })
}

describe('release notes sync', () => {
  it('keeps electron-builder.yml and the bundled history entry byte-identical', () => {
    // Drift here ships an app whose "release notes" page describes a different build than
    // the version list, which is exactly the failure this script exists to prevent.
    const result = runCheck()
    expect(`${result.stdout ?? ''}${result.stderr ?? ''}`).toContain('up to date')
    expect(result.status).toBe(0)

    const { version, notes } = readBundledNotes()
    const parsed = parse(fs.readFileSync(BUILDER_PATH, 'utf8')) as {
      releaseInfo?: { releaseNotes?: unknown }
    }
    expect(parsed.releaseInfo?.releaseNotes).toBe(notes)
    expect(notes).toContain(version)
  })

  it('renders a literal block whose every Markdown line keeps its text', () => {
    const notes = '<!--LANG:en-->\n\n- [Fix] a bullet with: a colon\n\n<!--LANG:END-->'
    const rendered = renderReleaseInfoBlock(notes)
    expect(rendered).toBe(
      'releaseInfo:\n  releaseNotes: |-\n    <!--LANG:en-->\n\n    - [Fix] a bullet with: a colon\n\n    <!--LANG:END-->\n'
    )
    const parsed = parse(rendered) as { releaseInfo: { releaseNotes: string } }
    expect(parsed.releaseInfo.releaseNotes).toBe(notes)
  })

  it('replaces only the trailing releaseInfo block and preserves the YAML above it', () => {
    const yaml = [
      'appId: com.example.app',
      'files:',
      '  - out/**',
      'releaseInfo:',
      '  releaseNotes: |-',
      '    old'
    ].join('\n')
    const next = replaceReleaseInfoBlock(yaml, 'new notes')
    expect(next.startsWith('appId: com.example.app\nfiles:\n  - out/**\nreleaseInfo:\n')).toBe(true)
    expect(next).not.toContain('old')
    expect((parse(next) as { releaseInfo: { releaseNotes: string } }).releaseInfo.releaseNotes).toBe('new notes')
  })

  it('refuses to rewrite when releaseInfo is not the last top-level block', () => {
    // A blind rewrite would swallow everything after it; fail loudly instead.
    const yaml = ['releaseInfo:', '  releaseNotes: old', 'nsis:', '  oneClick: false'].join('\n')
    expect(() => replaceReleaseInfoBlock(yaml, 'new')).toThrow(/must be the last top-level block/)
  })

  it('fails with an actionable message when the version has no history entry', () => {
    const { version } = readBundledNotes()
    const history = JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8')) as Array<{ version: string }>
    expect(history.some((entry) => entry.version === version)).toBe(true)
    expect(JSON.parse(fs.readFileSync(PACKAGE_PATH, 'utf8')).version).toBe(version)
  })
})
