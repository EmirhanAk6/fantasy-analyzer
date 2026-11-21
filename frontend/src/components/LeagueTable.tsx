import { useMemo } from 'react'

import { useTeams } from '../api/hooks'
import type { Cat, TeamSummary } from '../api/types'
import { CAT_LABEL, CAT_TITLE, fmtCat, rankColor } from '../lib/stats'
import { useStoredState } from '../lib/storage'
import { useAppState } from '../state'
import { Alert, TeamInjuryBadge } from './Badges'

const num = (v: unknown) => (typeof v === 'number' ? v : 0)

type TableMode = 'avg' | 'ros'

/** mode='ros' -> kalan sezon tahmini sütunları (PTS_ROS, PTS_ROS_RANK ...) */
const key = (cat: Cat, mode: TableMode) => (mode === 'ros' ? `${cat}_ROS` : cat)

function cellValue(t: TeamSummary, cat: Cat, mode: TableMode) {
  const v = num(t[key(cat, mode)])
  if (cat.endsWith('PCT') || cat === 'ATO') return fmtCat(v, cat, 'avg')
  return mode === 'ros' ? Math.round(v).toLocaleString('tr-TR') : v
}

export function LeagueTable() {
  const { leagueId, punts, cats } = useAppState()
  const [collapsed, setCollapsed] = useStoredState('fp.leagueCollapsed', false)
  const [excludeInjured, setExcludeInjured] = useStoredState('fp.excludeInjured', false)
  const [mode, setMode] = useStoredState<TableMode>('fp.leagueMode', 'avg')
  const teams = useTeams(leagueId, excludeInjured)

  const rows = useMemo((): (TeamSummary & { CUR: number })[] => {
    const active = cats.filter((c) => !punts.includes(c))
    return (teams.data?.items ?? [])
      .map((t) => ({ ...t, CUR: active.reduce((s, c) => s + num(t[`${c}_Z`]), 0) }))
      .sort((a, b) => b.CUR - a.CUR)
  }, [teams.data, punts, cats])
  const n = rows.length

  return (
    <div className="card bg-secondary bg-opacity-25 border-secondary text-white mb-4">
      <button className="btn btn-link text-white text-decoration-none w-100 d-flex justify-content-between align-items-center px-3 py-3"
        aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
        <h4 className="mb-0">
          🏆 Lig Karşılaştırması{' '}
          {n > 0 && <small className="text-secondary fs-6">· {n} takım · Z lideri: {rows[0].TEAM}</small>}
        </h4>
        <span className="fs-5" style={{ transform: collapsed ? 'rotate(-90deg)' : 'none', transition: 'transform .2s' }}>▾</span>
      </button>
      {!collapsed && (
        <div className="card-body pt-0">
          <p className="text-secondary small mb-3">
            {mode === 'avg'
              ? <>Kadrolardaki oyuncuların maç başı ortalamalarının toplamı. 3 maçtan fazla kaçırması beklenen sakat oyuncular ortalamaya ve Z'ye katılmaz.</>
              : <>Kalan sezon tahmini toplamları: kalan maç × oynama oranı, sakatlıkla kaçacak maçlar düşülmüş; sezon ortalaması son 15 gün formuyla harmanlanır.</>}
            {' '}Renk: ligdeki kategori sırası (yeşil = ilk üçte bir, kırmızı = son üçte bir). Punt seçimleri burada da uygulanır.
          </p>
          <div className="btn-group btn-group-sm mb-3" role="group" aria-label="Tablo görünümü">
            {([['avg', 'Maç Başı'], ['ros', 'Kalan Sezon (ROS)']] as const).map(([id, label]) => (
              <button key={id} type="button" className={`btn ${mode === id ? 'btn-primary' : 'btn-outline-secondary'}`}
                aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>
            ))}
          </div>
          <div className="form-check form-switch mb-3">
            <input className="form-check-input" type="checkbox" id="excludeInjured" checked={excludeInjured}
              onChange={(e) => setExcludeInjured(e.target.checked)} />
            <label className="form-check-label small" htmlFor="excludeInjured">
              Şu an <strong>Out</strong> olan sakat oyuncuları takım toplamına katma
            </label>
          </div>
          {!leagueId && <div className="text-secondary">Önce menüden bir lig seç.</div>}
          {teams.error && <Alert>{teams.error.message}</Alert>}
          {teams.data?.injury_error && <Alert kind="secondary" small>Sakatlık raporu alınamadı, tahminler sakatlıksız hesaplandı.</Alert>}
          {teams.data?.source === 'database' && (
            <Alert kind="secondary" small>Yahoo'ya ulaşılamadı; kadrolar veritabanındaki son kayıttan gösteriliyor.</Alert>
          )}
          {!!teams.data?.unmatched.length && (
            <Alert small>NBA verisiyle eşleşmeyen {teams.data.unmatched.length} oyuncu: {teams.data.unmatched.join(', ')}</Alert>
          )}
          {leagueId && (
            <div className="table-responsive">
              <table className="table table-dark table-sm table-hover text-center align-middle mb-0">
                <thead>
                  <tr>
                    <th>#</th><th className="text-start">Takım</th><th>Yahoo Sıra</th><th>W-L-T</th><th>Z</th>
                    {cats.map((c) => <th key={c} title={CAT_TITLE[c]}>{CAT_LABEL[c]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {teams.isLoading && <tr><td colSpan={5 + cats.length} className="text-secondary">Yükleniyor...</td></tr>}
                  {!teams.isLoading && !rows.length && !teams.error && <tr><td colSpan={5 + cats.length} className="text-secondary">Takım verisi yok.</td></tr>}
                  {rows.map((t, i) => (
                    <tr key={t.TEAM}>
                      <td>{i + 1}</td>
                      <td className="text-start">
                        <strong>{t.TEAM}</strong>{' '}
                        <small className="text-secondary">
                          ({mode === 'ros' ? `~${Math.round(num(t.GP_ROS))} maç` : t.PLAYERS})
                        </small>
                        <TeamInjuryBadge injured={t.INJURED} />
                      </td>
                      <td>{t.RANK ?? '-'}</td>
                      <td>{t.RECORD ?? '-'}</td>
                      <td><span className={`badge ${t.CUR >= 0 ? 'bg-success' : 'bg-danger'}`}>{t.CUR.toFixed(2)}</span></td>
                      {cats.map((c) => {
                        const rank = num(t[`${key(c, mode)}_RANK`])
                        return (
                          <td key={c} style={{ color: rankColor(rank, n), opacity: punts.includes(c) ? 0.35 : 1 }}>
                            {cellValue(t, c, mode)}<small className="text-secondary ms-1">#{rank}</small>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
