import type { ReactNode } from 'react'

export interface StripCell {
  key: string
  value: ReactNode
  /** Isı tonu sınıfı (fp-heat-p2 ... fp-heat-n2) ya da boş */
  cls?: string
  title?: string
  dim?: boolean
}

/** Kategori adları (şeridin üstünde bir kez). */
export function StripHeader({ labels, className = '' }: { labels: string[]; className?: string }) {
  return (
    <div className={`fp-strip fp-strip-head ${className}`} style={{ '--n': labels.length } as React.CSSProperties} aria-hidden="true">
      {labels.map((l) => <div key={l}>{l}</div>)}
    </div>
  )
}

/** Isı şeridi: kategoriler tek sırada küçük renkli kutucuklarda (telefonda yatay kaydırma yerine). */
export function HeatStrip({ cells, labels }: { cells: StripCell[]; labels?: string[] }) {
  return (
    <div>
      {labels && <StripHeader labels={labels} />}
      <div className="fp-strip" style={{ '--n': cells.length } as React.CSSProperties}>
        {cells.map((c) => (
          <div key={c.key} className={`fp-strip-cell ${c.cls ?? ''}`} title={c.title} style={c.dim ? { opacity: 0.35 } : undefined}>{c.value}</div>
        ))}
      </div>
    </div>
  )
}
