import { useEffect, useMemo, useRef, useState } from 'react'

import type { Cat, Player, PlayerList } from '../api/types'
import { Alert, InjuryBadge } from '../components/Badges'
import { HeatStrip } from '../components/HeatStrip'
import { PlayerPhoto } from '../components/PlayerPhoto'
import { CAT_LABEL, CAT_TITLE, fantasyTeams, fmtCat, fmtVal, isPct, rosterCapacity } from '../lib/stats'
import { useStoredState } from '../lib/storage'
import { scoreHeat, stripValue } from '../lib/strip'
import {
  acceptLabel, DEFAULT_VALUE_MARGIN, MAX_VALUE_MARGIN, PRIORITIES, priorityWeights, resolvePriorities, SUGGEST_MODES, suggestTrades, TRADE_SIZES, tradeAverages, type AvgRow, type CatValues,
  type CatChange, type Priorities, type Priority, type SuggestMode, type SuggestOptions, type SuggestResult, type Suggestion, type Weights,
} from '../lib/tradeSuggest'
import type { SuggestRequest, SuggestResponse } from '../lib/tradeSuggest.worker'
import { useAppState } from '../state'

/** Kaydırıcı sürüklenirken her adımda hesaplamamak için */
function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

/**
 * Öneriler arka planda (Web Worker) hesaplanır; sadece son isteğin sonucu kullanılır.
 * Worker açılamazsa aynı hesap sayfada yapılır.
 */
function useSuggestions(players: Player[], team: string, opts: SuggestOptions | null) {
  const worker = useRef<Worker | null>(null)
  const lastId = useRef(0)
  const [state, setState] = useState<{ id: number; result: SuggestResult | null; error: string | null }>(
    { id: 0, result: null, error: null },
  )
  const [pending, setPending] = useState(0)
  useEffect(() => {
    let w: Worker | null = null
    try {
      w = new Worker(new URL('../lib/tradeSuggest.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (e: MessageEvent<SuggestResponse>) => {
        const d = e.data
        if (d.id !== lastId.current) return
        setState('result' in d ? { id: d.id, result: d.result, error: null } : { id: d.id, result: null, error: d.error })
      }
    } catch (err) {
      console.error('Web Worker açılamadı, öneriler sayfada hesaplanacak', err)
    }
    worker.current = w
    return () => w?.terminate()
  }, [])
  useEffect(() => {
    const id = ++lastId.current
    setPending(id)
    if (!opts || !team) {
      setState({ id, result: null, error: null })
      return
    }
    if (worker.current) {
      const req: SuggestRequest = { id, players, team, opts }
      worker.current.postMessage(req)
      return
    }
    const t = setTimeout(() => {
      try {
        setState({ id, result: suggestTrades(players, team, opts), error: null })
      } catch (err) {
        console.error('Takas önerisi hesaplanamadı', err)
        setState({ id, result: null, error: err instanceof Error ? err.message : String(err) })
      }
    }, 0)
    return () => clearTimeout(t)
  }, [players, team, opts])
  return { result: state.result, error: state.error, busy: state.id !== pending }
}

/** Puan: 1 ondalık; ±0.05'ten küçükse 0 */
const fmtGain = (v: number) => (Math.abs(v) < 0.05 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`)

/** Kategori değeri farkı: yüzdelerde puan, A/T 2 basamak, diğerleri görünüme göre */
function fmtDiff(ch: CatChange, cat: Cat, mode: SuggestMode): string {
  if (ch.before === null || ch.after === null) return '-'
  const d = ch.after - ch.before
  const sign = d > 0 ? '+' : ''
  if (isPct(cat)) return `${sign}${(d * 100).toFixed(1)} puan`
  if (cat === 'ATO') return `${sign}${d.toFixed(2)}`
  return `${sign}${fmtVal(d, mode)}`
}

export function TradeSuggestView({ data, loading, error, myTeamName }: {
  data?: PlayerList; loading: boolean; error: Error | null; myTeamName: string | null
}) {
  const { leagueId, cats, inclusion, loadTrade, rosterLimit, setRosterLimit, rosterLimitCustom, resetRosterLimit, rosterSlots } = useAppState()
  const players: Player[] = useMemo(() => data?.items ?? [], [data])
  const teams = useMemo(() => fantasyTeams(players), [players])

  // Seçimler tarayıcıda hatırlanır (lig başına; kategori öncelikleri lig + takım başına)
  const [savedTeam, setSavedTeam] = useStoredState<Record<string, string>>('fp.suggestTeam', {})
  const [mode, setMode] = useStoredState<SuggestMode>('fp.suggestMode', 'avg')
  // Değer dengesi: rakip oyuncu değerinde en fazla bu kadar kaybedebilir (önceki fp.suggestValueMargin / fp.suggestOppMargin başka ölçekteydi)
  const [valueMargin, setValueMargin] = useStoredState('fp.suggestValueTol', DEFAULT_VALUE_MARGIN)
  const [savedPriorities, setSavedPriorities] = useStoredState<Record<string, Priorities>>('fp.suggestPriority', {})
  const [untouchables, setUntouchables] = useStoredState<Record<string, number[]>>('fp.untouchable', {})
  const [opponents, setOpponents] = useStoredState<Record<string, string>>('fp.suggestOpp', {})
  // Takas tipi ('2-1' = 2 ver 1 al); '' = hepsi, karışık
  const [size, setSize] = useStoredState<string>('fp.suggestSize', '')
  // Kapatılan öneriler (lig başına, `tradeKey`): listeden çıkar, yerine sıradaki öneri gelir
  const [hiddenMap, setHiddenMap] = useStoredState<Record<string, string[]>>('fp.suggestHidden', {})
  const [showUntouchable, setShowUntouchable] = useState(false)
  // Takaslamak istediğim oyuncular (lig başına): seçildiyse her öneride en az biri verilir
  const [wants, setWants] = useStoredState<Record<string, number[]>>('fp.suggestWant', {})
  const [showWant, setShowWant] = useState(false)

  const team = teams.includes(savedTeam[leagueId]) ? savedTeam[leagueId]
    : myTeamName && teams.includes(myTeamName) ? myTeamName : teams[0] ?? ''
  const wKey = `${leagueId}|${team}`
  const chosen = savedPriorities[wKey]
  const untouchable = untouchables[leagueId] ?? []
  const want = wants[leagueId] ?? []
  const opponent = teams.includes(opponents[leagueId]) && opponents[leagueId] !== team ? opponents[leagueId] : ''

  const hidden = hiddenMap[leagueId] ?? []
  const hideTrade = (key: string) => setHiddenMap((m) => ({ ...m, [leagueId]: [...(m[leagueId] ?? []).filter((k) => k !== key), key].slice(-MAX_HIDDEN) }))
  const unhideAll = () => setHiddenMap((m) => {
    const next = { ...m }
    delete next[leagueId]
    return next
  })
  const current = { chosen, valueMargin, untouchable, want, opponent, mode, team, size: TRADE_SIZES.includes(size) ? size : '', hidden, rosterSize: rosterLimit, rosterSlots }
  // Takımın kadrosu ve kapasitesi (aktif yer + IL'e konabilecek oyuncular)
  const myCap = rosterCapacity(players.filter((p) => p.FANTASY_TEAM === team), rosterLimit, rosterSlots, inclusion)
  const currentKey = JSON.stringify(current)
  // Anahtar değişmedikçe aynı nesne: hesap sadece ayarlar gerçekten değişince yeniden yapılır
  const stable = useMemo(() => current, [currentKey])
  const input = useDebounced(stable)
  const opts = useMemo((): SuggestOptions | null => (teams.length < 2 ? null : {
    mode: input.mode, cats, inclusion: { ...inclusion, rosterLimit: null }, valueMargin: input.valueMargin,
    // Seçilmeyen kategoriler otomatik (punt ya da normal) kalır; hesap otomatik punt'ları kendisi bulur
    weights: input.chosen ? priorityWeights(input.chosen as Record<string, Priority>) : undefined,
    untouchable: input.untouchable, mustGive: input.want, opponent: input.opponent, sizes: input.size ? [input.size] : undefined, hidden: input.hidden, rosterSize: input.rosterSize, rosterSlots: input.rosterSlots, limit: 20,
  }), [teams.length, cats, inclusion, input])
  const { result: computed, error: calcError, busy: calculating } = useSuggestions(players, input.team, opts)
  // Takım değişince önceki takımın sonucu gösterilmez
  const result = computed && computed.team === team ? computed : null
  const busy = calculating || input !== stable

  if (loading && !data) return <div className="text-secondary">Yükleniyor…</div>
  if (error) return <Alert>{error.message}</Alert>
  if (calcError) return <Alert>Öneriler hesaplanamadı: {calcError}</Alert>
  if (teams.length < 2) return <Alert kind="info">Bu ligde takas önerisi için en az iki fantazi takımı gerekli.</Alert>

  const autoPunts = result?.needs.punts ?? []
  const priorities = resolvePriorities(cats, autoPunts, chosen)
  const weights: Weights = priorityWeights(priorities)
  const setPriority = (c: Cat, p: Priority) => setSavedPriorities((m) => ({ ...m, [wKey]: { ...(m[wKey] ?? {}), [c]: p } }))
  const resetWeights = () => setSavedPriorities((m) => {
    const next = { ...m }
    delete next[wKey]
    return next
  })
  const myRoster = players.filter((p) => p.FANTASY_TEAM === team).sort((a, b) => b.TOTAL_Z - a.TOTAL_Z)
  // Bir oyuncu ya dokunulmazdır ya takaslamak istenen: birine eklenince diğerinden çıkar
  const toggleIn = (set: typeof setUntouchables, other: typeof setUntouchables) => (id: number) => {
    set((m) => {
      const list = m[leagueId] ?? []
      return { ...m, [leagueId]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] }
    })
    other((m) => ((m[leagueId] ?? []).includes(id) ? { ...m, [leagueId]: m[leagueId].filter((x) => x !== id) } : m))
  }
  const toggleUntouchable = toggleIn(setUntouchables, setWants)
  const toggleWant = toggleIn(setWants, setUntouchables)
  const myIds = (ids: number[]) => ids.filter((id) => myRoster.some((p) => p.PLAYER_ID === id))

  return (
    <>
      <div className="card fp-card mb-3">
        <div className="card-body">
          <div className="row g-3 align-items-end">
            <div className="col-md-4">
              <label className="form-label small text-secondary mb-1" htmlFor="sgTeam">Takım</label>
              <select id="sgTeam" className="form-select form-select-sm" value={team}
                onChange={(e) => setSavedTeam((m) => ({ ...m, [leagueId]: e.target.value }))}>
                {teams.map((t) => <option key={t} value={t}>{t}{t === myTeamName ? ' (Benim)' : ''}</option>)}
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label small text-secondary mb-1" htmlFor="sgOpp">Rakip</label>
              <select id="sgOpp" className="form-select form-select-sm" value={opponent}
                onChange={(e) => setOpponents((m) => ({ ...m, [leagueId]: e.target.value }))}>
                <option value="">Tüm takımlar</option>
                {teams.filter((t) => t !== team).map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="col-md-4">
              <div className="small text-secondary mb-1">İstatistik</div>
              <div className="d-flex flex-wrap gap-1" role="group" aria-label="Öneri görünümü">
                {SUGGEST_MODES.map((m) => (
                  <button key={m.id} className={`fp-chip ${mode === m.id ? 'active' : ''}`} aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-3">
            <div className="small text-secondary mb-1">Takas tipi (ver – al)</div>
            <div className="d-flex flex-wrap gap-1" role="group" aria-label="Takas tipi">
              {['', ...TRADE_SIZES].map((t) => (
                <button key={t || 'all'} className={`fp-chip ${(size || '') === t ? 'active' : ''}`} aria-pressed={(size || '') === t}
                  title={t ? `${t.split('-')[0]} oyuncu ver, ${t.split('-')[1]} oyuncu al` : 'Bütün tipler, listeye dengeli dağıtılır'}
                  onClick={() => setSize(t)}>{t ? t.replace('-', '–') : 'Hepsi (karışık)'}</button>
              ))}
            </div>
          </div>

          <div className="d-flex justify-content-between align-items-center mt-3 mb-2">
            <strong>Kategori öncelikleri</strong>
            <button className="btn btn-sm btn-outline-secondary" onClick={resetWeights} disabled={!chosen}
              title="Hepsi Normal, otomatik bulunan punt'lar Punt">Otomatiğe dön</button>
          </div>
          <div className="row g-2">
            {cats.map((c) => {
              const level = priorities[c]
              const rank = result?.needs.ranks[c]
              const isAuto = !chosen?.[c] && autoPunts.includes(c)
              return (
                <div key={c} className="col-6 col-md-4 col-xl-3">
                  <div className={`border rounded p-2 h-100 ${level === 'punt' ? 'opacity-75' : ''}`}>
                    <div className="d-flex justify-content-between align-items-center small mb-1">
                      <span>
                        <span className="fw-bold" title={CAT_TITLE[c]}>{level === 'high' ? '★ ' : ''}{CAT_LABEL[c]}</span>
                        {rank !== undefined && <span className="text-secondary ms-2" title="Ligdeki sıra (takas öncesi)">{rank}. sıra</span>}
                      </span>
                      {isAuto && <span className="text-secondary" title="Son sıralarda ve üstteki takımdan çok geride olduğu için otomatik punt">oto</span>}
                    </div>
                    <div className="fp-segment" role="group" aria-label={`${CAT_LABEL[c]} önceliği`}>
                      {PRIORITIES.map((p) => (
                        <button key={p.id} className={`${level === p.id ? 'active' : ''} fp-seg-${p.id}`} aria-pressed={level === p.id}
                          style={{ padding: '0.3rem 0.2rem', fontSize: '0.78rem' }} onClick={() => setPriority(c, p.id)}>{p.label}</button>
                      ))}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="row g-3 mt-1 align-items-center">
            <div className="col-md-6">
              <label className="form-label small mb-0" htmlFor="sgTol">
                Değer dengesi: rakip oyuncu değerinde en fazla <strong>{valueMargin.toFixed(1)}</strong> kaybedebilir
                <span className="text-secondary"> (0 = rakip değer kaybetmez)</span>
              </label>
              <input id="sgTol" type="range" className="form-range" min={0} max={MAX_VALUE_MARGIN} step={0.1} value={valueMargin}
                style={{ '--p': `${(valueMargin / MAX_VALUE_MARGIN) * 100}%` } as React.CSSProperties}
                onChange={(e) => setValueMargin(Number(e.target.value))} />
              <div className="d-flex flex-wrap align-items-center gap-2 small mt-1">
                <label htmlFor="sgRoster" className="mb-0">Aktif kadro yeri</label>
                <input id="sgRoster" type="number" min={5} max={20} value={rosterLimit} className="form-control form-control-sm" style={{ width: '4.5rem' }}
                  onChange={(e) => { const v = Number(e.target.value); if (Number.isInteger(v) && v >= 5 && v <= 20) setRosterLimit(v) }} />
                <span className="text-secondary">
                  {rosterSlots
                    ? <>lig ayarı: {rosterSlots.active} aktif + {rosterSlots.il} IL{rosterLimitCustom && rosterLimit !== rosterSlots.active ? ' (elle değiştirildi)' : ''}</>
                    : 'lig ayarı okunamadı, varsayılan 14'}
                </span>
                {rosterLimitCustom && rosterSlots && rosterLimit !== rosterSlots.active && (
                  <button type="button" className="btn btn-link btn-sm p-0" onClick={resetRosterLimit}>Lig ayarına dön</button>
                )}
              </div>
              <div className="small text-secondary" title="Kapasite = aktif yer + IL'e konabilecek sakat sayısı (en fazla IL yeri)">
                Takımın: {myRoster.length} oyuncu, kapasite {myCap}
                {myRoster.length < myCap ? ` (${myCap - myRoster.length} boş yer: bırakmadan alabilirsin)` : myRoster.length === myCap ? ' (dolu: fazla alırsan bırakman gerekir)' : ''}
              </div>
            </div>
            <div className="col-md-6 d-flex flex-wrap gap-2 justify-content-md-end">
              <button className={`btn btn-sm ${myIds(want).length ? 'btn-accent' : 'btn-outline-secondary'}`}
                title="Seçtiğin oyunculardan en az biri her öneride verilir"
                onClick={() => { setShowWant((v) => !v); setShowUntouchable(false) }}>
                🎯 Takaslamak istediklerim ({myIds(want).length})
              </button>
              <button className="btn btn-sm btn-outline-warning" onClick={() => { setShowUntouchable((v) => !v); setShowWant(false) }}>
                🔒 Dokunulmaz oyuncular ({myIds(untouchable).length})
              </button>
            </div>
          </div>
          {showWant && (
            <div className="mt-2">
              <div className="small text-secondary mb-1">
                Seçtiğin oyunculardan en az biri her öneride verilir; birden fazla seçersen biri ya da birkaçı birlikte. Seçim yoksa bütün kadro.
              </div>
              <div className="d-flex flex-wrap gap-2">
                {myRoster.map((p) => (
                  <label key={p.PLAYER_ID} className={`btn btn-sm ${want.includes(p.PLAYER_ID) ? 'btn-accent' : 'btn-outline-secondary'}`}>
                    <input type="checkbox" className="d-none" checked={want.includes(p.PLAYER_ID)} onChange={() => toggleWant(p.PLAYER_ID)} />
                    {want.includes(p.PLAYER_ID) ? '🎯 ' : ''}{p.PLAYER_NAME}
                  </label>
                ))}
              </div>
            </div>
          )}
          {showUntouchable && (
            <div className="d-flex flex-wrap gap-2 mt-2">
              {myRoster.map((p) => (
                <label key={p.PLAYER_ID} className={`btn btn-sm ${untouchable.includes(p.PLAYER_ID) ? 'btn-warning' : 'btn-outline-secondary'}`}>
                  <input type="checkbox" className="d-none" checked={untouchable.includes(p.PLAYER_ID)} onChange={() => toggleUntouchable(p.PLAYER_ID)} />
                  {untouchable.includes(p.PLAYER_ID) ? '🔒 ' : ''}{p.PLAYER_NAME}
                </label>
              ))}
            </div>
          )}
          <details className="small text-secondary mt-2">
            <summary>Nasıl hesaplanıyor?</summary>
            Her kategoride takımının <strong>ortalaması</strong> (oyuncuların maç başı / son 15 gün / kalan sezon değerlerinin toplamı) takastan
            önce ve sonra karşılaştırılır. Değişim, o kategoride ligdeki takımlar arasındaki tipik farka bölünür: <strong>1 puan</strong> = takımlar
            arasındaki tipik fark kadar iyileşme. Böylece AST'deki +2 ile FG%'deki +0.5 puan aynı ölçüye gelir. <strong>Öncelikli</strong> kategori
            2 katı sayılır, <strong>Punt</strong> sayılmaz, TOV'da azalış artıdır. Örnek: takımların AST'leri arasında tipik fark 2.5, takas AST'ni
            2.0 artırıyor → +0.8; öncelikliyse +1.6. Kartta "Sen" bu puanların toplamıdır; öneriler buna göre sıralanır.
            <strong>Rakip kabul eder mi?</strong> Bunu oyuncu değeri belirler: oyuncunun ligin kategorilerindeki Z toplamı (oyuncu sıralamasındaki
            değer; kalan sezonda oynayacağı maç payıyla). Pakette sadece <strong>serbest oyuncu seviyesinin</strong> (en iyi 5. serbest oyuncu)
            üstü sayılır ve yıldız ağırlıklıdır (üs 1.5): 10'luk bir oyuncu iki 5'likten değerlidir, iki vasat oyuncu bir yıldız etmez.
            Rakibin değer farkı = aldığı − verdiği paket değeri; kaydırıcıdaki kadar kaybedebilir. Rakip ayrıca kendi kategori ortalamalarında
            (aynı puan hesabı) çok kaybetmemeli. Kabul ihtimali asıl değer farkından, biraz da rakibin kategori puanından tahmin edilir.
            Lig sırası değişimi bilgi olarak gösterilir. Takaslar 1 ile 3 oyuncu
            arası; oyuncu sayısı eşit değilse sadece <strong>kapasitesini</strong> aşan takım fazlası kadar en zayıf oyuncusunu bırakır; boş yeri olan takım
            bırakmadan alır. Kapasite = ligin aktif kadro yeri (Yahoo lig ayarındaki başlangıç + BN yerleri) + IL'e konabilecek sakatlar (ligin IL
            ayarındaki durumlara göre, en fazla IL yeri kadar). Kadrosu azalan takım eksik kalan yer kadar en iyi uygun serbest oyuncuyu ekler. "Hepsi" seçiliyken liste takas tiplerine sırayla paylaştırılır. Takas sonrası iki kadro da standart slotları doldurabilmeli.
            Ortalamaya katılmayan (Σ ✗) oyuncular sayılmaz. 3 maçtan fazla kaçıracak sakatlar (ör. sezonu kapatanlar) takasa hiç katılmaz:
            verilmez, alınmaz, bırakılmaz (Σ ile elle toplama katılanlar hariç). <strong>Takaslamak istediklerin</strong> seçiliyse her öneride
            en az biri verilir (bırakılmaz, değeri düşük olsa da ikili/üçlü paketlere girer).
            Beğenmediğin öneriyi kartın sağ üstündeki ✕ ile kapatırsan listeden çıkar, yerine sıradaki öneri gelir (bu tarayıcıda hatırlanır). Oyuncu yanındaki sayı takas değeridir (Z toplamı).
          </details>
        </div>
      </div>

      {result && result.injuredOut.length > 0 && (
        <div className="small text-secondary mb-2" title="Bundan fazla maç kaçıracak sakatlar önerilerde verilmez, alınmaz, bırakılmaz. Bir oyuncuyu Oyuncular sekmesinde Σ ile elle toplama katarsan takasa da katılır.">
          🩹 Uzun süre sakat oldukları için takasa katılmıyor:{' '}
          {result.injuredOut.map((p, i) => (
            <span key={p.PLAYER_ID}>{i > 0 && ', '}<span className="text-body">{p.PLAYER_NAME}</span>
              {' '}({p.FANTASY_TEAM === team ? 'senin' : p.FANTASY_TEAM}{p.GP_MISSED_INJ ? `, ~${Math.round(p.GP_MISSED_INJ)} maç` : ''})</span>
          ))}
        </div>
      )}
      {result && result.mustGive.length > 0 && (
        <div className="small mb-2">
          🎯 Sadece <strong>{result.mustGive.map((p) => p.PLAYER_NAME).join(', ')}</strong>
          {result.mustGive.length > 1 ? ' oyuncularından en az birini' : ' oyuncusunu'} veren takaslar gösteriliyor.{' '}
          <button className="btn btn-sm btn-link p-0 align-baseline" onClick={() => setWants((m) => ({ ...m, [leagueId]: [] }))}>Seçimi kaldır</button>
        </div>
      )}
      {busy && <div className="text-secondary small mb-2">Hesaplanıyor…</div>}
      {result && result.items.length === 0 && !busy && (
        <Alert kind="info">Bu ayarlarla öneri yok. Değer dengesini artırmayı, rakip ya da takas tipi filtresini kaldırmayı, takaslamak istediğin oyunculara başkalarını eklemeyi veya öncelikleri değiştirmeyi dene.</Alert>
      )}
      {hidden.length > 0 && (
        <div className="small text-secondary mb-2 d-flex align-items-center gap-2 flex-wrap">
          <span>✕ {hidden.length} öneri kapatıldı{result && result.hiddenCount > 0 ? ` (bu ayarlarla ${result.hiddenCount} tanesi listede olacaktı)` : ''}.</span>
          <button className="btn btn-sm btn-link p-0" onClick={unhideAll}>Hepsini geri getir</button>
        </div>
      )}
      <div className="row g-3">
        {/* Yeni hesap gelene kadar kapatılan kart hemen gizlenir */}
        {result?.items.filter((s) => !hidden.includes(s.key)).map((s) => (
          <div key={`${s.opponent}|${s.key}`} className="col-xxl-6">
            <SuggestionCard s={s} cats={cats} weights={weights} mode={input.mode} onHide={() => hideTrade(s.key)} wanted={input.want}
              onOpen={() => loadTrade([...s.get, ...s.myAdds].map((p) => p.PLAYER_ID), s.give.map((p) => p.PLAYER_ID), team, s.opponent)} />
          </div>
        ))}
      </div>
      {result && result.items.length > 0 && (
        <div className="small text-secondary mt-2">{result.evaluated.toLocaleString('tr-TR')} aday takas değerlendirildi.</div>
      )}
    </>
  )
}

function PlayerLine({ p, note, value }: { p: Player; note?: string; value?: number }) {
  const { openPlayer } = useAppState()
  return (
    <div className="d-flex align-items-center gap-2 small mb-1">
      <PlayerPhoto id={p.PLAYER_ID} name={p.PLAYER_NAME} size={24} />
      <button className="btn btn-link p-0 text-body fw-bold text-decoration-none text-start" onClick={() => openPlayer(p.PLAYER_ID)}>
        {p.PLAYER_NAME}
      </button>
      <span className="text-secondary text-nowrap">{p.TEAM_ABBREVIATION} ~ {p.POSITION}</span>
      <InjuryBadge player={p} />
      {value !== undefined && <span className="badge rounded-pill border text-body-secondary" title="Takas değeri: ligin kategorilerinde Z toplamı">{value.toFixed(1)}</span>}
      {note && <span className="badge text-bg-secondary">{note}</span>}
    </div>
  )
}

function SuggestionCard({ s, cats, weights, mode, onOpen, onHide, wanted }: {
  s: Suggestion; cats: Cat[]; weights: Weights; mode: SuggestMode; onOpen: () => void; onHide: () => void; wanted: number[]
}) {
  const label = acceptLabel(s.acceptProb)
  const acceptCls = label === 'Yüksek' ? 'text-bg-success' : label === 'Orta' ? 'text-bg-warning' : 'text-bg-danger'
  return (
    <div className="card fp-card h-100">
      <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
        <span>↔ <strong>{s.opponent}</strong> <span className="text-secondary small">({s.give.length} ver · {s.get.length} al)</span></span>
        <span className="d-flex gap-1 flex-wrap">
          <span className="fp-win small" title="Senin puanın: kategori ortalamalarındaki değişim, takımlar arası tipik farka göre (öncelikli ×2, punt sayılmaz)">Sen {fmtGain(s.gainMe)} puan</span>
          <span className="badge text-bg-info" title="Rakip için: değer farkı (aldığı − verdiği paket değeri; kabulü asıl bu belirler) · kendi kategori ortalamalarındaki puanı">
            Rakip: değer {fmtGain(s.valueDelta)} · {fmtGain(s.gainOpp)} puan
          </span>
          <span className={`badge ${acceptCls}`} title="Tahmini kabul ihtimali: asıl rakibin değer farkından, biraz da kategori puanından">
            Kabul: {label} (%{Math.round(s.acceptProb * 100)})
          </span>
          <button type="button" className="btn-close ms-1" style={{ fontSize: '0.7rem' }} onClick={onHide}
            title="Bu öneriyi kapat: listeden çıkar, yerine başka öneri gelir" aria-label="Öneriyi kapat" />
        </span>
      </div>
      <div className="card-body">
        <div className="row">
          <div className="col-sm-6">
            <div className="text-danger small fw-bold mb-1">Ver <span className="text-secondary fw-normal" title="Paket değeri: serbest oyuncu seviyesinin üstü, yıldız ağırlıklı">(değer {s.valueGive.toFixed(1)})</span></div>
            {s.give.map((p) => <PlayerLine key={p.PLAYER_ID} p={p} value={s.playerValues[p.PLAYER_ID]} note={wanted.includes(p.PLAYER_ID) ? '🎯 takaslamak istediğin' : undefined} />)}
          </div>
          <div className="col-sm-6">
            <div className="text-success small fw-bold mb-1">Al <span className="text-secondary fw-normal" title="Paket değeri: serbest oyuncu seviyesinin üstü, yıldız ağırlıklı">(değer {s.valueGet.toFixed(1)})</span></div>
            {s.get.map((p) => <PlayerLine key={p.PLAYER_ID} p={p} value={s.playerValues[p.PLAYER_ID]} />)}
          </div>
        </div>
        {(s.myDrops.length + s.myAdds.length + s.oppDrops.length + s.oppAdds.length) > 0 && (
          <div className="border-top pt-2 mt-1">
            {s.myAdds.map((p) => <PlayerLine key={p.PLAYER_ID} p={p} note="sen serbest oyuncu olarak eklersin" />)}
            {s.myDrops.map((p) => <PlayerLine key={p.PLAYER_ID} p={p} note="sen bırakırsın" />)}
            {s.oppAdds.map((p) => <PlayerLine key={p.PLAYER_ID} p={p} note="rakip serbest oyuncu olarak ekler" />)}
            {s.oppDrops.map((p) => <PlayerLine key={p.PLAYER_ID} p={p} note="rakip bırakır" />)}
          </div>
        )}
        <PlayerAverages s={s} cats={cats} mode={mode} />
        <MobileChanges s={s} cats={cats} weights={weights} mode={mode} />
        <div className="table-responsive d-none d-lg-block mt-2">
        <div className="small text-secondary mb-1">Takımının kategori değerleri: takastan önce → sonra</div>
        <table className="table table-sm small text-center mb-0">
          <thead>
            <tr><th className="text-start">Kat.</th><th>Önce</th><th>Sonra</th><th>Fark</th><th>Lig sırası</th><th title="Ortalama değişimi / ligdeki takımlar arası tipik fark × öncelik (öncelikli 2, normal 1, punt 0)">Puan</th></tr>
          </thead>
          <tbody>
            {cats.map((c) => {
              const ch = s.changesMe[c]
              if (!ch) return null
              const w = weights[c] ?? 1
              const off = w === 0
              const up = ch.rankAfter < ch.rankBefore, down = ch.rankAfter > ch.rankBefore
              const pts = ch.score
              return (
                <tr key={c} className={off ? 'opacity-50' : ''}>
                  <td className="text-start fw-bold" title={off ? 'Punt: hesaba katılmıyor' : CAT_TITLE[c]}>{w > 1 ? '★ ' : ''}{CAT_LABEL[c]}{off ? ' (punt)' : ''}</td>
                  <td>{fmtCat(ch.before, c, mode)}</td>
                  <td>{fmtCat(ch.after, c, mode)}</td>
                  <td>{fmtDiff(ch, c, mode)}</td>
                  <td className={up ? 'text-success fw-bold' : down ? 'text-danger' : 'text-secondary'}>
                    {ch.rankBefore}. → {ch.rankAfter}.{up ? ' ▲' : down ? ' ▼' : ''}
                  </td>
                  <td className={pts >= 0.05 ? 'text-success fw-bold' : pts <= -0.05 ? 'text-danger' : 'text-secondary'}>{off ? '–' : fmtGain(pts)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
        <OpponentGains s={s} cats={cats} />
        {s.why.length > 0 && (
          <div className="small text-secondary mt-2">
            Neden? En çok <strong className="text-body">{s.why.map((c) => CAT_LABEL[c]).join(' ve ')}</strong> ortalaması iyileşiyor.
          </div>
        )}
      </div>
      <div className="card-footer text-end">
        <button className="btn btn-sm btn-accent" onClick={onOpen}>⚖️ Takas Analizörü'nde aç</button>
      </div>
    </div>
  )
}

/** Kapatılan öneri listesinin üst sınırı (lig başına; eskiler unutulur) */
const MAX_HIDDEN = 300

const MODE_NOTE: Record<SuggestMode, string> = { avg: 'maç başı', l15: 'son 15 gün, maç başı', ros: 'kalan sezon toplamı (tahmin)' }

/**
 * Takastaki oyuncuların kategori değerleri (seçili görünümde): verdiklerim (+ bıraktığım), aldıklarım (+ eklediğim serbest oyuncu),
 * paket toplamları ve fark. Masaüstünde tablo, telefonda oyuncu başına ısı şeridi (sadece fark satırı renkli).
 */
function PlayerAverages({ s, cats, mode }: { s: Suggestion; cats: Cat[]; mode: SuggestMode }) {
  const t = tradeAverages(s, cats, mode)
  const diffText = (c: Cat) => {
    const d = t.diff[c]
    if (d === null || d === undefined) return '-'
    const sign = d > 0 ? '+' : d < 0 ? '−' : ''
    if (isPct(c)) return `${sign}${Math.abs(d * 100).toFixed(1)}`
    if (c === 'ATO') return `${sign}${Math.abs(d).toFixed(2)}`
    return `${sign}${fmtVal(Math.abs(d), mode)}`
  }
  const diffCls = (c: Cat) => (t.good[c] === true ? 'text-success fw-bold' : t.good[c] === false ? 'text-danger' : 'text-secondary')
  const playerRows = (rows: AvgRow[], side: 'out' | 'in') => rows.map((r) => (
    <tr key={`${side}${r.player.PLAYER_ID}`}>
      <td className="text-start text-truncate" style={{ maxWidth: 150 }} title={r.player.PLAYER_NAME}>
        <span className={side === 'out' ? 'text-danger' : 'text-success'}>{side === 'out' ? '−' : '+'}</span> {r.player.PLAYER_NAME}
        {r.note && <span className="text-secondary"> ({r.note})</span>}
      </td>
      {cats.map((c) => <td key={c}>{fmtCat(r.values[c] ?? null, c, mode)}</td>)}
    </tr>
  ))
  const totalRow = (label: string, v: CatValues) => (
    <tr className="fw-semibold">
      <td className="text-start">{label}</td>
      {cats.map((c) => <td key={c}>{fmtCat(v[c] ?? null, c, mode)}</td>)}
    </tr>
  )
  return (
    <div className="mt-2">
      <div className="small text-secondary mb-1">Oyuncuların ortalamaları ({MODE_NOTE[mode]})</div>
      <div className="table-responsive d-none d-lg-block">
        <table className="table table-sm small text-center mb-0 tabular">
          <thead>
            <tr><th className="text-start">Oyuncu</th>{cats.map((c) => <th key={c} title={CAT_TITLE[c]}>{CAT_LABEL[c]}</th>)}</tr>
          </thead>
          <tbody>
            {playerRows(t.out, 'out')}
            {t.out.length > 1 && totalRow('Giden toplam', t.outTotal)}
            {playerRows(t.in, 'in')}
            {t.in.length > 1 && totalRow('Gelen toplam', t.inTotal)}
            <tr>
              <td className="text-start fw-bold" title="Gelen − giden (oranlarda birleşik isabet/denemeden, yüzde puanı)">Fark</td>
              {cats.map((c) => <td key={c} className={diffCls(c)}>{diffText(c)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="d-lg-none d-flex flex-column gap-2">
        {[...t.out.map((r) => ['out', r] as const), ...t.in.map((r) => ['in', r] as const)].map(([side, r]) => (
          <div key={`${side}${r.player.PLAYER_ID}`}>
            <div className="small text-truncate mb-1">
              <span className={side === 'out' ? 'text-danger' : 'text-success'}>{side === 'out' ? '− Ver' : '+ Al'}</span>{' '}
              <span className="fw-semibold">{r.player.PLAYER_NAME}</span>{r.note && <span className="text-secondary"> ({r.note})</span>}
            </div>
            <HeatStrip labels={cats.map((c) => CAT_LABEL[c])}
              cells={cats.map((c) => ({ key: c, value: stripValue(r.values[c] ?? null, c), title: `${CAT_LABEL[c]}: ${fmtCat(r.values[c] ?? null, c, mode)}` }))} />
          </div>
        ))}
        <div>
          <div className="small fw-semibold mb-1">Fark (gelen − giden)</div>
          <HeatStrip labels={cats.map((c) => CAT_LABEL[c])} cells={cats.map((c) => ({
            key: c, value: diffText(c),
            cls: t.good[c] === true ? 'fp-heat-p1' : t.good[c] === false ? 'fp-heat-n1' : '',
          }))} />
        </div>
      </div>
    </div>
  )
}

/** Telefonda kategori tablosu yerine ısı şeridi: takas sonrası ortalama, altında lig sırası önce → sonra; ton sıra değişiminden */
function MobileChanges({ s, cats, weights, mode }: { s: Suggestion; cats: Cat[]; weights: Weights; mode: SuggestMode }) {
  const shown = cats.filter((c) => s.changesMe[c])
  return (
    <div className="d-lg-none mt-2">
      <div className="small text-secondary mb-1">Takas sonrası ortalama ve lig sırası (renk: puan)</div>
      <HeatStrip labels={shown.map((c) => `${(weights[c] ?? 1) > 1 ? '★' : ''}${CAT_LABEL[c]}`)} cells={shown.map((c) => {
        const ch = s.changesMe[c]!
        return {
          key: c,
          value: <>{stripValue(ch.after, c)}<span className="d-block opacity-75" style={{ fontSize: 9 }}>{ch.rankBefore}→{ch.rankAfter}</span></>,
          cls: scoreHeat(ch.score),
          dim: (weights[c] ?? 1) === 0,
          title: `${CAT_LABEL[c]}: ${fmtCat(ch.before, c, mode)} → ${fmtCat(ch.after, c, mode)} (${fmtDiff(ch, c, mode)}), puan ${fmtGain(ch.score)}, sıra ${ch.rankBefore}. → ${ch.rankAfter}.`,
        }
      })} />
    </div>
  )
}

/** Rakip için ne değişiyor: sırası değişen kategoriler (takası teklif ederken işe yarar) */
function OpponentGains({ s, cats }: { s: Suggestion; cats: Cat[] }) {
  const moved = cats.map((c) => [c, s.changesOpp[c]] as const).filter(([, ch]) => ch && ch.rankAfter !== ch.rankBefore)
  if (!moved.length) return null
  return (
    <div className="small mt-2">
      <span className="text-secondary">Rakip için ({s.opponent}): </span>
      {moved.map(([c, ch]) => {
        const up = ch!.rankAfter < ch!.rankBefore
        return (
          <span key={c} className={`me-2 text-nowrap ${up ? 'text-success' : 'text-danger'}`}>
            {CAT_LABEL[c]} {ch!.rankBefore}.→{ch!.rankAfter}.{up ? '▲' : '▼'}
          </span>
        )
      })}
    </div>
  )
}
