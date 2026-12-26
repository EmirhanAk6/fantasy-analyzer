import type { Cat, Player } from '../api/types'
import { CAT_LABEL, CAT_TITLE, countsForTeam, fmtCat, MODE_SHORT, type StatMode } from '../lib/stats'
import { stripValue } from '../lib/strip'
import { fmtAvgDiff, tradeAverages, type AvgRow, type CatValues } from '../lib/tradeSuggest'
import { useAppState } from '../state'
import { HeatStrip } from './HeatStrip'

/** Görünümün maç sayısı: kalan sezonda oynaması beklenen, diğerlerinde oynadığı */
const games = (p: Player, mode: StatMode) => Math.round((mode === 'l15' ? p.GP_L15 : mode === 'ros' ? p.GP_ROS : p.GP) ?? 0)

/** Takas Analizi: takastaki her oyuncunun seçili görünümdeki değerleri, iki tarafın toplamı ve fark (aldıkların − verdiklerin).
 *  Masaüstünde tablo, telefonda oyuncu başına ısı şeridi. Oyuncuya tıklanınca maç geçmişi (oyuncu penceresi) açılır. */
export function TradePlayers({ got, gave }: { got: Player[]; gave: Player[] }) {
  const { statMode: mode, cats, inclusion, openPlayer } = useAppState()
  const counts = (p: Player) => countsForTeam(p, inclusion)
  const t = tradeAverages({ give: gave, get: got, myDrops: [], myAdds: [] }, cats, mode, counts)
  const nameButton = (p: Player) => (
    <button type="button" className="fp-tp-name" aria-label={`${p.PLAYER_NAME}, maç geçmişini aç`} title="Maç geçmişini aç"
      onClick={(e) => { e.stopPropagation(); openPlayer(p.PLAYER_ID) }}>{p.PLAYER_NAME}</button>
  )
  const labels = cats.map((c) => CAT_LABEL[c])
  const tone = (c: Cat) => (t.good[c] === true ? 'text-success' : t.good[c] === false ? 'text-danger' : 'text-secondary')
  const cols = <colgroup><col className="who" /><col className="gp" />{cats.map((c) => <col key={c} />)}</colgroup>
  const head = (
    <tr>
      <th scope="col">Oyuncu</th>
      <th scope="col" title={mode === 'ros' ? 'Kalan sezonda oynaması beklenen maç' : 'Oynadığı maç'}>Maç</th>
      {cats.map((c) => <th key={c} scope="col" title={CAT_TITLE[c]}>{CAT_LABEL[c]}</th>)}
    </tr>
  )

  const side = (title: string, cls: string, rows: AvgRow[], total: CatValues) => rows.length > 0 && (
    <section className="fp-card fp-tp" aria-label={title}>
      <h3 className={`fp-tp-title ${cls}`}>{title}</h3>
      <table className="table tabular d-none d-lg-table">
        {cols}
        <thead>{head}</thead>
        <tbody>
          {rows.map(({ player: p, values }) => (
            <tr key={p.PLAYER_ID} className={`fp-tp-player ${counts(p) ? '' : 'out'}`} onClick={() => openPlayer(p.PLAYER_ID)}>
              <th scope="row">{nameButton(p)}{!counts(p) && <small> (sayılmıyor)</small>}</th>
              <td>{games(p, mode)}</td>
              {cats.map((c) => <td key={c}>{fmtCat(values[c] ?? null, c, mode)}</td>)}
            </tr>
          ))}
        </tbody>
        {rows.length > 1 && (
          <tfoot><tr><th scope="row">Toplam</th><td />{cats.map((c) => <td key={c}>{fmtCat(total[c] ?? null, c, mode)}</td>)}</tr></tfoot>
        )}
      </table>
      <div className="d-lg-none px-3 pb-3 d-flex flex-column gap-3">
        {rows.map(({ player: p, values }) => (
          <div key={p.PLAYER_ID} className="fp-tp-player" onClick={() => openPlayer(p.PLAYER_ID)}>
            <div className="small mb-1">{nameButton(p)} <span className="text-secondary">{games(p, mode)} maç{!counts(p) && ', sayılmıyor'}</span></div>
            <HeatStrip labels={labels} cells={cats.map((c) => ({ key: c, value: stripValue(values[c] ?? null, c) }))} />
          </div>
        ))}
        {rows.length > 1 && (
          <div>
            <div className="small fw-bold mb-1">Toplam</div>
            <HeatStrip labels={labels} cells={cats.map((c) => ({ key: c, value: stripValue(total[c] ?? null, c) }))} />
          </div>
        )}
      </div>
    </section>
  )

  return (
    <div className="mt-4 d-flex flex-column gap-3">
      <h2 className="mb-0">Oyuncu bazında <small className="text-secondary fw-normal fs-6">({MODE_SHORT[mode]})</small></h2>
      {side('Aldıkların', 'text-success', t.in, t.inTotal)}
      {side('Verdiklerin', 'text-danger', t.out, t.outTotal)}
      {got.length > 0 && gave.length > 0 && (
        <section className="fp-card fp-tp fp-tp-diff" aria-label="Fark">
          <table className="table tabular d-none d-lg-table">
            {cols}
            <tbody><tr><th scope="row" colSpan={2}>Fark (aldın − verdin)</th>{cats.map((c) => <td key={c} className={tone(c)}>{fmtAvgDiff(t, c, mode)}</td>)}</tr></tbody>
          </table>
          <div className="d-lg-none p-3">
            <div className="small fw-bold mb-1">Fark (aldın − verdin)</div>
            <HeatStrip labels={labels} cells={cats.map((c) => ({
              key: c, value: fmtAvgDiff(t, c, mode), cls: t.good[c] === true ? 'fp-heat-p1' : t.good[c] === false ? 'fp-heat-n1' : '',
            }))} />
          </div>
        </section>
      )}
    </div>
  )
}
