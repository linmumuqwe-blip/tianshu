import type { SettingsSearchEntry } from '../settingsSearch/types'

export const route = '/settings/about'

// Actionable rows only: version info lines stay out per D8. This build renders neither
// the update-check row (the updater is disabled) nor the debug-tools action, so the About
// section is intentionally empty — an indexed row without a JSX anchor would be a dead
// search hit.
export const entries: SettingsSearchEntry[] = [
]
