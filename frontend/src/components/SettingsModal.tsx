import { useCallback, useState } from 'react'

import { DEFAULT_ROSTER_LIMIT, LONG_INJURY_GAMES } from '../lib/stats'
import { useAppState } from '../state'
import { Modal } from './Modal'

const MIN_ROSTER = 5
const MAX_ROSTER = 20

/** Genel hesap ayarları: tüm sayfalarda geçerli, tarayıcıda hatırlanır. */
export function SettingsModal() {
  const {
    setSettingsOpen, inclusion, setIncludeInjured, resetInclusion, manualInclusionOn, setManualInclusionOn, manualInclusionCount,
    rosterLimitOn, setRosterLimitOn,
    rosterLimit, setRosterLimit, rosterLimitCustom, resetRosterLimit, rosterSlots,
  } = useAppState()
  const close = useCallback(() => setSettingsOpen(false), [setSettingsOpen])
  // Yazarken ara değerler (boş, "1") alanda kalabilsin; sadece geçerli sayı kaydedilir
  const [draft, setDraft] = useState<string | null>(null)

  return (
    <Modal title="Ayarlar" onClose={close}>
      <p className="small text-secondary">Tüm sayfalarda geçerlidir ve bu tarayıcıda hatırlanır.</p>

      <div className="form-check form-switch">
        <input className="form-check-input" type="checkbox" role="switch" id="setInjured" aria-describedby="setInjuredHelp"
          checked={inclusion.includeInjured} onChange={(e) => setIncludeInjured(e.target.checked)} />
        <label className="form-check-label" htmlFor="setInjured">Uzun süreli sakatları da ortalamaya kat</label>
        <div id="setInjuredHelp" className="small text-secondary">
          Kapalıyken {LONG_INJURY_GAMES} maçtan fazla kaçıracak sakatlar takımın ortalamasına ve Z'sine katılmaz.
        </div>
      </div>

      <div className="form-check form-switch mt-3">
        <input className="form-check-input" type="checkbox" role="switch" id="setManual" aria-describedby="setManualHelp"
          checked={manualInclusionOn} onChange={(e) => setManualInclusionOn(e.target.checked)} />
        <label className="form-check-label" htmlFor="setManual">Oyuncu bazında "ortalamaya katılıyor" düğmesi (Σ)</label>
        <div id="setManualHelp" className="small text-secondary">
          Açıkken oyuncuların yanındaki Σ ✓ / Σ ✗ ile kimin takım ortalamasına katılacağını tek tek seçersin. Kapalıyken düğme görünmez, sadece yukarıdaki sakat kuralı geçerlidir.
        </div>
        {manualInclusionCount > 0 && (
          <div className="small mt-1">
            {manualInclusionCount} oyuncuda elle seçim var{manualInclusionOn ? '.' : ' (şu an hesaba girmiyor).'}
            <button type="button" className="btn btn-link btn-sm p-0 ms-2 align-baseline" onClick={resetInclusion}>Sıfırla</button>
          </div>
        )}
      </div>

      <hr />

      <div className="form-check form-switch">
        <input className="form-check-input" type="checkbox" role="switch" id="setLimit" aria-describedby="setLimitHelp"
          checked={rosterLimitOn} onChange={(e) => setRosterLimitOn(e.target.checked)} />
        <label className="form-check-label" htmlFor="setLimit">Kadro sınırı uygula</label>
        <div id="setLimitHelp" className="small text-secondary">
          Sınırı aşan takımda fazlalık kadar en düşük Z'li oyuncu toplama katılmaz; kalan sezona sadece sakat dönene kadar katılır.
        </div>
      </div>

      <div className="d-flex flex-wrap align-items-center gap-2 mt-3">
        <label htmlFor="setRoster">Aktif kadro yeri</label>
        <input id="setRoster" type="number" min={MIN_ROSTER} max={MAX_ROSTER} className="form-control form-control-sm" style={{ width: '4.5rem' }}
          aria-describedby="setRosterHelp" value={draft ?? rosterLimit} onBlur={() => setDraft(null)}
          onChange={(e) => {
            setDraft(e.target.value)
            const n = Number(e.target.value)
            if (Number.isInteger(n) && n >= MIN_ROSTER && n <= MAX_ROSTER) setRosterLimit(n)
          }} />
        <span className="small text-secondary">
          {rosterSlots ? `lig ayarı: ${rosterSlots.active} aktif + ${rosterSlots.il} IL` : `lig ayarı okunamadı, varsayılan ${DEFAULT_ROSTER_LIMIT}`}
        </span>
        {rosterLimitCustom && rosterLimit !== (rosterSlots?.active ?? DEFAULT_ROSTER_LIMIT) && (
          <button type="button" className="btn btn-link btn-sm p-0" onClick={() => { setDraft(null); resetRosterLimit() }}>
            {rosterSlots ? 'Lig ayarına dön' : 'Varsayılana dön'}
          </button>
        )}
      </div>
      <div id="setRosterHelp" className="small text-secondary">
        Bu lig için geçerlidir. Kadro sınırı kapalıyken de takasta oyuncu bırakmak gerekip gerekmediği bu sayıyla hesaplanır.
      </div>
    </Modal>
  )
}
