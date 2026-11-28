import { useState } from 'react'

import type { Cat, GameLog } from '../api/types'
import { dnpRange, gameHeat, gameItems, gameLabel, gameValue } from '../lib/games'
import { CAT_LABEL, fmtCat, isPct, RATIO } from '../lib/stats'
import { stripValue } from '../lib/strip'
import { better, gamesAverage } from '../lib/vote'
import { HeatStrip } from './HeatStrip'

/** Maç hücresi: yüzdeler "43%" + altında isabet/deneme (9/21); sayaçlar sayı. */
function cell(g: GameLog, c: Cat) {
  const r = g as unknown as Record<string, number | null>
  const ratio = RATIO[c]
  const v = gameValue(g, c)
  if (ratio && isPct(c)) {
    return (
      <>
        {v === null ? '-' : `${Math.round(v * 100)}%`}
        <small className="d-block opacity-75" style={{ fontSize: '0.72em', lineHeight: 1.1 }}>{r[ratio[0]] ?? 0}/{r[ratio[1]] ?? 0}</small>
      </>
    )
  }
  return v === null ? '-' : ratio ? v.toFixed(2) : String(v)
}

/** Şerit hücresi: yüzdelerde yüzde + altında küçük isabet/deneme. */
function stripCell(g: GameLog, c: Cat) {
  const r = g as unknown as Record<string, number | null>
  const ratio = RATIO[c]
  if (ratio && isPct(c)) {
    return <>{stripValue(gameValue(g, c), c)}<span className="d-block opacity-75" style={{ fontSize: 9 }}>{r[ratio[0]] ?? 0}/{r[ratio[1]] ?? 0}</span></>
  }
  return stripValue(gameValue(g, c), c)
}

function WL({ wl }: { wl: GameLog['wl'] }) {
  if (!wl) return null
  return <span className={`badge rounded-pill ${wl === 'W' ? 'text-bg-success' : 'text-bg-danger'}`}>{wl === 'W' ? 'G' : 'M'}</span>
}

/** Son maçlar: her kategori hücresi oyuncunun maç başı ortalamasına göre renkli (teal üstünde, gül altında).
 *  Masaüstünde tablo, telefonda maç başına kart (kaydırmasız). Altta son 5 maç ve sezon ortalaması. */
export function GameLogTable({ games, cats, avg, loading, error, title = 'Son maçlar' }: {
  games: GameLog[] | undefined
  cats: Cat[]
  /** Maç başı (sezon) ortalaması: renk ve karşılaştırma için */
  avg: Partial<Record<Cat, number | null>>
  loading?: boolean
  error?: string | null
  title?: string
}) {
  const [all, setAll] = useState(false)
  const list = games ?? []
  const playedCount = list.filter((g) => !g.dnp).length
  const items = gameItems(list, all ? 10 : 5)
  const last5 = gamesAverage(list, cats, 5)
  const played5 = Math.min(5, list.filter((g) => !g.dnp).length)
  const dnpNote = list.some((g) => g.dnp) ? <span className="fw-normal text-secondary small"> (oynadığı)</span> : null
  const fmtAvg = (v: number | null | undefined, c: Cat) => fmtCat(v ?? null, c, 'avg')
  const trend = (c: Cat) => {
    const b = better(c, last5[c] ?? null, avg[c] ?? null)
    return b === null ? '' : b ? 'text-success' : 'text-danger'
  }

  return (
    <div className="fp-gamelog">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <h3 className="fs-5 mb-0">🏀 {title}</h3>
        <span className="small text-secondary d-flex align-items-center gap-1">
          Ortalamasına göre: <span className="fp-heat fp-heat-p2 small">üstünde</span><span className="fp-heat fp-heat-n2 small">altında</span>
        </span>
        {playedCount > 5 && (
          <button className="btn btn-sm btn-outline-secondary ms-auto" onClick={() => setAll(!all)}>
            {all ? 'Son 5 maç' : `Son ${Math.min(10, playedCount)} maç`}
          </button>
        )}
      </div>
      {loading && <div className="text-secondary small">Maçlar yükleniyor…</div>}
      {error && <div className="text-secondary small">{error}</div>}
      {!loading && !error && !list.length && <div className="text-secondary small">Bu sezon maç kaydı yok.</div>}

      {items.length > 0 && (
        <>
          {/* Masaüstü: tablo */}
          <div className="table-responsive d-none d-md-block">
            <table className="table table-sm align-middle text-center mb-0">
              <thead>
                <tr className="small text-secondary">
                  <th className="text-start">Maç</th><th>DK</th>
                  {cats.map((c) => <th key={c}>{CAT_LABEL[c]}</th>)}
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  if (it.kind === 'dnp') {
                    return (
                      <tr key={'dnp' + it.to} style={{ opacity: 0.55 }}>
                        <td className="text-start text-nowrap"><span className="tabular">{dnpRange(it.from, it.to)}</span> <span className="badge text-bg-secondary ms-1">{it.games.length} maç oynamadı</span></td>
                        <td className="text-secondary tabular">0</td>
                        {cats.map((c) => <td key={c} className="text-secondary">{RATIO[c] ? '-' : 0}</td>)}
                      </tr>
                    )
                  }
                  const g = it.game
                  const { day, opp } = gameLabel(g)
                  return (
                    <tr key={g.date + g.opp}>
                      <td className="text-start text-nowrap"><span className="tabular">{day}</span> <strong>{opp}</strong> <WL wl={g.wl} /></td>
                      <td className="text-secondary tabular">{g.MIN ?? 0}</td>
                      {cats.map((c) => <td key={c}><span className={gameHeat(c, g, avg[c])}>{cell(g, c)}</span></td>)}
                    </tr>
                  )
                })}
                <tr className="fw-semibold" style={{ borderTop: '2px solid var(--bs-border-color)' }}>
                  <td className="text-start">Son {played5} maç ort.{dnpNote}</td><td />
                  {cats.map((c) => <td key={c} className={trend(c)}>{fmtAvg(last5[c], c)}</td>)}
                </tr>
                <tr className="text-secondary">
                  <td className="text-start">Sezon ort.</td><td />
                  {cats.map((c) => <td key={c}>{fmtAvg(avg[c], c)}</td>)}
                </tr>
              </tbody>
            </table>
          </div>

          {/* Telefon: her maç tek satırlık ısı şeridi (yatay kaydırma yok) */}
          <div className="d-md-none">
            <div className="d-flex flex-column gap-2">
              {items.map((it) => {
                if (it.kind === 'dnp') {
                  return (
                    <div key={'dnp' + it.to} className="fp-strip-dnp">
                      <div className="d-flex align-items-center gap-2 small mb-1">
                        <span className="tabular">{dnpRange(it.from, it.to)}</span>
                        <span className="badge text-bg-secondary ms-auto">{it.games.length > 1 ? `${it.games.length} maç oynamadı` : 'Oynamadı'}</span>
                      </div>
                      <HeatStrip labels={cats.map((c) => CAT_LABEL[c])} cells={cats.map((c) => ({ key: c, value: RATIO[c] ? '-' : '0' }))} />
                    </div>
                  )
                }
                const g = it.game
                const { day, opp } = gameLabel(g)
                return (
                  <div key={g.date + g.opp}>
                    <div className="d-flex align-items-center gap-2 small mb-1">
                      <span className="tabular">{day}</span> <strong>{opp}</strong> <WL wl={g.wl} />
                      <span className="text-secondary ms-auto">{g.MIN ?? 0} dk</span>
                    </div>
                    <HeatStrip labels={cats.map((c) => CAT_LABEL[c])} cells={cats.map((c) => ({ key: c, value: stripCell(g, c), cls: gameHeat(c, g, avg[c]).replace('fp-heat', '').trim() }))} />
                  </div>
                )
              })}
              <div>
                <div className="small fw-semibold mb-1">Son {played5} maç ort.{dnpNote}</div>
                <HeatStrip labels={cats.map((c) => CAT_LABEL[c])} cells={cats.map((c) => {
                  const t = trend(c)
                  return { key: c, value: stripValue(last5[c], c), cls: t === 'text-success' ? 'fp-heat-p1' : t === 'text-danger' ? 'fp-heat-n1' : '' }
                })} />
                <div className="small text-secondary mt-2 mb-1">Sezon ort.</div>
                <HeatStrip labels={cats.map((c) => CAT_LABEL[c])} cells={cats.map((c) => ({ key: c, value: stripValue(avg[c], c) }))} />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
