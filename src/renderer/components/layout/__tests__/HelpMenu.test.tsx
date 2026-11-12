// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as CherryStudioUi from '@cherrystudio/ui'
import { ThemeContext } from '@renderer/hooks/useTheme'
import { ThemeMode } from '@shared/data/preference/preferenceTypes'

const mocks = vi.hoisted(() => ({
  openReleaseNotes: vi.fn(),
  showDoctor: vi.fn()
}))

vi.mock('@cherrystudio/ui', async (importOriginal) => importOriginal<typeof CherryStudioUi>())

vi.mock('@logger', () => ({
  loggerService: { withContext: () => ({ error: vi.fn() }) }
}))

vi.mock('@renderer/hooks/useOpenReleaseNotes', () => ({
  useOpenReleaseNotes: () => mocks.openReleaseNotes
}))

vi.mock('@renderer/components/doctor', () => ({
  DoctorPopup: { show: (...args: unknown[]) => mocks.showDoctor(...args) }
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en-US', resolvedLanguage: 'en-US' },
    t: (key: string) => {
      if (key === 'settings.about.feedback.diagnostics.title') return 'Report a problem'
      if (key === 'settings.doctor.entry.title') return 'System diagnostics'
      return key
    }
  })
}))

import { HelpMenu } from '../HelpMenu'

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

beforeEach(() => {
  vi.clearAllMocks()
})

async function openMenu() {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'help.title' }))
  await screen.findByRole('button', { name: 'help.whats_new' })
  return user
}

function renderMenu(onRequestClose = vi.fn()) {
  render(
    <ThemeContext.Provider value={{ theme: ThemeMode.light, setTheme: vi.fn() } as never}>
      <HelpMenu onRequestClose={onRequestClose} />
    </ThemeContext.Provider>
  )
  return onRequestClose
}

describe('HelpMenu', () => {
  it('offers only the local entries: release notes, diagnostics report and system doctor', async () => {
    renderMenu()
    const user = await openMenu()

    expect(screen.getByRole('button', { name: 'help.whats_new' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Report a problem' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'System diagnostics' })).toBeVisible()

    // This fork ships no Cherry-hosted documentation and no feedback chooser.
    expect(screen.queryByRole('button', { name: 'help.guide' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'help.feedback' })).not.toBeInTheDocument()

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'help.whats_new' })).not.toBeInTheDocument())
  })

  it('closes the menu and opens release notes', async () => {
    const onRequestClose = renderMenu()
    const user = await openMenu()

    await user.click(screen.getByRole('button', { name: 'help.whats_new' }))

    await waitFor(() => expect(mocks.openReleaseNotes).toHaveBeenCalled())
    expect(onRequestClose).toHaveBeenCalled()
  })

  it('closes the menu and opens the diagnostics report panel', async () => {
    const onRequestClose = renderMenu()
    const user = await openMenu()

    await user.click(screen.getByRole('button', { name: 'Report a problem' }))

    await waitFor(() => expect(mocks.showDoctor).toHaveBeenCalledWith({ initialPanel: 'report' }))
    expect(onRequestClose).toHaveBeenCalled()
  })

  it('opens the system doctor panel', async () => {
    renderMenu()
    const user = await openMenu()

    await user.click(screen.getByRole('button', { name: 'System diagnostics' }))

    await waitFor(() => expect(mocks.showDoctor).toHaveBeenCalledWith({ initialPanel: 'checks' }))
  })
})
