export type SettingsPath = '/settings' | `/settings?${string}` | '/settings/provider' | `/settings/${string}`

// Tianshu: the Personal Profile settings page was removed with the brand rework,
// so the settings entry point goes back to the provider page.
export const DEFAULT_SETTINGS_PATH = '/settings/provider' as const satisfies SettingsPath

export function isSettingsPath(value: unknown): value is SettingsPath {
  return (
    typeof value === 'string' &&
    (value === '/settings' || value.startsWith('/settings?') || value.startsWith('/settings/'))
  )
}

export function normalizeSettingsPath(value: unknown): SettingsPath {
  return isSettingsPath(value) ? value : DEFAULT_SETTINGS_PATH
}
