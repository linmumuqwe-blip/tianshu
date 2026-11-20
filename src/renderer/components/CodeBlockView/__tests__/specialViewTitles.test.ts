import { describe, expect, it } from 'vitest'

import { specialViewTitleKey } from '../specialViewTitles'

describe('specialViewTitleKey', () => {
  it('labels Mermaid as a flowchart and the other special views as charts', () => {
    expect(specialViewTitleKey('mermaid')).toBe('chat.block.diagram')
    expect(specialViewTitleKey('plantuml')).toBe('chat.block.chart')
    expect(specialViewTitleKey('svg')).toBe('chat.block.chart')
    expect(specialViewTitleKey('echarts')).toBe('chat.block.chart')
    expect(specialViewTitleKey('javascript')).toBe('chat.block.chart')
  })
})
