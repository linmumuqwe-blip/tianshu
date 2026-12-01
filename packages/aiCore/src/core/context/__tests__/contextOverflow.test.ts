import { APICallError } from 'ai'
import { describe, expect, it } from 'vitest'

import { isContextOverflowError } from '../contextOverflow'

describe('context overflow classification', () => {
  it.each([
    { message: 'The request cannot be processed', data: { error: { code: 'context_length_exceeded' } } },
    { message: "This model's maximum context length is 1048576 tokens. However, you requested 1065651 tokens." },
    { message: "This model's maximum context length is 1048576 tokens" },
    { message: 'Input exceeds the context limit (1048568 tokens)' },
    { message: 'request (518 tokens) exceeds the available context size (512 tokens), try increasing it' },
    { message: "The input is longer than the model's context length" },
    { message: 'input token count exceeds the maximum' },
    // llama.cpp / llama-server reject with this exact phrasing; it says "context size" where
    // every cloud provider says "context window", so it needs its own anchor or a local model's
    // overflow reads as an unexplained 400.
    { message: 'request (36052 tokens) exceeds the available context size (32768 tokens), try increasing it' },
    // Ollama surfaces the same server message behind its own prefix.
    { message: 'API Error: 400 request (24636 tokens) exceeds the available context size (16384 tokens)' },
    { message: 'the prompt is too long for the available context size' },
    { message: 'Input length 17063468 exceeds the maximum length 1048566' }
  ])('recognizes context overflow from a provider error', ({ message, data }) => {
    expect(
      isContextOverflowError(new APICallError({ message, data, statusCode: 400, url: 'test', requestBodyValues: {} }))
    ).toBe(true)
  })

  // The phrase alone must not match: settings UIs and docs talk about context size without any
  // overflow taking place, and a false positive would misdirect the user away from the real cause.
  it.each([
    { message: 'Invalid available context size: must be a positive integer', statusCode: 400 },
    { message: 'Available context size is configurable in Settings', statusCode: 400 }
  ])('does not treat a context-size setting problem as overflow', ({ message, statusCode }) => {
    expect(isContextOverflowError(new APICallError({ message, statusCode, url: 'test', requestBodyValues: {} }))).toBe(
      false
    )
  })

  it.each([
    { message: 'Invalid context window parameter', statusCode: 400 },
    { message: 'rate limit: too many tokens', statusCode: 400 },
    { message: 'authentication failed: context_length_exceeded', statusCode: 400 },
    { message: 'context_length_exceeded', statusCode: 429 },
    { message: 'context_length_exceeded', statusCode: 500 }
  ])('does not treat other failures as overflow', ({ message, statusCode }) => {
    expect(isContextOverflowError(new APICallError({ message, statusCode, url: 'test', requestBodyValues: {} }))).toBe(
      false
    )
  })

  it('requires upstream evidence for a plain stream error', () => {
    const payload = { message: 'The request cannot be processed', providerErrorCategory: 'context_length' }
    expect(isContextOverflowError(payload)).toBe(false)
    expect(isContextOverflowError({ ...payload, error: { code: 'context_length_exceeded' } })).toBe(true)
  })
})
