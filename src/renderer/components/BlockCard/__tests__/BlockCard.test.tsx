import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { BlockActionButton, BlockCard } from '../index'

describe('BlockCard', () => {
  it('renders a title and action, and opens/closes fullscreen with Escape', async () => {
    const user = userEvent.setup()
    const onCopy = vi.fn()
    render(
      <BlockCard
        title="表格"
        actions={<BlockActionButton label="复制" icon={<span />} onClick={onCopy} />}
        expandable
        expandLabel="全屏"
        dialogLabel="表格"
        closeLabel="关闭">
        表格内容
      </BlockCard>
    )

    expect(screen.getByText('表格')).toBeVisible()
    await user.click(screen.getByRole('button', { name: '复制' }))
    expect(onCopy).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: '全屏' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes the fullscreen dialog from the close button', async () => {
    const user = userEvent.setup()
    render(
      <BlockCard title="表格" expandable expandLabel="全屏" dialogLabel="表格" closeLabel="关闭">
        表格内容
      </BlockCard>
    )

    await user.click(screen.getByRole('button', { name: '全屏' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '关闭' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
