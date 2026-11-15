import { useEffect, type ReactNode } from 'react'

/** Bootstrap görünümlü modal (Bootstrap JS olmadan). Esc ve arka plana tıklama kapatır. */
export function Modal({ title, onClose, children, size = 'lg' }: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  size?: 'lg' | 'xl'
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.classList.add('modal-open')
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('modal-open')
    }
  }, [onClose])

  return (
    <>
      <div className="modal-backdrop fade show" />
      <div className="modal fade show d-block" tabIndex={-1} role="dialog" aria-modal="true" onClick={onClose}>
        <div className={`modal-dialog modal-${size} modal-dialog-scrollable`} onClick={(e) => e.stopPropagation()}>
          <div className="modal-content">
            <div className="modal-header">
              <h5 className="modal-title">{title}</h5>
              <button type="button" className="btn-close" aria-label="Kapat" onClick={onClose} />
            </div>
            <div className="modal-body">{children}</div>
          </div>
        </div>
      </div>
    </>
  )
}
