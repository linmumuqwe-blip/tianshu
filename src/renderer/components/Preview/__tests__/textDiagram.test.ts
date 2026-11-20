import { describe, expect, it } from 'vitest'

import { parseTextDiagram } from '../textDiagram'

const architecture = `┌─────────────────────┐
│ API Gateway /       │
│ Frontend            │
└─────────────────────┘
          │
          ▼
┌─────────────────────┐
│ Quota-Manager       │
│ (微服务 / 云函数)    │
└─────────────────────┘
          │
          ▼
┌─────────────────────┐
│ Billing & Sync      │
└─────────────────────┘`

describe('parseTextDiagram', () => {
  it('extracts a vertical box-and-arrow architecture diagram', () => {
    const nodes = parseTextDiagram(architecture)

    expect(nodes).not.toBeNull()
    expect(nodes).toHaveLength(3)
    expect(nodes?.[0].lines).toEqual(['API Gateway /', 'Frontend'])
    expect(nodes?.[1].lines).toEqual(['Quota-Manager', '(微服务 / 云函数)'])
    expect(nodes?.[2].lines).toEqual(['Billing & Sync'])
  })

  it('leaves plain text and arrow-less tables alone', () => {
    expect(parseTextDiagram('just some text')).toBeNull()
    expect(parseTextDiagram('| Name | Value |\n| --- | --- |\n| A | 1 |')).toBeNull()
    expect(parseTextDiagram('+---+---+\n| A | B |\n+---+---+')).toBeNull()
  })
})
