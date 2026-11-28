import type { ReactNode } from 'react'

export interface StripCell {
  key: string
  value: ReactNode
  /** Isı tonu sınıfı (fp-heat-p2 ... fp-heat-n2) ya da boş */
  cls?: string
  title?: string
  dim?: boolean
}

/** Isı şeridi: kategoriler tek sırada küçük renkli kutucuklarda (telefonda yatay kaydırma yerine).
 *  Kategori adı her kutucuğun içinde yazar; kaydırınca hangi sayının hangi istatistik olduğu kaybolmaz. */
export function HeatStrip({ cells, labels }: { cells: StripCell[]; labels?: string[] }) {
  return (
    <div className="fp-strip" style={{ '--n': cells.length } as React.CSSProperties}>
      {cells.map((c, i) => (
        <div key={c.key} className={`fp-strip-cell ${c.cls ?? ''}`} title={c.title} style={c.dim ? { opacity: 0.35 } : undefined}>
          {labels?.[i] && <span className="fp-strip-lbl">{labels[i]}</span>}
          {c.value}
        </div>
      ))}
    </div>
  )
}
