import { describe, expect, it } from 'vitest'

import {
  getAgentAvatar,
  getAgentAvatarForDisplay,
  getAgentAvatarFromConfiguration,
  getAgentDescriptionForDisplay,
  getAssistantAvatarForDisplay,
  getPermissionModeCards,
  isBuiltinAssistantAgent,
  isStockAssistantEmoji,
  isStockDefaultAssistant
} from '../agent'

describe('agent utilities', () => {
  it('preserves non-blank stored avatars after trimming', () => {
    expect(getAgentAvatar('  🦞  ')).toBe('🦞')
  })

  it('prefers an uploaded image while retaining the configured emoji fallback', () => {
    expect(getAgentAvatarFromConfiguration({ avatar: '🌟' }, 'file:///avatar.webp')).toBe('file:///avatar.webp')
    expect(getAgentAvatarFromConfiguration({ avatar: '🌟' })).toBe('🌟')
  })

  it('uses the app mark as the builtin assistant avatar while keeping emoji agents untouched', () => {
    expect(getAgentAvatarForDisplay({ avatar: '🧭', builtin_role: 'assistant' })).toMatch(/logo/)
    expect(getAgentAvatarForDisplay({ avatar: '🧭', builtin_role: 'assistant' }, 'file:///a.webp')).toBe(
      'file:///a.webp'
    )
    expect(getAgentAvatarForDisplay({ avatar: '🦞' })).toBe('🦞')
    expect(isBuiltinAssistantAgent({ builtin_role: 'assistant' })).toBe(true)
    expect(isBuiltinAssistantAgent({ builtin_role: 'support' })).toBe(false)
    expect(isBuiltinAssistantAgent(null)).toBe(false)
  })

  it('uses the app mark for the seeded stock assistant only while it keeps its stock name and emoji', () => {
    expect(getAssistantAvatarForDisplay({ name: '天枢助手', emoji: '😀' })).toMatch(/logo/)
    expect(getAssistantAvatarForDisplay({ name: 'Tianshu Assistant', emoji: '😀' })).toMatch(/logo/)
    expect(getAssistantAvatarForDisplay({ name: '我的助手', emoji: '😀' })).toBe('😀')
    expect(getAssistantAvatarForDisplay({ name: '天枢助手', emoji: '🦞' })).toBe('🦞')
    expect(getAssistantAvatarForDisplay({ name: '天枢助手', emoji: '😀', avatarSrc: 'file:///a.webp' })).toBe(
      'file:///a.webp'
    )
    expect(getAssistantAvatarForDisplay(null)).toBeUndefined()
    expect(isStockDefaultAssistant({ name: '天枢助手', emoji: '😀' })).toBe(true)
    expect(isStockDefaultAssistant({ name: '天枢助手', emoji: '🦞' })).toBe(false)
    expect(isStockDefaultAssistant(null)).toBe(false)
  })

  it('identifies the stock assistant by emoji alone where no name is available', () => {
    expect(isStockAssistantEmoji('😀')).toBe(true)
    expect(isStockAssistantEmoji(' 🧭 ')).toBe(true)
    expect(isStockAssistantEmoji('🦞')).toBe(false)
    expect(isStockAssistantEmoji(undefined)).toBe(false)
    expect(isStockAssistantEmoji(null)).toBe(false)
  })

  it('uses localized builtin Cherry Assistant description only when the stored description is empty', () => {
    const t = (key: string) => `translated:${key}`
    expect(
      getAgentDescriptionForDisplay(
        { description: '', configuration: { builtin_role: 'assistant' } },
        t as Parameters<typeof getAgentDescriptionForDisplay>[1]
      )
    ).toBe('translated:agent.builtin.cherry_assistant.description')
    expect(
      getAgentDescriptionForDisplay(
        { description: 'User description', configuration: { builtin_role: 'assistant' } },
        t as Parameters<typeof getAgentDescriptionForDisplay>[1]
      )
    ).toBe('User description')
  })
})

describe('getPermissionModeCards', () => {
  it('drops the unsupported plan mode for pi-durable agents but keeps auto', () => {
    const modes = getPermissionModeCards('pi-durable').map((card) => card.mode)
    expect(modes).not.toContain('plan')
    expect(modes).toEqual(expect.arrayContaining(['default', 'acceptEdits', 'auto', 'bypassPermissions']))
  })
})
