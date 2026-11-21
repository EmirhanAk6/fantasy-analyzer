import { useState } from 'react'

import type { League } from '../api/types'
import { parseLeagueId, type RecentLeague } from '../lib/leagueUrl'

/** Yayındaki sitenin başlangıç sayfası: lig ID'si girilince panel o ligle açılır. */
export function StartView({ featured, recent, onOpen }: {
  featured: League[]; recent: RecentLeague[]; onOpen: (id: string) => void
}) {
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const others = recent.filter((r) => !featured.some((f) => f.id === r.id))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const id = parseLeagueId(input)
    if (!id) {
      setError('Lig ID\'si sadece rakamlardan oluşur (ya da Yahoo lig adresini yapıştır).')
      return
    }
    setError('')
    onOpen(id)
  }

  return (
    <div className="mx-auto py-4" style={{ maxWidth: 640 }}>
      <h1 className="h3 fw-bold mb-2">🏀 NBA Fantazi Paneli</h1>
      <p className="text-secondary mb-4">
        Yahoo Fantasy Basketball liginin oyuncu Z-skorları, kalan sezon tahmini, takım karşılaştırması,
        haftalık eşleşmeler ve takas analizi.
      </p>

      <div className="card bg-secondary bg-opacity-25 border-secondary text-white mb-4">
        <div className="card-body">
          <form onSubmit={submit}>
            <label className="form-label fw-bold" htmlFor="league-id">Lig ID'si</label>
            <div className="input-group">
              <input id="league-id" className="form-control bg-dark text-white" autoFocus
                placeholder="ör. 37808 ya da Yahoo lig adresi" value={input}
                onChange={(e) => setInput(e.target.value)} />
              <button className="btn btn-warning fw-bold" type="submit">Ligi aç</button>
            </div>
            {error && <div className="text-warning small mt-2">{error}</div>}
          </form>
          <div className="text-secondary small mt-3">
            Lig ID'si, Yahoo'da lig sayfasının adresindeki sayıdır:{' '}
            <code>basketball.fantasysports.yahoo.com/nba/<strong>37808</strong></code>.
            Sadece <strong>herkese açık (public)</strong> ligler açılabilir.
          </div>
        </div>
      </div>

      {featured.length > 0 && <LeagueButtons title="Öne çıkan ligler" leagues={featured} onOpen={onOpen} />}
      {others.length > 0 && <LeagueButtons title="Son açtıkların" leagues={others} onOpen={onOpen} />}
    </div>
  )
}

function LeagueButtons({ title, leagues, onOpen }: {
  title: string; leagues: { id: string; name: string }[]; onOpen: (id: string) => void
}) {
  return (
    <div className="mb-4">
      <div className="text-secondary small fw-bold mb-2">{title}</div>
      <div className="d-flex flex-wrap gap-2">
        {leagues.map((l) => (
          <button key={l.id} className="btn btn-outline-light btn-sm" onClick={() => onOpen(l.id)}>
            🏟️ {l.name}
          </button>
        ))}
      </div>
    </div>
  )
}
