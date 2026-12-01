import type { SettingsSearchEntry } from '../settingsSearch/types'

export const route = '/settings/about'

// Actionable rows only: version info lines stay out per D8. This build renders neither
// the update-check row (the updater is disabled) nor the upstream debug-tools action; the
// sandbox diagnostics row (upstream 2.2.6) is the one action this page still exposes.
export const entries: SettingsSearchEntry[] = [
  {
    anchorId: 'sandbox',
    titleKey: 'settings.about.sandbox.title',
    groupKey: 'settings.about.title',
    aliases: ['sandbox', '沙盒', '诊断', 'diagnostics']
  }
]
