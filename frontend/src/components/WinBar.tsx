import { pctText, type Odds } from '../lib/projection'

/** Haftayı kazanma ihtimali: sol takım | berabere | sağ takım */
export function WinBar({ odds, left, right }: { odds: Odds; left: string; right: string }) {
  return (
    <div className="fp-winbar" role="img"
      aria-label={`Haftayı kazanma ihtimali: ${left} ${pctText(odds.win)}, ${right} ${pctText(odds.lose)}, berabere ${pctText(odds.tie)}`}>
      <b className={odds.win >= odds.lose ? 'lead' : ''}>{pctText(odds.win)}</b>
      <div><i className="a" style={{ width: `${odds.win * 100}%` }} /><i className="t" style={{ width: `${odds.tie * 100}%` }} /><i className="b" style={{ width: `${odds.lose * 100}%` }} /></div>
      <b className={odds.lose > odds.win ? 'lead' : ''}>{pctText(odds.lose)}</b>
    </div>
  )
}
