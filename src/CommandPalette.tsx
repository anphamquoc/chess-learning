import { useEffect, useMemo, useRef, useState } from 'react'
import { t } from './i18n'
import { IconSearch } from './Icons'
import type { Language } from './settings'

export interface CommandItem {
  id: string
  group: 'pages' | 'actions'
  label: string
  shortcut?: string
  run: () => void
}

export function CommandPalette({
  open,
  language,
  items,
  onClose,
}: {
  open: boolean
  language: Language
  items: CommandItem[]
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setQuery('')
      dialog.showModal()
      window.setTimeout(() => inputRef.current?.focus(), 0)
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter((item) => item.label.toLowerCase().includes(q))
  }, [items, query])

  const pages = filtered.filter((i) => i.group === 'pages')
  const actions = filtered.filter((i) => i.group === 'actions')

  return (
    <dialog ref={dialogRef} className="cmd-dialog" onCancel={onClose} onClick={(e) => {
      if (e.target === dialogRef.current) onClose()
    }}>
      <div className="cmd-input-row">
        <IconSearch size={16} />
        <input
          ref={inputRef}
          className="cmd-input"
          placeholder={t(language, 'cmdPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="cmd-list">
        {filtered.length === 0 && (
          <p className="muted-text" style={{ padding: '0.75rem' }}>
            {t(language, 'cmdEmpty')}
          </p>
        )}
        {pages.length > 0 && (
          <>
            <span className="cmd-group">{t(language, 'cmdPages')}</span>
            {pages.map((item) => (
              <button
                key={item.id}
                type="button"
                className="cmd-item"
                onClick={() => {
                  item.run()
                  onClose()
                }}
              >
                <span>{item.label}</span>
                {item.shortcut && <span className="subtle-text mono">{item.shortcut}</span>}
              </button>
            ))}
          </>
        )}
        {actions.length > 0 && (
          <>
            <span className="cmd-group">{t(language, 'cmdActions')}</span>
            {actions.map((item) => (
              <button
                key={item.id}
                type="button"
                className="cmd-item"
                onClick={() => {
                  item.run()
                  onClose()
                }}
              >
                <span>{item.label}</span>
                {item.shortcut && <span className="subtle-text mono">{item.shortcut}</span>}
              </button>
            ))}
          </>
        )}
      </div>
    </dialog>
  )
}
