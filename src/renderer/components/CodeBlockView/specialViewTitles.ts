export type SpecialViewTitleKey = 'chat.block.diagram' | 'chat.block.chart'

/** Titles for the block card wrapping a language's special view. */
export function specialViewTitleKey(language: string): SpecialViewTitleKey {
  return language === 'mermaid' ? 'chat.block.diagram' : 'chat.block.chart'
}
