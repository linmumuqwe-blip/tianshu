/**
 * In-place menu list.
 *
 * The pet window is only 560x315, so this walks the tree instead of flying out
 * submenus: picking a branch replaces the list with its children and prepends a "back"
 * row. `path` is kept by the caller so the menu remembers where it was while a branch
 * action (wallet, memes) loads its data.
 */
import type { MouseEvent } from 'react'

import { isPetMenuBranch, type PetMenuNode } from './petMenu'

export interface PetMenuProps {
  nodes: PetMenuNode[]
  /** Rows above the current list, e.g. the wallet page or a back row. */
  onSelect: (node: PetMenuNode) => void
  onBack: (() => void) | null
  backLabel: string
  /** Extra rows rendered above the tree, used by the wallet page. */
  children?: React.ReactNode
  wide?: boolean
}

const PetMenu: React.FC<PetMenuProps> = ({ nodes, onSelect, onBack, backLabel, children, wide = false }) => {
  const stop = (event: MouseEvent) => event.stopPropagation()

  return (
    <div className={wide ? 'pet-menu pet-menu-wallet' : 'pet-menu'} onPointerDown={stop} onContextMenu={stop}>
      {onBack && (
        <button type="button" className="pet-menu-item" onClick={onBack}>
          {backLabel}
        </button>
      )}
      {children}
      {nodes.map((node) =>
        isPetMenuBranch(node) ? (
          <button key={node.id} type="button" className="pet-menu-item pet-menu-sub" onClick={() => onSelect(node)}>
            {node.label}
            <span className="pet-menu-caret" aria-hidden="true">
              ▸
            </span>
          </button>
        ) : (
          <button key={node.id} type="button" className="pet-menu-item" onClick={() => onSelect(node)}>
            {node.label}
          </button>
        )
      )}
    </div>
  )
}

export default PetMenu
