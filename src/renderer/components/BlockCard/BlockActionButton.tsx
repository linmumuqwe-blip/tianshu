import { type ReactNode } from 'react'

import { cn } from '@renderer/utils/style'

export interface BlockActionButtonProps {
  label: string
  icon: ReactNode
  onClick: () => void
  disabled?: boolean
}

export const BlockActionButton = function BlockActionButton({
  ref,
  label,
  icon,
  onClick,
  disabled = false
}: BlockActionButtonProps & { ref?: React.RefObject<HTMLButtonElement | null> }) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors',
        'hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none',
        'disabled:pointer-events-none disabled:opacity-40',
        '[&_svg]:size-3.5'
      )}>
      {icon}
    </button>
  )
}
