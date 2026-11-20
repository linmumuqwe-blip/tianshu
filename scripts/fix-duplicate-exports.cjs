#!/usr/bin/env node
/**
 * Some installs apply `@earendil-works/pi-ai`'s patch twice, which leaves a duplicated
 * `export { retainNestedToolCall }` in its entry files. Node then throws
 * `SyntaxError: Duplicate export of 'retainNestedToolCall'` on import, and the agent runtime
 * fails every request. Dropping the extra line is safe: the patch only needs the export once.
 *
 * Idempotent: a clean install is left untouched.
 */
const fs = require('node:fs')
const path = require('node:path')

const repoRoot = path.resolve(__dirname, '..')
const target = path.join(repoRoot, 'node_modules', '@earendil-works', 'pi-ai', 'dist')
const EXPORT_LINE = 'export { retainNestedToolCall } from "./nested-tool-records.js";'

let fixed = 0
for (const file of ['index.js', 'index.d.ts']) {
  const full = path.join(target, file)
  if (!fs.existsSync(full)) continue

  const lines = fs.readFileSync(full, 'utf8').split('\n')
  let seen = false
  const kept = []
  for (const line of lines) {
    if (line.trim() === EXPORT_LINE) {
      if (seen) {
        fixed += 1
        continue
      }
      seen = true
    }
    kept.push(line)
  }

  if (kept.length !== lines.length) {
    fs.writeFileSync(full, kept.join('\n'), 'utf8')
    console.log(`[fix-duplicate-exports] removed ${lines.length - kept.length} duplicate export(s) from dist/${file}`)
  }
}

if (fixed > 0) console.log(`[fix-duplicate-exports] done (${fixed} line(s) removed)`)
