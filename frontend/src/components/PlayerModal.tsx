import { ApiError } from '../api/client'
import { usePlayerGames, usePlayerInjuries } from '../api/hooks'
import type { Player } from '../api/types'
import { availabilitySummary, expectedTitle, isExpected } from '../lib/stats'
import { seasonAverages } from '../lib/games'
import { useAppState } from '../state'
import { ExpectedBadge, InjuryBadge, ZBadge } from './Badges'
import { GameLogTable } from './GameLog'
import { InclusionToggle } from './Inclusion'
import { Modal } from './Modal'
import { PlayerPhoto } from './PlayerPhoto'

const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' })

export function PlayerModal({ player }: { player: Player }) {
  const { openPlayer, cats, leagueId, manualInclusionOn } = useAppState()
  const games = usePlayerGames(player.PLAYER_ID, leagueId, true, true)
  const injuries = usePlayerInjuries(player.PLAYER_ID)

  return (
    <Modal title={<><PlayerPhoto id={player.PLAYER_ID} name={player.PLAYER_NAME} size={48} />{player.PLAYER_NAME} <small className="text-secondary">{player.TEAM_ABBREVIATION} · {player.FANTASY_TEAM}</small></>}
      onClose={() => openPlayer(null)} size="xl">
      <div className="d-flex flex-wrap gap-3 align-items-center mb-3">
        <span>Toplam Z: <ZBadge z={player.TOTAL_Z} /></span>
        <span>GP: {player.GP}</span>
        <span>Kalan sezon beklenen maç: ~{player.GP_ROS}</span>
        <ExpectedBadge player={player} />
        <InjuryBadge player={player} />
        {manualInclusionOn && player.FANTASY_TEAM !== 'Free Agent' && (
          <span className="small">Takım ortalamasına: <InclusionToggle player={player} /></span>
        )}
      </div>
      {availabilitySummary(player) && (
        <div className="text-secondary small mb-2" title="Kalan maçlarda oynama tahmini: 15+ maçlık kaçırma serileri yok sayılır">
          🗓️ {availabilitySummary(player)}
        </div>
      )}
      {isExpected(player) && <div className="text-secondary small mb-3">{expectedTitle(player)}. Z-skor ve kalan sezon tahmini beklenen ortalamayla.</div>}

      <div className="fp-card p-3 mb-4">
        <GameLogTable season games={games.data?.items} cats={cats} avg={seasonAverages(player, cats)} loading={games.isLoading}
          error={games.error ? (games.error instanceof ApiError && games.error.status === 503 ? 'Maç kayıtları henüz yayınlanmadı.' : games.error.message) : null} />
      </div>

      {!!injuries.data?.items.length && (
        <>
          <h6 className="mt-3">🚑 Sakatlık geçmişi</h6>
          <ul className="small mb-0">
            {/* Ardışık aynı durumları tek satırda göster */}
            {injuries.data.items
              .filter((it, i, arr) => i === 0 || arr[i - 1].status !== it.status || arr[i - 1].type !== it.type)
              .map((it) => (
                <li key={it.date}>
                  {fmtDate(it.date)}: {it.status}{it.type ? ` – ${it.type}` : ''}{it.return_date ? ` (dönüş ${it.return_date})` : ''}
                </li>
              ))}
          </ul>
        </>
      )}
    </Modal>
  )
}
