import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type * as CherryStudioUi from '@cherrystudio/ui'
import { captureElement } from '@renderer/utils/image'

import { AppMarkdown } from '../AppMarkdown'
import { MarkdownHostProvider } from '../MarkdownHostProvider'

vi.mock('@cherrystudio/ui', async (importOriginal) => importOriginal<typeof CherryStudioUi>())
vi.mock('react-i18next', () => {
  const t = (key: string) => key
  return { useTranslation: () => ({ t }) }
})
vi.mock('@renderer/utils/image', () => ({
  captureElement: vi.fn()
}))

const captureElementMock = vi.mocked(captureElement)

const table = '| Name | Value |\n| --- | --- |\n| Result | 42 |'

describe('Markdown table host capabilities', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('copies only the table source and exports its rendered cells', async () => {
    const user = userEvent.setup()
    const copyRichContent = vi.fn()
    const exportTableAsExcel = vi.fn().mockResolvedValue(true)
    render(
      <MarkdownHostProvider copyRichContent={copyRichContent} exportTableAsExcel={exportTableAsExcel}>
        <AppMarkdown>{`Before\n\n${table}\n\nAfter`}</AppMarkdown>
      </MarkdownHostProvider>
    )
    await user.click(screen.getByRole('button', { name: 'common.copy' }))
    expect(copyRichContent).toHaveBeenCalledWith(
      { plainText: table, html: expect.stringContaining('<td>42</td>') },
      { successMessage: 'message.copied' }
    )
    await user.click(screen.getByRole('button', { name: 'common.export.excel' }))
    expect(exportTableAsExcel).toHaveBeenCalledWith([
      ['Name', 'Value'],
      ['Result', '42']
    ])
  })

  it('renders the table as a card and downloads it as PNG', async () => {
    const user = userEvent.setup()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    captureElementMock.mockResolvedValue('data:image/png;base64,x')
    try {
      render(
        <MarkdownHostProvider copyRichContent={vi.fn()} exportTableAsExcel={vi.fn()}>
          <AppMarkdown>{table}</AppMarkdown>
        </MarkdownHostProvider>
      )

      expect(screen.getByText('chat.block.table')).toBeVisible()
      expect(screen.getByRole('button', { name: 'chat.block.download_png' })).toBeVisible()
      expect(screen.getByRole('button', { name: 'chat.block.fullscreen' })).toBeVisible()

      await user.click(screen.getByRole('button', { name: 'chat.block.download_png' }))
      await waitFor(() => expect(captureElementMock).toHaveBeenCalledTimes(1))
      expect(clickSpy).toHaveBeenCalledTimes(1)
    } finally {
      clickSpy.mockRestore()
    }
  })

  it('opens the table in a fullscreen dialog and closes with Escape', async () => {
    const user = userEvent.setup()
    render(
      <MarkdownHostProvider copyRichContent={vi.fn()} exportTableAsExcel={vi.fn()}>
        <AppMarkdown>{table}</AppMarkdown>
      </MarkdownHostProvider>
    )

    await user.click(screen.getByRole('button', { name: 'chat.block.fullscreen' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows a plain table without card actions when no host provides them', () => {
    render(<AppMarkdown>{table}</AppMarkdown>)
    expect(screen.getByRole('cell', { name: '42' })).toBeVisible()
    expect(screen.queryByText('chat.block.table')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('reports a failed copy and permits retry', async () => {
    const user = userEvent.setup()
    const copyRichContent = vi
      .fn()
      .mockRejectedValueOnce(new Error('Clipboard unavailable'))
      .mockResolvedValue(undefined)
    const notifyError = vi.fn()
    render(
      <MarkdownHostProvider copyRichContent={copyRichContent} notifyError={notifyError}>
        <AppMarkdown>{table}</AppMarkdown>
      </MarkdownHostProvider>
    )
    await user.click(screen.getByRole('button', { name: 'common.copy' }))
    expect(notifyError).toHaveBeenCalledWith('message.copy.failed')
    await user.click(screen.getByRole('button', { name: 'common.copy' }))
    expect(copyRichContent).toHaveBeenLastCalledWith(
      { plainText: table, html: expect.stringContaining('<td>42</td>') },
      { successMessage: 'message.copied' }
    )
    expect(copyRichContent).toHaveBeenCalledTimes(2)
  })
})
