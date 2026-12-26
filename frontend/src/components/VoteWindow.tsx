import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'

/** Oylama ekranının penceresi: ortada açılır; Esc, arka plan ve "Kapat" kapatır, odak pencerede kalır. */
export function VoteWindow({ title, head, onClose, children }: {
  title: string
  /** Başlık yerine geçen içerik (oyuncu penceresi); `title` ekran okuyucuya kalır */
  head?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    box.current?.focus()
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && close.current()
    document.addEventListener('keydown', onKey)
    document.body.classList.add('modal-open')
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('modal-open')
      document.body.style.overflow = ''
      before?.focus()
    }
  }, [])

  const trap = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !box.current) return
    const items = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, [tabindex="0"]')]
    const first = items[0], last = items[items.length - 1]
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last?.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
  }

  return (
    <div className="fp-vw-back" onClick={onClose}>
      <div className="fp-vw" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box} onKeyDown={trap} onClick={(e) => e.stopPropagation()}>
        <div className="fp-vw-head">
          {head ?? <h2>{title}</h2>}
          <button type="button" className="fp-vote-link" onClick={onClose}>Kapat</button>
        </div>
        {children}
      </div>
    </div>
  )
}
