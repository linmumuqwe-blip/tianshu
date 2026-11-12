import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '@renderer/i18n/resolver'

const mocks = vi.hoisted(() => ({
  openSettingsTab: vi.fn(),
  onRequestClose: vi.fn()
}))

vi.mock('@renderer/services/mainWindowNavigation', () => ({
  openSettingsTab: mocks.openSettingsTab
}))

vi.mock('../NotificationCenter', () => ({
  NotificationCenterButton: () => <div data-testid="notification-center" />
}))

vi.mock('../layout/AppearanceMenu', () => ({
  AppearanceMenu: () => <div data-testid="appearance-menu" />
}))

vi.mock('@renderer/components/command', () => ({
  CommandShortcut: () => null
}))

import { UserAccountPanel } from '../UserAccountPanel'

describe('UserAccountPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('opens settings from the settings row and closes the panel', async () => {
    const user = userEvent.setup()
    render(<UserAccountPanel onRequestClose={mocks.onRequestClose} />)

    await user.click(screen.getByRole('button', { name: new RegExp(i18n.t('common.settings')) }))

    expect(mocks.onRequestClose).toHaveBeenCalled()
    expect(mocks.openSettingsTab).toHaveBeenCalledWith()
  })

  it('renders only local entries plus the passed children', () => {
    render(
      <UserAccountPanel>
        <div data-testid="help-menu" />
      </UserAccountPanel>
    )

    expect(screen.getByTestId('notification-center')).toBeInTheDocument()
    expect(screen.getByTestId('appearance-menu')).toBeInTheDocument()
    expect(screen.getByTestId('help-menu')).toBeInTheDocument()
    expect(screen.getByText(i18n.t('common.settings'))).toBeInTheDocument()
  })

  it('renders no identity, subscription or quota entry', () => {
    render(<UserAccountPanel />)

    // This fork ships no identity editor row and no Cherry-hosted account surfaces.
    expect(screen.queryByText(i18n.t('settings.profile.title'))).not.toBeInTheDocument()
    expect(screen.queryByText(i18n.t('settings.general.user_name.label'))).not.toBeInTheDocument()
    expect(screen.queryByText(i18n.t('settings.subscription.card_label'))).not.toBeInTheDocument()
    expect(screen.queryByText(i18n.t('settings.subscription.go_to_subscribe'))).not.toBeInTheDocument()
    expect(screen.queryByText(i18n.t('settings.provider.cherry_cloud.login'))).not.toBeInTheDocument()
    expect(screen.queryByTestId('subscribe-reminder-dot')).not.toBeInTheDocument()
  })
})
