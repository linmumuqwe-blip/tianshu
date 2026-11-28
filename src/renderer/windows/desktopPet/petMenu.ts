/**
 * Right-click menu tree.
 *
 * The pet lives in a 560x315 window, so a fly-out menu would run off the screen: the
 * tree is walked in place instead. A branch replaces the list with its children and a
 * "back" row, which keeps three levels (actions -> category -> action) usable without
 * ever leaving the window.
 *
 * Labels for the action tree come from `action-labels.json` next to the artwork: it is
 * data, not code, so the catalog can grow with the clip pack instead of with a
 * translation file.
 */
import actionLabels from '../../assets/images/desktopPet/action-labels.json'

export type PetMenuAction =
  | 'open_main'
  | 'wallet'
  | 'weather'
  | 'todo'
  | 'whisper'
  | 'chat'
  | 'memes'
  | 'sleep'
  | 'wake'
  | 'baifan'
  | 'reload'
  | 'home'
  | 'walk'
  | 'hide'
  | 'close'
  | 'action'
  | 'corner'

export interface PetMenuLeaf {
  id: string
  label: string
  action: PetMenuAction
  /** Action id for `action` leaves, corner name for `corner` leaves. */
  arg?: string
}

export interface PetMenuBranch {
  id: string
  label: string
  children: PetMenuNode[]
}

export type PetMenuNode = PetMenuLeaf | PetMenuBranch

export function isPetMenuBranch(node: PetMenuNode): node is PetMenuBranch {
  return 'children' in node
}

interface ActionLabelGroup {
  id: string
  name: string
  nameEn: string
  actions: string[]
}

interface ActionLabelCatalog {
  version: number
  groups: ActionLabelGroup[]
  names: Record<string, string>
  namesEn: Record<string, string>
}

const CATALOG = actionLabels as ActionLabelCatalog

/** Corners the menu offers. Order matches the settings page picker. */
export const PET_MENU_CORNERS = ['top_left', 'top_right', 'bottom_left', 'bottom_right'] as const

export function isChineseLocale(locale: string): boolean {
  return /^zh/i.test(locale)
}

/** Display name of one action id; an unknown id falls back to the id itself. */
export function actionName(id: string, locale: string): string {
  const zh = isChineseLocale(locale)
  const name = zh ? CATALOG.names[id] : CATALOG.namesEn[id]
  return name ?? CATALOG.names[id] ?? id
}

function groupName(group: ActionLabelGroup, locale: string): string {
  return isChineseLocale(locale) ? group.name : group.nameEn
}

export interface PetMenuOptions {
  translate: (key: string) => string
  locale: string
  sleeping: boolean
}

/**
 * Build the full tree. `translate` is passed in rather than imported so the module stays
 * a pure data transform and can be exercised without the i18n runtime.
 */
export function buildPetMenuTree(options: PetMenuOptions): PetMenuNode[] {
  const { translate, locale, sleeping } = options

  const actionGroups: PetMenuBranch[] = CATALOG.groups.map((group) => ({
    id: 'actions.' + group.id,
    label: groupName(group, locale),
    children: group.actions.map((id) => ({
      id: 'action.' + id,
      label: actionName(id, locale),
      action: 'action' as const,
      arg: id
    }))
  }))

  return [
    { id: 'open_main', label: translate('pet.menu.open_main'), action: 'open_main' },
    { id: 'wallet', label: translate('pet.menu.wallet'), action: 'wallet' },
    { id: 'weather', label: translate('pet.menu.weather'), action: 'weather' },
    { id: 'todo', label: translate('pet.menu.todo'), action: 'todo' },
    { id: 'whisper', label: translate('pet.menu.whisper'), action: 'whisper' },
    { id: 'chat', label: translate('pet.menu.chat'), action: 'chat' },
    { id: 'memes', label: translate('pet.menu.memes'), action: 'memes' },
    {
      id: 'sleep',
      label: sleeping ? translate('pet.menu.wake') : translate('pet.menu.sleep'),
      action: sleeping ? 'wake' : 'sleep'
    },
    { id: 'baifan', label: translate('pet.menu.baifan'), action: 'baifan' },
    { id: 'actions', label: translate('pet.menu.actions'), children: actionGroups },
    {
      id: 'display',
      label: translate('pet.menu.display'),
      children: PET_MENU_CORNERS.map((corner) => ({
        id: 'corner.' + corner,
        label: translate('settings.desktopPet.corner_' + corner),
        action: 'corner' as const,
        arg: corner
      }))
    },
    { id: 'home', label: translate('pet.menu.home'), action: 'home' },
    {
      id: 'more',
      label: translate('pet.menu.more'),
      children: [
        { id: 'walk', label: translate('pet.menu.walk'), action: 'walk' },
        { id: 'reload', label: translate('pet.menu.reload'), action: 'reload' },
        { id: 'hide', label: translate('pet.menu.hide'), action: 'hide' },
        { id: 'close', label: translate('pet.menu.close'), action: 'close' }
      ]
    }
  ]
}

/**
 * Walk the tree down a path of node ids. A stale path (a branch that no longer exists
 * after an artwork change) resolves to the deepest node that still exists.
 */
export function resolvePetMenuPath(tree: PetMenuNode[], path: string[]): PetMenuNode[] {
  let nodes = tree
  for (const id of path) {
    const next = nodes.find((node) => node.id === id)
    if (!next || !isPetMenuBranch(next)) return nodes
    nodes = next.children
  }
  return nodes
}
