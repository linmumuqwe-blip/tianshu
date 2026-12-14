/**
 * Brand guard: user-visible copy must name this product, never the upstream one.
 *
 * Scans what a user can actually read - main-process locale catalogs (native dialogs, notifications, the OAuth
 * callback page), renderer locale catalogs (the app UI), every window <title> - and what the model reads as
 * instructions (bundled skills, builtin agent definitions). Both fail when the upstream product name, or the
 * old id of the builtin tool server, survives. Legal documents under resources/ are notices only: they carry
 * upstream attribution that must not be rewritten without a product decision.
 *
 * Wired into `pnpm check` as the `brand` task; run standalone with: node scripts/lint/brand-check.mjs [--json]
 */
import { readdirSync, readFileSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))

// Upstream product name. Matched case-insensitively after whitespace normalization.
const UPSTREAM = 'cherry studio'

const LOCALE_DIRS = ['src/main/i18n/locales', 'src/renderer/i18n/locales']
const WINDOW_ROOT = 'src/renderer/windows'
const NOTICE_DIRS = ['resources/cherry-studio']

// Prompt text the model treats as instructions. A stale product name here makes the model describe itself
// as the upstream app even when every user-visible string is clean, so it is held to the same bar.
const BUNDLED_SKILLS = 'resources/skills'
const PROMPT_DIRS = [BUNDLED_SKILLS, 'resources/builtin-agents']
const PROMPT_FILES = /\.(md|json)$/i

// Attribution files that ship inside a prompt directory (vendored skills keep their own NOTICE). They are
// never loaded as instructions, so they are notices like the legal documents rather than failures.
const ATTRIBUTION_FILE = /^(notice|license|copying)/i

// Upstream names of the bundled builtin agents. A locale value that still says "Cherry Support" puts an upstream
// name in front of the user even when the bundled agent.json is already renamed, and the catalog key itself keeps
// `cherry` on purpose (renaming keys buys nothing user-visible), so only the value is checked.
const LEGACY_ROLE_NAMES = ['cherry support', 'cherry assistant', 'cherry doctor']

// A bundled skill's folder name is its identity in the library and the name the model sees in its skill
// list, so an upstream-prefixed folder reintroduces the brand even when the copy inside it is clean.
const UPSTREAM_SKILL_PREFIX = /^cherry[-_]/i

// The builtin tool server's old id. The model reads wire names such as mcp__cherry-tools__web_search in
// skills and agent configs, so a leftover id both leaks the name and points at a server that no longer exists.
const LEGACY_SERVER_IDS = ['cherry-tools', 'cherry_tools']

// In-app entry points (feedback, releases, setup guides) must open this fork's repository. Migration, registry
// and download infrastructure is exempt on purpose: those read artifacts that only exist upstream.
const SOURCE_DIR = 'src'
const SOURCE_FILES = /\.(ts|tsx|js|mjs|cjs)$/i
const UPSTREAM_REPO_URL = /github\.com\/CherryHQ\/cherry-studio(?!-app)/i
const UPSTREAM_REPO_ALLOWED = [
  'src/main/data/migration/',
  'src/main/ai/localModel/',
  'src/main/utils/mobileAppDownload.ts'
]

const problems = []
const notices = []

const posix = (file) => relative(root, file).split(sep).join('/')

function collect(dir, test, out = []) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collect(full, test, out)
    else if (test(entry.name)) out.push(full)
  }
  return out
}

// Collapse any run of ASCII whitespace (or control characters) to a single space and lowercase.
function normalize(text) {
  let out = ''
  let spaced = false
  for (const char of text.toLowerCase()) {
    if (char.charCodeAt(0) <= 32) {
      if (!spaced && out) out += ' '
      spaced = true
      continue
    }
    out += char
    spaced = false
  }
  return out
}

function brandHits(text) {
  const normalized = normalize(text)
  let count = 0
  let at = normalized.indexOf(UPSTREAM)
  while (at !== -1) {
    count += 1
    at = normalized.indexOf(UPSTREAM, at + UPSTREAM.length)
  }
  return count
}

const roleNameHits = (text) => {
  const normalized = normalize(text)
  return LEGACY_ROLE_NAMES.filter((name) => normalized.includes(name))
}

const legacyServerHits = (text) => {
  const normalized = normalize(text)
  return LEGACY_SERVER_IDS.reduce((total, id) => total + normalized.split(id).length - 1, 0)
}

const excerpt = (text) => (text.length > 160 ? text.slice(0, 157) + '...' : text)

function scanCatalog(file) {
  const where = posix(file)
  let catalog
  try {
    catalog = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    problems.push({ file: where, key: '', detail: 'invalid JSON: ' + error.message })
    return
  }
  const visit = (value, path) => {
    if (typeof value === 'string') {
      if (brandHits(value)) {
        problems.push({ file: where, key: path, detail: excerpt(value) })
        return
      }
      const roles = roleNameHits(value)
      if (roles.length) {
        problems.push({
          file: where,
          key: path,
          detail: 'upstream builtin role name "' + roles.join('", "') + '": ' + excerpt(value)
        })
      }
      return
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, path + '[' + index + ']'))
      return
    }
    if (value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) visit(item, path ? path + '.' + key : key)
    }
  }
  visit(catalog, '')
}

function scanWindowTitle(file) {
  const html = readFileSync(file, 'utf8')
  const open = html.indexOf('<title>')
  const close = open === -1 ? -1 : html.indexOf('</title>', open)
  const title = open === -1 || close === -1 ? '' : html.slice(open + 7, close).trim()
  if (brandHits(title)) problems.push({ file: posix(file), key: '<title>', detail: excerpt(title) })
}

for (const dir of LOCALE_DIRS) {
  for (const file of collect(join(root, dir), (name) => name.endsWith('.json'))) scanCatalog(file)
}
for (const file of collect(join(root, WINDOW_ROOT), (name) => name === 'index.html')) scanWindowTitle(file)

function scanPromptFile(file) {
  const where = posix(file)
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  if (ATTRIBUTION_FILE.test(basename(file))) {
    const count = lines.reduce((total, line) => total + brandHits(line), 0)
    if (count) notices.push({ file: where, count })
    return
  }
  lines.forEach((line, index) => {
    const hits = brandHits(line)
    const legacy = legacyServerHits(line)
    if (!hits && !legacy) return
    const detail = hits ? 'upstream product name: ' : 'legacy builtin server id: '
    problems.push({ file: where, key: 'line ' + (index + 1), detail: detail + excerpt(line.trim()) })
  })
}

function scanBundledSkillFolders() {
  let entries
  try {
    entries = readdirSync(join(root, BUNDLED_SKILLS), { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !UPSTREAM_SKILL_PREFIX.test(entry.name)) continue
    problems.push({
      file: BUNDLED_SKILLS + '/' + entry.name,
      key: 'folder',
      detail: 'bundled skill folder still carries the upstream prefix'
    })
  }
}

function scanSourceRepoUrls() {
  const files = collect(join(root, SOURCE_DIR), (name) => SOURCE_FILES.test(name))
  for (const file of files) {
    const where = posix(file)
    if (where.includes('/__tests__/') || where.includes('/__mocks__/')) continue
    if (UPSTREAM_REPO_ALLOWED.some((prefix) => where.startsWith(prefix))) continue
    const lines = readFileSync(file, 'utf8').split(/\r?\n/)
    lines.forEach((line, index) => {
      const trimmed = line.trim()
      // A comment may cite an upstream issue for context; it is never opened by the app.
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return
      if (!UPSTREAM_REPO_URL.test(line)) return
      problems.push({
        file: where,
        key: 'line ' + (index + 1),
        detail: 'links to the upstream repository: ' + excerpt(trimmed)
      })
    })
  }
}

scanBundledSkillFolders()
scanSourceRepoUrls()

for (const dir of PROMPT_DIRS) {
  for (const file of collect(join(root, dir), (name) => PROMPT_FILES.test(name))) scanPromptFile(file)
}

for (const dir of NOTICE_DIRS) {
  for (const file of collect(join(root, dir), (name) => name.endsWith('.html'))) {
    const count = brandHits(readFileSync(file, 'utf8'))
    if (count) notices.push({ file: posix(file), count })
  }
}

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify({ problems, notices }, null, 2) + '\n')
} else {
  for (const problem of problems) {
    const label = problem.key ? problem.file + ':' + problem.key : problem.file
    process.stdout.write('[brand] ' + label + '\n        ' + problem.detail + '\n')
  }
  for (const notice of notices) {
    const label = '[brand] notice ' + notice.file + ' (' + notice.count + ')'
    process.stdout.write(label + ' upstream attribution kept - needs a product decision\n')
  }
  if (problems.length) {
    const files = new Set(problems.map((problem) => problem.file)).size
    process.stdout.write('[brand] ' + problems.length + ' brand occurrence(s) in ' + files + ' file(s)\n')
  } else {
    process.stdout.write('[brand] clean - ' + notices.length + ' notice(s)\n')
  }
}

process.exitCode = problems.length ? 1 : 0
