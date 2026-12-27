import type { Cat, GameLog, Player } from '../api/types'
import { matchText } from '../lib/boxDays'
import { gameHeat, seasonAverages } from '../lib/games'
import { dayDate } from '../lib/schedule'
import { CAT_LABEL, fmtCat } from '../lib/stats'
import { stripValue } from '../lib/strip'
import { cell, stripCell, WL } from './GameLog'
import { HeatStrip } from './HeatStrip'

/** Maçın ısı şeridi (telefon): kategori başına kutucuk, oyuncunun kendi ortalamasına göre renkli. */
export function GameStrip({ log, cats, avg }: { log: GameLog; cats: Cat[]; avg: Partial<Record<Cat, number | null>> }) {
  return (
    <HeatStrip labels={cats.map((c) => CAT_LABEL[c])}
      cells={cats.map((c) => ({ key: c, value: stripCell(log, c), cls: gameHeat(c, log, avg[c]).replace('fp-heat', '').trim() }))} />
  )
}

/** Tek oyuncunun tek maçı, altında sezon ortalaması (takvimde maça basınca açılır). */
export function GameLine({ player, log, cats, onClose }: { player: Player; log: GameLog; cats: Cat[]; onClose: () => void }) {
  const avg = seasonAverages(player, cats)
  return (
    <div className="fp-games-inner text-start p-2">
      <div className="d-flex align-items-center flex-wrap gap-2 mb-2">
        <strong>{player.PLAYER_NAME}</strong>
        <span className="small text-secondary">{dayDate(log.date)} · {matchText(String(player.TEAM_ABBREVIATION || ''), log)} · {Math.round(log.MIN ?? 0)} dk</span>
        <WL wl={log.wl} />
        <button type="button" className="btn-close btn-sm ms-auto" aria-label="Maçı kapat" onClick={onClose} />
      </div>
      <table className="table table-sm align-middle text-center mb-0 d-none d-md-table">
        <thead><tr className="small text-secondary"><th />{cats.map((c) => <th key={c} scope="col">{CAT_LABEL[c]}</th>)}</tr></thead>
        <tbody>
          <tr><th scope="row" className="text-start text-nowrap">Bu maç</th>{cats.map((c) => <td key={c}><span className={gameHeat(c, log, avg[c])}>{cell(log, c)}</span></td>)}</tr>
          <tr className="text-secondary"><th scope="row" className="text-start text-nowrap fw-normal">Sezon ort.</th>{cats.map((c) => <td key={c}>{fmtCat(avg[c] ?? null, c, 'avg')}</td>)}</tr>
        </tbody>
      </table>
      <div className="d-md-none">
        <GameStrip log={log} cats={cats} avg={avg} />
        <div className="small text-secondary mt-2 mb-1">Sezon ort.</div>
        <HeatStrip cells={cats.map((c) => ({ key: c, value: stripValue(avg[c], c) }))} />
      </div>
    </div>
  )
}
