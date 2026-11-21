import { useMemo } from 'react'

import type { MatchupList, MatchupTeam } from '../api/types'
import { categoryRank, flip, headToHead, powerRanking, weekData, type HeadToHead, type Result } from '../lib/matchups'
import { useStoredState } from '../lib/storage'

const resultCls = (r: Result) =>
  r === 'W' ? 'text-success fw-bold' : r === 'L' ? 'text-danger' : r === 'T' ? 'text-warning' : 'text-secondary'

function ScoreBadge({ h }: { h: Pick<HeadToHead, 'w' | 'l' | 't'> }) {
  const cls = h.w > h.l ? 'bg-success' : h.w < h.l ? 'bg-danger' : 'bg-secondary'
  return <span className={`badge ${cls}`}>{h.w}-{h.l}-{h.t}</span>
}

export function CompareView({ data, leagueId, myTeamId }: { data?: MatchupList; leagueId: string; myTeamId: string | null }) {
  const { cats, teams } = useMemo(() => weekData(data?.items ?? []), [data])
  const [savedName, setSavedName] = useStoredState<Record<string, string>>('fp.compareTeam', {})
  const [oppKeys, setOppKeys] = useStoredState<Record<string, string>>('fp.compareOpp', {})
  const oppKey = oppKeys[leagueId] ?? '__ALL__'
  const setOppKey = (k: string) => setOppKeys((o) => ({ ...o, [leagueId]: k }))

  // Seçili takım: kaydedilen isim → Yahoo'daki kendi takımın → ilk takım
  const me: MatchupTeam | undefined =
    teams.find((t) => t.name === savedName[leagueId]) ?? teams.find((t) => t.team_key === myTeamId) ?? teams[0]
  const others = teams.filter((t) => t.team_key !== me?.team_key)
  const opp = others.find((t) => t.team_key === oppKey)
  const ranking = useMemo(() => powerRanking(teams, cats), [teams, cats])

  if (!me || teams.length < 2 || !cats.length) {
    return (
      <div className="card bg-secondary bg-opacity-25 border-secondary text-white mb-4">
        <div className="card-body text-secondary">Bu hafta için karşılaştırılacak eşleşme verisi yok. Üstteki çubuktan haftayı değiştirebilirsin.</div>
      </div>
    )
  }
  const meTeam = teams.find((t) => t.team_key === me.team_key)!

  let result: React.ReactNode
  if (opp) {
    const h = headToHead(me, opp, cats)
    result = (
      <div className="border border-secondary rounded p-3">
        <div className="d-flex justify-content-between align-items-center mb-2">
          <strong>{me.name}</strong><span className="fs-5"><ScoreBadge h={h} /></span><strong className="text-end">{opp.name}</strong>
        </div>
        <div className="text-center small text-secondary mb-2">
          {h.w > h.l ? <><strong>{me.name}</strong> kazanırdı</> : h.w < h.l ? <><strong>{opp.name}</strong> kazanırdı</> : 'Berabere biterdi'}
          {meTeam.opp === opp.team_key && <span className="badge bg-info text-dark ms-2">Gerçek rakip</span>}
        </div>
        <table className="table table-dark table-sm text-center mb-0">
          <tbody>
            {cats.map((cat) => (
              <tr key={cat}>
                <td className={resultCls(h.res[cat])}>{me.stats[cat] ?? '-'}</td>
                <td className="text-secondary">{cat}</td>
                <td className={resultCls(flip(h.res[cat]))}>{opp.stats[cat] ?? '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  } else {
    let W = 0, L = 0, T = 0, mw = 0, ml = 0, mt = 0
    const rows = others.map((o) => {
      const h = headToHead(me, o, cats)
      W += h.w; L += h.l; T += h.t
      if (h.w > h.l) mw++
      else if (h.w < h.l) ml++
      else mt++
      return { o, h }
    })
    result = (
      <>
        <div className="mb-2">
          Herkese karşı: <span className="fs-6"><ScoreBadge h={{ w: mw, l: ml, t: mt }} /></span>
          <small className="text-secondary ms-2">(kategori bazında {W}-{L}-{T})</small>
        </div>
        <div className="table-responsive">
          <table className="table table-dark table-sm table-hover text-center align-middle mb-0 small">
            <thead>
              <tr><th className="text-start">Rakip</th><th>Skor</th>{cats.map((c) => <th key={c}>{c}</th>)}</tr>
              <tr className="table-active">
                <td className="text-start fw-bold">{me.name}</td><td />
                {cats.map((c) => <td key={c} className="fw-bold">{me.stats[c] ?? '-'}</td>)}
              </tr>
              <tr>
                <td className="text-start text-secondary">Ligdeki sıra</td><td />
                {cats.map((c) => <td key={c} className="text-secondary">{categoryRank(me, teams, c)}</td>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ o, h }) => (
                <tr key={o.team_key}>
                  <td className="text-start text-nowrap">
                    {o.name}{meTeam.opp === o.team_key && <span className="badge bg-info text-dark ms-1">gerçek</span>}
                  </td>
                  <td><ScoreBadge h={h} /></td>
                  {cats.map((c) => (
                    <td key={c} className={resultCls(h.res[c])} title={`${me.name}: ${me.stats[c] ?? '-'} / ${o.name}: ${o.stats[c] ?? '-'}`}>
                      {o.stats[c] ?? '-'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small className="text-secondary">
          Renk {me.name} açısından: yeşil = kazanır, kırmızı = kaybeder, sarı = berabere. Hücrenin üzerine gelince iki değer görünür.
        </small>
      </>
    )
  }

  return (
    <div className="card bg-secondary bg-opacity-25 border-secondary text-white mb-4">
      <div className="card-body">
        <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
          <h4 className="mb-0 me-2">🔍 Bu Haftanın Sonuçlarıyla Karşılaştır</h4>
          <select className="form-select form-select-sm bg-dark text-white w-auto" value={me.team_key} aria-label="Takımın"
            onChange={(e) => {
              const t = teams.find((x) => x.team_key === e.target.value)
              if (t) setSavedName((s) => ({ ...s, [leagueId]: t.name }))
              if (e.target.value === oppKey) setOppKey('__ALL__')
            }}>
            {teams.map((t) => <option key={t.team_key} value={t.team_key}>{t.name}</option>)}
          </select>
          <span className="text-secondary">vs</span>
          <select className="form-select form-select-sm bg-dark text-white w-auto" value={opp ? opp.team_key : '__ALL__'}
            onChange={(e) => setOppKey(e.target.value)} aria-label="Rakip">
            <option value="__ALL__">Tüm lig</option>
            {others.map((t) => <option key={t.team_key} value={t.team_key}>{t.name}</option>)}
          </select>
        </div>
        <div className="row g-3">
          <div className="col-lg-8">{result}</div>
          <div className="col-lg-4">
            <div className="border border-secondary rounded p-2">
              <div className="fw-bold mb-1">📊 Haftanın güç sıralaması</div>
              <small className="text-secondary d-block mb-2">Herkes herkesle oynasaydı (maç W-L-T, kategori kazanma %)</small>
              <table className="table table-dark table-sm mb-0 small align-middle">
                <tbody>
                  {ranking.map((r, i) => (
                    <tr key={r.team.team_key} className={r.team.team_key === me.team_key ? 'table-active fw-bold' : ''}>
                      <td>{i + 1}</td>
                      <td className="text-truncate" style={{ maxWidth: 150 }}>{r.team.name}</td>
                      <td className="text-nowrap">{r.mw}-{r.ml}-{r.mt}</td>
                      <td className="text-secondary">{(r.pct * 100).toFixed(0)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
