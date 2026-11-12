import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/hooks/useAvatar', () => ({
  default: () => 'file:///tmp/avatar.png'
}))

import { useMessageHeaderCapabilities } from '../useMessageHeaderCapabilities'

describe('useMessageHeaderCapabilities', () => {
  it('exposes the avatar only and no identity-editor action', () => {
    const { result } = renderHook(() => useMessageHeaderCapabilities())

    expect(result.current.userProfile).toEqual({ avatar: 'file:///tmp/avatar.png' })
    expect(result.current).not.toHaveProperty('openUserProfile')
  })
})
