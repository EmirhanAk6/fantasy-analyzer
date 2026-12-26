// Takım ortalamasına katılma: oyuncu bazında düğme (genel anahtar ve düğmenin açılması: SettingsModal).
import type { Player } from '../api/types'
import { countsForTeam, overrideOf } from '../lib/stats'
import { useAppState } from '../state'

/** Oyuncu bazında katılır/katılmaz düğmesi (sadece bir fantazi takımdaki oyuncular için anlamlı). Ayarlar'dan açılmadıysa görünmez. */
export function InclusionToggle({ player }: { player: Player }) {
  const { inclusion, manualInclusionOn, togglePlayerInclusion } = useAppState()
  if (!manualInclusionOn) return null
  const counted = countsForTeam(player, inclusion)
  const manual = overrideOf(player, inclusion) !== undefined
  const title = [
    counted ? 'Takım ortalamasına katılıyor' : 'Takım ortalamasına katılmıyor',
    manual ? '(elle seçildi)' : '(kurala göre)',
    '– değiştirmek için tıkla',
  ].join(' ')
  return (
    <button type="button" title={title} aria-pressed={counted}
      className={`btn btn-sm py-0 px-1 ms-1 ${counted ? 'btn-outline-success' : 'btn-outline-secondary'}`}
      style={{ fontSize: '.7rem', lineHeight: 1.4 }}
      onClick={(e) => { e.stopPropagation(); togglePlayerInclusion(player) }}>
      {counted ? 'Σ ✓' : 'Σ ✗'}{manual ? '*' : ''}
    </button>
  )
}
