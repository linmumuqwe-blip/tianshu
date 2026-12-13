import type { SettingsSearchEntry } from '../settingsSearch/types'

export const route = '/settings/about'

// Actionable rows only: version info lines stay out per D8. This build renders neither the
// update-check row (the updater is disabled) nor any other action, so nothing is searchable here.
export const entries: SettingsSearchEntry[] = []
