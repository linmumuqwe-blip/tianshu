import '@testing-library/jest-dom/vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  request: vi.fn(),
  search: {} as Record<string, unknown>,
  showDoctor: vi.fn()
}))

vi.mock('@renderer/components/doctor', () => ({
  DoctorPopup: { show: (...args: unknown[]) => mocks.showDoctor(...args) }
}))

vi.mock('@renderer/ipc', () => ({
  ipcApi: { request: mocks.request }
}))

vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname: '/settings/about' }),
  useNavigate: () => mocks.navigate,
  useSearch: () => mocks.search
}))

vi.mock('@renderer/hooks/useTheme', () => ({
  useTheme: () => ({ theme: 'light' })
}))

vi.mock('@renderer/components/sandbox/SandboxDialog', () => ({
  default: ({ open }: { open: boolean }) => (open ? <div role="dialog">sandbox-diagnostics</div> : null)
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key })
}))

// Forwards alt so the decorative logo stays identifiable in assertions.
vi.mock('@renderer/components/icons/LogoAvatar', () => ({
  default: ({ logo, alt }: { logo: string; alt?: string }) => <img src={logo} alt={alt} />
}))

import { AboutSettings } from '..'

async function renderAboutSettings() {
  render(<AboutSettings />)
  await waitFor(() => expect(mocks.request).toHaveBeenCalledWith('app.get_info'))
}

describe('AboutSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.search = {}
    mocks.request.mockImplementation(async (route: string) => {
      if (route === 'app.get_info') return { isPortable: false, version: '2.0.0' }
      return undefined
    })
  })

  it('shows only the fork product card, intro and signature', async () => {
    await renderAboutSettings()

    expect(screen.getByText('天枢')).toBeInTheDocument()
    expect(screen.getByText('v2.0.0')).toBeInTheDocument()
    expect(screen.getByText(/天枢AI是一款集多模型对话/)).toBeInTheDocument()
    expect(screen.getByText('夜华网络出品')).toBeInTheDocument()
  })

  it('renders no update, repository, website or feedback entries', async () => {
    await renderAboutSettings()

    // The fork removes every upstream link and the updater UI from this page.
    expect(screen.queryByText('自动更新')).not.toBeInTheDocument()
    expect(screen.queryByText('更新日志')).not.toBeInTheDocument()
    expect(screen.queryByText('官方网站')).not.toBeInTheDocument()
    expect(screen.queryByText('开源项目')).not.toBeInTheDocument()
    expect(screen.queryByText('意见反馈')).not.toBeInTheDocument()
    expect(screen.queryByText('企业版')).not.toBeInTheDocument()
    expect(screen.queryByText('调试面板')).not.toBeInTheDocument()
    expect(screen.queryByText('Cherry Studio')).not.toBeInTheDocument()
  })

  it('indexes only About rows whose anchor this build renders', async () => {
    const { entries } = await import('../about.search')
    await renderAboutSettings()

    expect(entries.map((entry) => entry.anchorId)).toEqual(['sandbox'])
    expect(document.getElementById('setting-about-sandbox')).not.toBeNull()
  })

  it('opens the sandbox diagnostics dialog from its row', async () => {
    const user = userEvent.setup()
    await renderAboutSettings()

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'common.open' }))

    expect(screen.getByRole('dialog')).toHaveTextContent('sandbox-diagnostics')
  })

  it('opens an externally requested Doctor panel and consumes only that query', async () => {
    mocks.search = { doctor: 'report', focusId: 'support' }

    await renderAboutSettings()

    await waitFor(() => expect(mocks.showDoctor).toHaveBeenCalledWith({ initialPanel: 'report' }))
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/settings/about',
      search: expect.any(Function),
      replace: true
    })

    const updateSearch = mocks.navigate.mock.calls[0][0].search as (
      previous: Record<string, unknown>
    ) => Record<string, unknown>
    expect(updateSearch({ doctor: 'report', focusId: 'support' })).toEqual({ focusId: 'support' })
  })
})
