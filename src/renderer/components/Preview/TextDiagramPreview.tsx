import { ArrowDown, Code2, Eye, Network } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BlockActionButton, BlockCard } from '@renderer/components/BlockCard'
import { cn } from '@renderer/utils/style'

import type { TextDiagramNode } from './textDiagram'

const PALETTES = [
  'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100',
  'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100',
  'border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-100',
  'border-violet-200 bg-violet-50 text-violet-900 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-100'
]

interface TextDiagramPreviewProps {
  nodes: TextDiagramNode[]
  source: string
}

export function TextDiagramPreview({ nodes, source }: TextDiagramPreviewProps) {
  const { t } = useTranslation()
  const [showSource, setShowSource] = useState(false)

  return (
    <BlockCard
      title={t('chat.block.diagram')}
      icon={<Network />}
      actions={
        <BlockActionButton
          label={showSource ? t('html_artifacts.preview') : t('html_artifacts.code')}
          icon={showSource ? <Eye /> : <Code2 />}
          onClick={() => setShowSource((current) => !current)}
        />
      }
      contentClassName="p-4">
      {showSource ? (
        <pre className="max-h-[420px] overflow-auto text-xs leading-relaxed whitespace-pre text-foreground">
          {source}
        </pre>
      ) : (
        <div className="flex flex-col items-center gap-0.5">
          {nodes.map((node, index) => (
            <div key={index} className="flex w-full flex-col items-center">
              <div
                className={cn(
                  'w-full max-w-[420px] rounded-[10px] border px-4 py-2.5 text-center',
                  PALETTES[index % PALETTES.length]
                )}>
                {node.lines.map((line, lineIndex) => (
                  <div
                    key={lineIndex}
                    className={lineIndex === 0 ? 'text-sm font-semibold' : 'mt-0.5 text-xs opacity-80'}>
                    {line}
                  </div>
                ))}
              </div>
              {index < nodes.length - 1 ? (
                <div className="flex flex-col items-center py-0.5 text-muted-foreground">
                  <div className="h-3 w-px bg-border" />
                  <ArrowDown className="size-4" aria-hidden />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </BlockCard>
  )
}
