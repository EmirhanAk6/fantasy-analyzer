import type { MatchupList } from '../api/types'
import { Alert } from '../components/Badges'

export function MatchupsView({ data, loading, error }: { data?: MatchupList; loading: boolean; error: Error | null }) {
  return (
    <div className="card bg-secondary bg-opacity-25 border-secondary text-white mb-4">
      <div className="card-body">
        <h4 className="mb-3">⚔️ Haftanın Eşleşmeleri</h4>
        {error && <Alert>{error.message}</Alert>}
        {loading && <div className="text-secondary">Yükleniyor...</div>}
        {data && !data.items.length && <div className="text-secondary">Bu hafta eşleşme yok.</div>}
        <div className="row g-3">
          {data?.items.map((m) => {
            const [a, b] = m.teams
            if (!a || !b) return null
            const score = (t: typeof a) => `${t.wins}-${(t === a ? b : a).wins}-${t.ties}`
            const cls = (side: typeof a, winner: string | null) =>
              winner === 'TIE' ? 'text-warning' : winner === side.team_key ? 'text-success fw-bold' : 'text-white-50'
            return (
              <div className="col-lg-4 col-md-6" key={`${a.team_key}-${b.team_key}`}>
                <div className="border border-secondary rounded p-2 h-100">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <strong className="text-truncate" style={{ maxWidth: '40%' }}>{a.name}</strong>
                    <span className={`badge fs-6 ${a.wins > b.wins ? 'bg-success' : a.wins < b.wins ? 'bg-danger' : 'bg-secondary'}`}>{score(a)}</span>
                    <strong className="text-truncate text-end" style={{ maxWidth: '40%' }}>{b.name}</strong>
                  </div>
                  <table className="table table-dark table-sm text-center mb-0">
                    <tbody>
                      {m.categories.map((c) => (
                        <tr key={c.name} className={c.display_only ? 'text-secondary small' : ''}>
                          <td className={c.display_only ? '' : cls(a, c.winner)}>{a.stats[c.name] ?? '-'}</td>
                          <td className="text-secondary">{c.name}</td>
                          <td className={c.display_only ? '' : cls(b, c.winner)}>{b.stats[c.name] ?? '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
