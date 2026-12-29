import { useMemo, type ReactNode } from 'react'

import type { MatchupList, MatchupTeam, Player } from '../api/types'
import { HeatStrip } from '../components/HeatStrip'
import { WinBar } from '../components/WinBar'
import { categoryRank, headToHead, LOWER_BETTER, numVal, powerRanking, weekData, type Result } from '../lib/matchups'
import { catOf, isTossUp, pctText, projectedStats, type DuelProjection, gamesText } from '../lib/projection'
import { useStoredState } from '../lib/storage'
import { stripValue } from '../lib/strip'
import { useWeekProjection } from '../lib/useWeekProjection'
import { ForecastNote, ForecastToggle } from './MatchupsView'

const heat = (r: Result) => (r === 'W' ? 'fp-heat-p1' : r === 'L' ? 'fp-heat-n1' : '')
const scoreText = (h: { w: number; l: number; t: number }) => `${h.w}-${h.l}${h.t ? `-${h.t}` : ''}`

/** Kategori çubuğu: 0.5 eşit, 1 tamamen benden yana. Yüzdelerde fark küçük olduğu için 12 puanlık fark çubuğu doldurur. */
export function share(cat: string, a: number | null, b: number | null): number {
  if (a === null || b === null) return 0.5
  const span = cat.includes('%') ? 0.12 : Math.max(Math.abs(a), Math.abs(b)) * 0.8
  if (!span) return 0.5
  const d = ((a - b) / span) * (LOWER_BETTER.has(cat) ? -1 : 1)
  return 0.5 + Math.max(-0.5, Math.min(0.5, d / 2))
}

function DuelRow({ cat, me, opp, res, odds }: {
  cat: string; me: MatchupTeam; opp: MatchupTeam; res: Result; odds?: NonNullable<DuelProjection['cats'][keyof DuelProjection['cats']]>
}) {
  const s = share(cat, numVal(me.stats[cat]), numVal(opp.stats[cat]))
  const open = isTossUp(odds)
  return (
    <div className={`fp-duel-row ${res ?? ''}`} role="row">
      <span className="v a" role="cell">{me.stats[cat] ?? '-'}</span>
      <div className="fp-duel-mid">
        <span className="n" role="rowheader">{cat}{odds && <small className={open ? 'open' : ''}>{pctText(odds.win)}</small>}</span>
        <div className="fp-duel-bar" aria-hidden="true">
          {s >= 0.5 ? <i className="a" style={{ right: '50%', width: `${(s - 0.5) * 100}%` }} /> : <i className="b" style={{ left: '50%', width: `${(0.5 - s) * 100}%` }} />}
        </div>
      </div>
      <span className="v b" role="cell">{opp.stats[cat] ?? '-'}</span>
    </div>
  )
}

const GAMES_TITLE = 'Bugünden pazara kadar, her gün maçı olanlar (yedekler dahil) dizilirse oynanacak maç. IL yerindekiler hiç sayılmaz. Out olup aktif kadroda duranlar ayrı yazılır; tahmini sonuç, dönmesi beklenenleri de sayar.'

/** Takım karşılaştırması: üstte iki takımın düellosu, altta tüm ligle karşılaştırma (satıra dokununca rakip değişir). */
export function CompareView({ data, leagueId, myTeamId, players, isCurrent, showBack }: {
  /** Eşleşmeler'deki "Ayrıntılı karşılaştır"dan gelindi */
  showBack: boolean
  data?: MatchupList; leagueId: string; myTeamId: string | null; players: Player[]; isCurrent: boolean
}) {
  const { cats, teams: rawTeams } = useMemo(() => weekData(data?.items ?? []), [data])
  const [savedName, setSavedName] = useStoredState<Record<string, string>>('fp.compareTeam', {})
  const [oppKeys, setOppKeys] = useStoredState<Record<string, string>>('fp.compareOpp', {})
  const [forecastOn, setForecast] = useStoredState('fp.forecast', false)
  const proj = useWeekProjection(data, players, isCurrent)
  const forecast = forecastOn && !!proj
  const teams = useMemo(
    () => (forecast ? rawTeams.map((t) => {
      const p = proj!.teams.get(t.team_key)
      return p ? { ...t, ...projectedStats(t, p, cats) } : t
    }) : rawTeams),
    [forecast, rawTeams, proj, cats],
  )
  const ranking = useMemo(() => powerRanking(teams, cats), [teams, cats])

  // Seçili takım: kaydedilen isim → Yahoo'daki kendi takımın → ilk takım. Rakip: seçilen → haftanın gerçek rakibi → ilk takım
  const me = teams.find((t) => t.name === savedName[leagueId]) ?? teams.find((t) => t.team_key === myTeamId) ?? teams[0]
  if (!me || teams.length < 2 || !cats.length) {
    return (
      <div className="card fp-card mb-4">
        <div className="card-body text-secondary">Bu hafta için karşılaştırılacak eşleşme verisi yok. Üstteki çubuktan haftayı değiştirebilirsin.</div>
      </div>
    )
  }
  const others = teams.filter((t) => t.team_key !== me.team_key)
  const opp = others.find((t) => t.team_key === oppKeys[leagueId]) ?? others.find((t) => t.team_key === me.opp) ?? others[0]
  const setOpp = (k: string) => setOppKeys((o) => ({ ...o, [leagueId]: k }))
  const setMe = (k: string) => {
    const t = teams.find((x) => x.team_key === k)
    if (!t) return
    setSavedName((s) => ({ ...s, [leagueId]: t.name }))
    // Yeni takım kendi haftalık rakibiyle açılır
    setOppKeys((o) => { const next = { ...o }; delete next[leagueId]; return next })
  }

  const h = headToHead(me, opp, cats)
  const d = proj?.duel(me.team_key, opp.team_key) ?? null
  const oddsOf = (cat: string) => { const c = catOf(cat); return c ? d?.cats[c] : undefined }
  const open = cats.filter((c) => isTossUp(oddsOf(c)))
  const real = me.opp === opp.team_key
  const left = (k: string) => { const g = proj?.teams.get(k)?.gamesLeft, h = proj?.healthy.get(k); return g === undefined || h === undefined ? null : gamesText(h, g) }
  const picker = (value: string, onChange: (k: string) => void, list: MatchupTeam[], label: string): ReactNode => (
    <select className="fp-duel-pick" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {list.map((t) => <option key={t.team_key} value={t.team_key}>{t.name}</option>)}
    </select>
  )
  const rows = ranking.map((r, i) => ({ ...r, rank: i + 1, h: r.team.team_key === me.team_key ? null : headToHead(me, r.team, cats) }))
  const tag = (k: string) => (k === me.opp ? <span className="fp-win small ms-2">bu hafta</span> : null)

  return (
    <>
      {showBack && <a className="btn btn-outline-secondary d-table mb-3" href="#eslesmeler">← Eşleşmelere dön</a>}
      {proj && <ForecastToggle on={forecastOn} set={setForecast} />}
      <section className="card fp-card fp-duel mb-4" aria-label="İki takımın karşılaştırması">
        <div className="fp-board fp-duel-head">
          <div>{picker(me.team_key, setMe, teams, 'Takımın')}<small title={GAMES_TITLE}>{left(me.team_key)}</small></div>
          <div className="fp-duel-score">
            <span className="fp-display" aria-label={`Skor ${h.w} ${h.l}`}>{h.w}<i>–</i>{h.l}</span>
            <small>{h.t > 0 && `${h.t} berabere · `}{forecast ? 'tahmini sonuç' : real ? 'şu anki skor' : 'bu hafta oynasalardı'}</small>
          </div>
          <div className="end">{picker(opp.team_key, setOpp, others, 'Rakip')}<small title={GAMES_TITLE}>{left(opp.team_key)}</small></div>
        </div>
        <div className="p-3">
          {d && (
            <>
              <WinBar odds={d.match} left={me.name} right={opp.name} />
              <p className="text-center small text-secondary mb-3">
                Haftayı kazanma ihtimali{open.length > 0 ? <> · Ortadaki kategoriler: <strong className="text-body">{open.join(', ')}</strong></> : ''}
              </p>
            </>
          )}
          <div className="fp-duel-rows" role="table" aria-label="Kategoriler">
            {cats.map((c) => <DuelRow key={c} cat={c} me={me} opp={opp} res={h.res[c]} odds={oddsOf(c)} />)}
          </div>
        </div>
      </section>

      <h2 className="fs-4 mb-1">Tüm lige karşı</h2>
      <p className="small text-secondary">
        Yeşil kategorilerde {me.name} önde. Bir takıma dokununca yukarıda karşılaştırılır. Sıra, herkes herkesle oynasaydı oluşacak galibiyete göre.
      </p>
      <div className="card fp-card d-none d-lg-block mb-3">
        <table className="table fp-league text-center align-middle mb-0">
          <thead><tr><th>#</th><th className="text-start">Takım</th><th title="Herkes herkesle oynasaydı">Lige karşı</th><th>Sen</th>{cats.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => {
              const mine = !r.h
              const k = r.team.team_key
              return (
                <tr key={k} className={mine ? 'mine' : k === opp.team_key ? 'sel' : ''} onClick={mine ? undefined : () => { setOpp(k); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
                  <td className="text-secondary">{r.rank}</td>
                  <td className="text-start">
                    {mine ? <strong>{r.team.name}</strong> : <button type="button" aria-pressed={k === opp.team_key}>{r.team.name}</button>}{tag(k)}
                  </td>
                  <td>{scoreText({ w: r.mw, l: r.ml, t: r.mt })} <small className="text-secondary">%{Math.round(r.pct * 100)}</small></td>
                  <td className={`fw-bold ${r.h ? (r.h.w > r.h.l ? 'text-success' : r.h.w < r.h.l ? 'text-danger' : '') : ''}`}>{r.h ? scoreText(r.h) : ''}</td>
                  {cats.map((c) => (
                    <td key={c}>
                      <span className={`fp-heat ${r.h ? heat(r.h.res[c]) : ''}`}>{r.team.stats[c] ?? '-'}</span>
                      {mine && <small className="d-block text-secondary">{categoryRank(me, teams, c)}</small>}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="d-lg-none d-flex flex-column gap-2 mb-3">
        {rows.map((r) => {
          const k = r.team.team_key
          return (
            <button key={k} type="button" className={`fp-strip-card ${!r.h || k === opp.team_key ? 'open' : ''}`} disabled={!r.h}
              onClick={() => { setOpp(k); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
              <div className="d-flex align-items-center gap-2 mb-2 small">
                <span className="text-secondary">{r.rank}</span><strong className="text-truncate">{r.team.name}</strong>{tag(k)}
                <span className="ms-auto text-nowrap">{r.h ? <>Sen <b>{scoreText(r.h)}</b></> : <span className="text-secondary">lige karşı {scoreText({ w: r.mw, l: r.ml, t: r.mt })}</span>}</span>
              </div>
              <HeatStrip labels={cats} cells={cats.map((c) => ({
                key: c, cls: r.h ? heat(r.h.res[c]) : '',
                value: <>{c.includes('%') ? r.team.stats[c] ?? '-' : stripValue(r.team.stats[c] ?? null)}{!r.h && <span className="d-block opacity-75" style={{ fontSize: 9 }}>{categoryRank(me, teams, c)}</span>}</>,
              }))} />
            </button>
          )
        })}
      </div>
      {proj && <ForecastNote />}
    </>
  )
}

