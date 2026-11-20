import { Maximize2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { cn } from '@renderer/utils/style'

import { BlockActionButton } from './BlockActionButton'
import { BlockHeader } from './BlockHeader'

export interface BlockCardProps {
  title: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  contentClassName?: string
  expandable?: boolean
  expandLabel?: string
  dialogLabel?: string
  closeLabel?: string
}

export function BlockCard({
  title,
  icon,
  actions,
  children,
  className,
  contentClassName,
  expandable = false,
  expandLabel = 'Fullscreen',
  dialogLabel,
  closeLabel = 'Close'
}: BlockCardProps) {
  const [expanded, setExpanded] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)
  const wasExpanded = useRef(false)

  useEffect(() => {
    if (!expanded) {
      if (wasExpanded.current) {
        wasExpanded.current = false
        window.setTimeout(() => expandRef.current?.focus(), 0)
      }
      return
    }

    wasExpanded.current = true
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setExpanded(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    const focusTimer = window.setTimeout(
      () => panelRef.current?.querySelector<HTMLButtonElement>('[data-block-close]')?.focus(),
      0
    )

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      window.clearTimeout(focusTimer)
    }
  }, [expanded])

  const inlineActions = (
    <>
      {actions}
      {expandable ? (
        <BlockActionButton ref={expandRef} label={expandLabel} icon={<Maximize2 />} onClick={() => setExpanded(true)} />
      ) : null}
    </>
  )

  const inlineCard = (
    <div
      data-ui="block-card"
      className={cn(
        'group w-full min-w-0 overflow-hidden rounded-xl border-[0.5px] border-border bg-background',
        className
      )}>
      <BlockHeader title={title} icon={icon} actions={inlineActions} />
      <div className={cn('min-w-0', contentClassName)}>{children}</div>
    </div>
  )

  if (!expanded) return inlineCard

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setExpanded(false)
      }}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={dialogLabel ?? (typeof title === 'string' ? title : undefined)}
        className="group flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl">
        <BlockHeader
          title={title}
          icon={icon}
          actions={actions}
          onClose={() => setExpanded(false)}
          closeLabel={closeLabel}
        />
        <div className={cn('min-h-0 flex-1 overflow-auto', contentClassName)}>{children}</div>
      </div>
    </div>,
    document.body
  )
}
