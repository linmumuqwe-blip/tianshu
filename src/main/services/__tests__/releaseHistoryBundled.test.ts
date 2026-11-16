import fs from 'node:fs'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { localizeReleaseNotes, parseReleaseHistory, validateCurrentReleaseHistory } from '@shared/utils/releaseNotes'

const historyPath = 'resources/cherry-studio/release-history.json'
const packageJsonPath = 'package.json'
const builderConfigPath = 'electron-builder.yml'

function readBundledHistory() {
  return parseReleaseHistory(fs.readFileSync(historyPath, 'utf8'))
}

describe('bundled release history', () => {
  it('contains the running version with bilingual notes', () => {
    const { version } = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as { version: string }
    const history = readBundledHistory()

    expect(() =>
      validateCurrentReleaseHistory({ version, releaseNotes: history[0]?.releaseNotes ?? '' }, history)
    ).not.toThrow()
    const entry = history.find((item) => item.version === version)
    expect(entry, `release-history.json must describe ${version}`).toBeDefined()
    expect(entry?.releaseNotes).toContain('<!--LANG:en-->')
    expect(entry?.releaseNotes).toContain('<!--LANG:zh-CN-->')
    expect(entry?.releaseNotes.trimEnd().endsWith('<!--LANG:END-->')).toBe(true)
  })

  it('uses the category-chip syntax the release-notes renderer highlights', () => {
    const { version } = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as { version: string }
    const entry = readBundledHistory().find((item) => item.version === version)

    const chinese = localizeReleaseNotes(entry?.releaseNotes ?? '', 'zh-CN')
    const categoryLines = chinese.split('\n').filter((line) => /^- \[[^\]]{1,32}\]\s/.test(line))
    expect(categoryLines.length).toBeGreaterThanOrEqual(8)

    // Every bullet in this fork's entry names a category so the renderer shows a chip instead of raw brackets.
    const bulletLines = chinese.split('\n').filter((line) => line.startsWith('- '))
    expect(categoryLines.length).toBe(bulletLines.length)
  })

  it('keeps electron-builder.yml releaseInfo.releaseNotes identical to the bundled entry', () => {
    // The in-app "release notes" page renders releaseInfo.releaseNotes; the history list renders
    // release-history.json. Drift ships a build whose notes describe a different version.
    const { version } = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as { version: string }
    const config = parse(fs.readFileSync(builderConfigPath, 'utf8')) as {
      releaseInfo?: { releaseNotes?: unknown }
    }
    const entry = readBundledHistory().find((item) => item.version === version)

    const releaseNotes = config.releaseInfo?.releaseNotes
    expect(typeof releaseNotes).toBe('string')
    expect((releaseNotes as string).trim()).toBe((entry?.releaseNotes ?? '').trim())
  })
})
