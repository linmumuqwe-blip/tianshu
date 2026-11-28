/**
 * Standalone to-do list shown from the pet's context menu.
 *
 * Kept in the pet window's own storage rather than the app database: it is a sticky
 * note beside the pet, not a task system, and it must survive a pet reload (the window
 * is rebuilt by the "reload" menu item) without dragging the data layer into it.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

const STORAGE_KEY = 'desktop-pet.todos.v1'
/** A note longer than this stops being readable in a 560px window. */
const MAX_TEXT = 120
const MAX_ITEMS = 50

export interface PetTodoItem {
  id: string
  text: string
  done: boolean
}

function readStored(): PetTodoItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return []
      const item = entry as Record<string, unknown>
      if (typeof item.id !== 'string' || typeof item.text !== 'string') return []
      return [{ id: item.id, text: item.text, done: item.done === true }]
    })
  } catch {
    return []
  }
}

function writeStored(items: PetTodoItem[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
  } catch {
    // A full or disabled storage must not break the panel; the list stays in memory.
  }
}

const PetTodoPanel: React.FC = () => {
  const { t } = useTranslation()
  const [items, setItems] = useState<PetTodoItem[]>(readStored)
  const [draft, setDraft] = useState('')

  useEffect(() => {
    writeStored(items)
  }, [items])

  const add = useCallback(() => {
    const text = draft.trim().slice(0, MAX_TEXT)
    if (!text) return
    setItems((current) => {
      if (current.length >= MAX_ITEMS) return current
      return [{ id: `${Date.now().toString(36)}-${current.length.toString(36)}`, text, done: false }, ...current]
    })
    setDraft('')
  }, [draft])

  const pending = useMemo(() => items.filter((item) => !item.done).length, [items])

  return (
    <div className="pet-todo" onPointerDown={(event) => event.stopPropagation()}>
      <div className="pet-todo-input">
        <input
          value={draft}
          maxLength={MAX_TEXT}
          placeholder={t('pet.todo.placeholder')}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              add()
            }
          }}
        />
        <button type="button" disabled={!draft.trim()} onClick={add}>
          {t('pet.todo.add')}
        </button>
      </div>
      <div className="pet-todo-count">{t('pet.todo.pending', { count: pending })}</div>
      {items.length === 0 ? (
        <div className="pet-todo-empty">{t('pet.todo.empty')}</div>
      ) : (
        items.map((item) => (
          <div key={item.id} className={item.done ? 'pet-todo-row is-done' : 'pet-todo-row'}>
            <button
              type="button"
              className="pet-todo-toggle"
              aria-label={item.done ? t('pet.todo.reopen') : t('pet.todo.finish')}
              onClick={() =>
                setItems((current) => current.map((one) => (one.id === item.id ? { ...one, done: !one.done } : one)))
              }>
              {item.done ? '✓' : '○'}
            </button>
            <span className="pet-todo-text" title={item.text}>
              {item.text}
            </span>
            <button
              type="button"
              className="pet-todo-remove"
              aria-label={t('pet.todo.remove')}
              onClick={() => setItems((current) => current.filter((one) => one.id !== item.id))}>
              ×
            </button>
          </div>
        ))
      )}
    </div>
  )
}

export default PetTodoPanel
