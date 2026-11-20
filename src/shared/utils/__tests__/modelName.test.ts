import { describe, expect, it } from 'vitest'

import { displayModelName, looksLikeModelPath } from '../modelName'

describe('displayModelName', () => {
  it('shortens a Windows model path to its file name without the extension', () => {
    expect(displayModelName('D:\\AI下载文件\\models\\DeepSeek-V3\\DeepSeek-V3.Q6_K.gguf')).toBe('DeepSeek-V3.Q6_K')
  })

  it('shortens a posix model path', () => {
    expect(displayModelName('/home/user/models/qwen2.5-7b.gguf')).toBe('qwen2.5-7b')
    expect(displayModelName('/home/user/models/qwen2.5-7b')).toBe('qwen2.5-7b')
  })

  it('keeps ordinary vendor/model ids untouched', () => {
    expect(displayModelName('meta-llama/Llama-3-8B')).toBe('meta-llama/Llama-3-8B')
    expect(displayModelName('Qwen/Qwen3-8B')).toBe('Qwen/Qwen3-8B')
    expect(displayModelName('deepseek-chat')).toBe('deepseek-chat')
    expect(displayModelName('anthropic/claude-3.5-sonnet')).toBe('anthropic/claude-3.5-sonnet')
  })

  it('handles empty and whitespace values', () => {
    expect(displayModelName('')).toBe('')
    expect(displayModelName('   ')).toBe('   ')
  })
})

describe('looksLikeModelPath', () => {
  it('detects paths and leaves ids alone', () => {
    expect(looksLikeModelPath('C:\\models\\a.gguf')).toBe(true)
    expect(looksLikeModelPath('/opt/models/a.gguf')).toBe(true)
    expect(looksLikeModelPath('a.gguf')).toBe(true)
    expect(looksLikeModelPath('Qwen/Qwen3-8B')).toBe(false)
  })
})
