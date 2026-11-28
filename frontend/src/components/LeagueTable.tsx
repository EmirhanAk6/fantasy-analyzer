import { useMemo } from 'react'

import { useTeams } from '../api/hooks'
import type { Cat, Player, TeamSummary } from '../api/types'
import { bridgeText, CAT_LABEL, CAT_TITLE, fmtCat, leagueRows, rankColor, type TeamTotals } from '../lib/stats'
import { useStoredState } from '../lib/storage'
import { rankHeat, stripValue } from '../lib/strip'
import { useAppState } from '../state'
import { Alert, TeamInjuryBadge } from './Badges'
import { HeatStrip, StripHeader } from './HeatStrip'
import { InclusionSwitch, RosterLimitSwitch } from './Inclusion'

const num = (v: unknown) => (typeof v === 'number' ? v : 0)

type TableMode = 'avg' | 'ros'

interface Row {
  team: TeamSummary
  /** Toplama katılan oyuncu sayısı */
  players: number
  z: number
  values: Partial<Record<Cat, number | null>>
  ranks: Partial<Record<Cat, number>>
  excluded: Set<number> | null
  gpRos: number
  dropped: TeamTotals['dropped']
}

function cellValue(v: number | null | undefined, cat: Cat, mode: TableMode) {
  if (v === null || v === undefined) return '-'
  if (cat.endsWith('PCT') || cat === 'ATO') return fmtCat(v, cat, 'avg')
  return mode === 'ros' ? Math.round(v).toLocaleString('tr-TR') : Math.round(v * 10) / 10
}

export function LeagueTable({ players = [] }: { players?: Player[] }) {
  const { leagueId, punts, cats, inclusion } = useAppState()
  const [collapsed, setCollapsed] = useStoredState('fp.leagueCollapsed', false)
  const [mode, setMode] = useStoredState<TableMode>('fp.leagueMode', 'avg')
  const teams = useTeams(leagueId)

  // Toplamlar oyuncu listesinden, takas hesabıyla aynı kural ve seçimlerle (genel anahtar + oyuncu bazında Σ).
  // Oyuncu listesi yoksa sunucunun hesapladığı toplamlar (varsayılan kural) gösterilir.
  const rows = useMemo((): Row[] => {
    const items = teams.data?.items ?? []
    const byName = new Map(items.map((t) => [t.TEAM, t]))
    const owned = players.some((p) => byName.has(p.FANTASY_TEAM))
    if (owned) {
      return leagueRows(players, items.map((t) => t.TEAM), punts, mode, cats, inclusion).map((r) => ({
        team: byName.get(r.team)!, players: r.players, z: r.z, values: r.cats, ranks: r.ranks, excluded: new Set(r.excludedIds), gpRos: r.gpRos, dropped: r.dropped,
      }))
    }
    const active = cats.filter((c) => !punts.includes(c))
    const key = (c: Cat) => (mode === 'ros' ? `${c}_ROS` : c)
    return items
      .map((t) => ({
        team: t, players: t.PLAYERS, z: active.reduce((s, c) => s + num(t[`${c}_Z`]), 0),
        values: Object.fromEntries(cats.map((c) => [c, num(t[key(c)])])),
        ranks: Object.fromEntries(cats.map((c) => [c, num(t[`${key(c)}_RANK`])])),
        excluded: null, gpRos: num(t.GP_ROS), dropped: [],
      }))
      .sort((a, b) => b.z - a.z)
  }, [teams.data, players, punts, cats, mode, inclusion])
  const n = rows.length

  return (
    <div className="card fp-card mb-4">
      <button className="btn btn-link text-body text-decoration-none w-100 d-flex justify-content-between align-items-center px-3 py-3"
        aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
        <h4 className="mb-0">
          🏆 Lig Karşılaştırması{' '}
          {n > 0 && <small className="text-secondary fs-6">· {n} takım · Z lideri: {rows[0].team.TEAM}</small>}
        </h4>
        <span className="fs-5" style={{ transform: collapsed ? 'rotate(-90deg)' : 'none', transition: 'transform .2s' }}>▾</span>
      </button>
      {!collapsed && (
        <div className="card-body pt-0">
          <p className="text-secondary small mb-3">
            {mode === 'avg'
              ? <>Kadrolardaki oyuncuların maç başı ortalamalarının toplamı. Varsayılan olarak 3 maçtan fazla kaçırması beklenen sakat oyuncular ortalamaya ve Z'ye katılmaz; aşağıdaki anahtarla ya da oyuncu tablosundaki Σ düğmesiyle değiştirebilirsin.</>
              : <>Kalan sezon tahmini toplamları: kalan maç × oynama oranı, sakatlıkla kaçacak maçlar düşülmüş; sezon ortalaması son 15 gün formuyla harmanlanır. Ortalamaya katılmayan (Σ ✗) oyuncular kalan sezona da katılmaz.</>}
            {' '}Renk: ligdeki kategori sırası (yeşil = ilk üçte bir, kırmızı = son üçte bir). Punt seçimleri burada da uygulanır.
          </p>
          <div className="d-flex flex-wrap gap-3 mb-2">
            <InclusionSwitch id="incLeague" />
            <RosterLimitSwitch id="limitLeague" />
          </div>
          <div className="btn-group btn-group-sm mb-3" role="group" aria-label="Tablo görünümü">
            {([['avg', 'Maç Başı'], ['ros', 'Kalan Sezon (ROS)']] as const).map(([id, label]) => (
              <button key={id} type="button" className={`btn ${mode === id ? 'btn-primary' : 'btn-outline-secondary'}`}
                aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>
            ))}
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
            <div className="d-lg-none">
              <StripHeader labels={cats.map((c) => CAT_LABEL[c])} />
              <div className="d-flex flex-column gap-2">
                {rows.map((r, i) => {
                  const t = r.team
                  return (
                    <div key={t.TEAM} className="fp-strip-card">
                      <div className="d-flex align-items-center gap-2 mb-2">
                        <span className="fp-display fs-5 text-secondary" style={{ width: 22 }}>{i + 1}</span>
                        <div className="flex-grow-1" style={{ minWidth: 0 }}>
                          <div className="fw-semibold text-truncate">{t.TEAM}<TeamInjuryBadge injured={t.INJURED} /></div>
                          <div className="small text-secondary">
                            {t.RECORD ? `${t.RECORD} · ` : ''}{mode === 'ros' ? `~${Math.round(r.gpRos)} maç` : `${r.players} oyuncu`}
                            {r.dropped.length > 0 && ` · ✂ ${r.dropped.length}`}
                          </div>
                        </div>
                        <span className="fp-display fs-4 tabular" style={{ color: r.z >= 0 ? 'var(--fp-accent-text)' : 'var(--fp-bad)' }}>{r.z.toFixed(1)}</span>
                      </div>
                      <HeatStrip cells={cats.map((c) => {
                        const rank = num(r.ranks[c])
                        return { key: c, value: <>{stripValue(r.values[c] ?? null, c)}<span className="d-block opacity-75" style={{ fontSize: 9 }}>#{rank}</span></>,
                          cls: rankHeat(rank, n), dim: punts.includes(c), title: `${CAT_LABEL[c]}: ${cellValue(r.values[c], c, mode)} (#${rank})` }
                      })} />
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          {leagueId && (
            <div className="table-responsive d-none d-lg-block">
              <table className="table table-sm table-hover text-center align-middle mb-0">
                <thead>
                  <tr>
                    <th>#</th><th className="text-start">Takım</th><th>Yahoo Sıra</th><th>W-L-T</th><th>Z</th>
                    {cats.map((c) => <th key={c} title={CAT_TITLE[c]}>{CAT_LABEL[c]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {teams.isLoading && <tr><td colSpan={5 + cats.length} className="text-secondary">Yükleniyor...</td></tr>}
                  {!teams.isLoading && !rows.length && !teams.error && <tr><td colSpan={5 + cats.length} className="text-secondary">Takım verisi yok.</td></tr>}
                  {rows.map((r, i) => {
                    const t = r.team
                    // Sakat listesindeki "ortalamaya katılmadı" bilgisi seçimlere göre
                    const injured = r.excluded
                      ? t.INJURED.map((inj) => ({ ...inj, excluded: players.some((p) => p.PLAYER_NAME === inj.name && r.excluded!.has(p.PLAYER_ID)) }))
                      : t.INJURED
                    return (
                    <tr key={t.TEAM}>
                      <td>{i + 1}</td>
                      <td className="text-start">
                        <strong>{t.TEAM}</strong>{' '}
                        <small className="text-secondary">
                          ({mode === 'ros' ? `~${Math.round(r.gpRos)} maç` : r.players})
                        </small>
                        <TeamInjuryBadge injured={injured} />
                        {r.dropped.length > 0 && (
                          <span className="badge bg-secondary ms-1" style={{ cursor: 'help' }} title={r.dropped.map(bridgeText).join('\n')}>
                            ✂ {r.dropped.length}
                          </span>
                        )}
                      </td>
                      <td>{t.RANK ?? '-'}</td>
                      <td>{t.RECORD ?? '-'}</td>
                      <td><span className={`badge ${r.z >= 0 ? 'bg-success' : 'bg-danger'}`}>{r.z.toFixed(2)}</span></td>
                      {cats.map((c) => {
                        const rank = num(r.ranks[c])
                        return (
                          <td key={c} style={{ color: rankColor(rank, n), opacity: punts.includes(c) ? 0.35 : 1 }}>
                            {cellValue(r.values[c], c, mode)}<small className="text-secondary ms-1">#{rank}</small>
                          </td>
                        )
                      })}
                    </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
