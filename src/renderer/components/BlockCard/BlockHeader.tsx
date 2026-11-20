import { X } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@renderer/utils/style'

export interface BlockHeaderProps {
  title: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  onClose?: () => void
  closeLabel?: string
}

export function BlockHeader({ title, icon, actions, onClose, closeLabel = 'Close' }: BlockHeaderProps) {
  return (
    <div className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-border-subtle px-3 text-xs text-muted-foreground">
      <div className="flex min-w-0 items-center gap-2">
        {icon ? <span className="flex shrink-0 items-center [&_svg]:size-3.5">{icon}</span> : null}
        <span className="truncate">{title}</span>
      </div>
      <div
        className={cn(
          'flex shrink-0 items-center gap-1 transition-opacity',
          'opacity-60 group-hover:opacity-100 focus-within:opacity-100'
        )}>
        {actions}
        {onClose ? (
          <button
            type="button"
            data-block-close
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none [&_svg]:size-3.5">
            <X />
          </button>
        ) : null}
      </div>
    </div>
  )
}
