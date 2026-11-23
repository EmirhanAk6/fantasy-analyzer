import { useEffect, useMemo, useState } from 'react'

import type { Cat, Player, PlayerList } from '../api/types'
import { Alert, InjuryBadge } from '../components/Badges'
import { PlayerPhoto } from '../components/PlayerPhoto'
import { CAT_LABEL, CAT_TITLE, fantasyTeams } from '../lib/stats'
import { useStoredState } from '../lib/storage'
import {
  acceptLabel, DEFAULT_TOLERANCE, MAX_WEIGHT, SUGGEST_MODES, suggestTrades, type SuggestMode, type Suggestion, type Weights,
} from '../lib/tradeSuggest'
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

const fmtGain = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`

export function TradeSuggestView({ data, loading, error, myTeamName }: {
  data?: PlayerList; loading: boolean; error: Error | null; myTeamName: string | null
}) {
  const { leagueId, cats, inclusion, loadTrade } = useAppState()
  const players: Player[] = useMemo(() => data?.items ?? [], [data])
  const teams = useMemo(() => fantasyTeams(players), [players])

  // Seçimler tarayıcıda hatırlanır (lig başına; ağırlıklar lig + takım başına)
  const [savedTeam, setSavedTeam] = useStoredState<Record<string, string>>('fp.suggestTeam', {})
  const [mode, setMode] = useStoredState<SuggestMode>('fp.suggestMode', 'ros')
  const [tolerance, setTolerance] = useStoredState('fp.suggestTolerance', DEFAULT_TOLERANCE)
  const [savedWeights, setSavedWeights] = useStoredState<Record<string, Weights>>('fp.suggestWeights', {})
  const [untouchables, setUntouchables] = useStoredState<Record<string, number[]>>('fp.untouchable', {})
  const [opponents, setOpponents] = useStoredState<Record<string, string>>('fp.suggestOpp', {})
  const [showUntouchable, setShowUntouchable] = useState(false)

  const team = teams.includes(savedTeam[leagueId]) ? savedTeam[leagueId]
    : myTeamName && teams.includes(myTeamName) ? myTeamName : teams[0] ?? ''
  const wKey = `${leagueId}|${team}`
  const userWeights = savedWeights[wKey]
  const untouchable = untouchables[leagueId] ?? []
  const opponent = teams.includes(opponents[leagueId]) && opponents[leagueId] !== team ? opponents[leagueId] : ''

  const current = { userWeights, tolerance, untouchable, opponent, mode, team }
  const currentKey = JSON.stringify(current)
  // Anahtar değişmedikçe aynı nesne: hesap sadece ayarlar gerçekten değişince yeniden yapılır
  const stable = useMemo(() => current, [currentKey])
  const input = useDebounced(stable)
  const result = useMemo(() => {
    if (!input.team || teams.length < 2) return null
    return suggestTrades(players, input.team, {
      mode: input.mode, cats, inclusion, weights: input.userWeights, tolerance: input.tolerance,
      untouchable: input.untouchable, opponent: input.opponent, limit: 20,
    })
  }, [players, teams.length, cats, inclusion, input])
  const busy = input !== stable

  if (loading && !data) return <div className="text-secondary">Yükleniyor…</div>
  if (error) return <Alert>{error.message}</Alert>
  if (teams.length < 2) return <Alert kind="info">Bu ligde takas önerisi için en az iki fantazi takımı gerekli.</Alert>

  const auto = result?.needs.weights ?? {}
  const weights: Weights = { ...auto, ...(userWeights ?? {}) }
  const setWeight = (c: Cat, v: number) => setSavedWeights((m) => ({ ...m, [wKey]: { ...weights, [c]: v } }))
  const togglePunt = (c: Cat) => setWeight(c, (weights[c] ?? 1) > 0 ? 0 : Math.max(auto[c] || 0, 1))
  const resetWeights = () => setSavedWeights((m) => {
    const next = { ...m }
    delete next[wKey]
    return next
  })
  const myRoster = players.filter((p) => p.FANTASY_TEAM === team).sort((a, b) => b.TOTAL_Z - a.TOTAL_Z)
  const toggleUntouchable = (id: number) => setUntouchables((m) => {
    const list = m[leagueId] ?? []
    return { ...m, [leagueId]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] }
  })

  return (
    <>
      <div className="card bg-secondary bg-opacity-25 border-secondary text-white mb-3">
        <div className="card-body">
          <div className="row g-3 align-items-end">
            <div className="col-md-4">
              <label className="form-label small text-secondary mb-1" htmlFor="sgTeam">Takım</label>
              <select id="sgTeam" className="form-select form-select-sm bg-dark text-white" value={team}
                onChange={(e) => setSavedTeam((m) => ({ ...m, [leagueId]: e.target.value }))}>
                {teams.map((t) => <option key={t} value={t}>{t}{t === myTeamName ? ' (Benim)' : ''}</option>)}
              </select>
            </div>
            <div className="col-md-4">
              <label className="form-label small text-secondary mb-1" htmlFor="sgOpp">Rakip</label>
              <select id="sgOpp" className="form-select form-select-sm bg-dark text-white" value={opponent}
                onChange={(e) => setOpponents((m) => ({ ...m, [leagueId]: e.target.value }))}>
                <option value="">Tüm takımlar</option>
                {teams.filter((t) => t !== team).map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="col-md-4">
              <div className="small text-secondary mb-1">İstatistik</div>
              <div className="btn-group btn-group-sm flex-wrap" role="group" aria-label="Öneri görünümü">
                {SUGGEST_MODES.map((m) => (
                  <button key={m.id} className={`btn btn-outline-info ${mode === m.id ? 'active' : ''}`} onClick={() => setMode(m.id)}>
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="d-flex justify-content-between align-items-center mt-3 mb-2">
            <strong>Kategori öncelikleri</strong>
            <button className="btn btn-sm btn-outline-light" onClick={resetWeights} disabled={!userWeights}
              title="Takımın kategori sıralamasından hesaplanan ağırlıklara dön">Otomatiğe dön</button>
          </div>
          <div className="row g-2">
            {cats.map((c) => {
              const w = weights[c] ?? 1
              const punted = w === 0
              const rank = result?.needs.ranks[c]
              return (
                <div key={c} className="col-6 col-md-4 col-xl-2">
                  <div className="border border-secondary rounded p-2 h-100">
                    <div className="d-flex justify-content-between align-items-center small">
                      <span className="fw-bold" title={CAT_TITLE[c]}>{CAT_LABEL[c]}</span>
                      {rank !== undefined && <span className="text-secondary" title="Ligdeki sıra (takas öncesi)">#{rank}</span>}
                      <button className={`btn btn-sm py-0 px-1 btn-outline-danger ${punted ? 'active' : ''}`} onClick={() => togglePunt(c)}
                        title="Punt: bu kategori hesaba katılmaz">Punt</button>
                    </div>
                    <input type="range" className="form-range" min={0} max={MAX_WEIGHT} step={0.1} value={w}
                      aria-label={`${CAT_LABEL[c]} ağırlığı`} onChange={(e) => setWeight(c, Number(e.target.value))} />
                    <div className="d-flex justify-content-between small">
                      <span className={punted ? 'text-danger' : ''}>{punted ? 'punt' : `× ${w.toFixed(1)}`}</span>
                      <span className="text-secondary" title="Otomatik öneri">oto {(auto[c] ?? 1).toFixed(1)}</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="row g-3 mt-1 align-items-center">
            <div className="col-md-6">
              <label className="form-label small mb-0" htmlFor="sgTol">
                Karşı taraf en fazla <strong>{tolerance.toFixed(1)}</strong> kaybedebilir (ağırlıklı takım z)
              </label>
              <input id="sgTol" type="range" className="form-range" min={0} max={2} step={0.1} value={tolerance}
                onChange={(e) => setTolerance(Number(e.target.value))} />
            </div>
            <div className="col-md-6 text-md-end">
              <button className="btn btn-sm btn-outline-warning" onClick={() => setShowUntouchable((v) => !v)}>
                🔒 Dokunulmaz oyuncular ({untouchable.filter((id) => myRoster.some((p) => p.PLAYER_ID === id)).length})
              </button>
            </div>
          </div>
          {showUntouchable && (
            <div className="d-flex flex-wrap gap-2 mt-2">
              {myRoster.map((p) => (
                <label key={p.PLAYER_ID} className={`btn btn-sm ${untouchable.includes(p.PLAYER_ID) ? 'btn-warning' : 'btn-outline-secondary text-white'}`}>
                  <input type="checkbox" className="d-none" checked={untouchable.includes(p.PLAYER_ID)} onChange={() => toggleUntouchable(p.PLAYER_ID)} />
                  {untouchable.includes(p.PLAYER_ID) ? '🔒 ' : ''}{p.PLAYER_NAME}
                </label>
              ))}
            </div>
          )}
          <div className="small text-secondary mt-2">
            Kazanç: takas sonrası takımın her kategorideki lig içi z değişimi × ağırlık. Karşı takımın kazancı kendi kategori sıralamasından
            hesaplanan ağırlıklarla. 2-1 takaslarda kadrosu artan takım en zayıf oyuncusunu bırakır, azalan en iyi uygun serbest oyuncuyu ekler.
            Takas sonrası iki kadro da standart slotları (PG, SG, G, SF, PF, F, C, C, Util ×2) doldurabilmeli. Ortalamaya katılmayan (Σ ✗)
            oyuncular değer taşımaz.
          </div>
        </div>
      </div>

      {busy && <div className="text-secondary small mb-2">Hesaplanıyor…</div>}
      {result && result.items.length === 0 && !busy && (
        <Alert kind="info">Bu ayarlarla öneri yok. Toleransı artırmayı, rakip filtresini kaldırmayı ya da ağırlıkları değiştirmeyi dene.</Alert>
      )}
      <div className="row g-3">
        {result?.items.map((s) => (
          <div key={`${s.opponent}|${s.key}`} className="col-lg-6">
            <SuggestionCard s={s} cats={cats} weights={weights}
              onOpen={() => loadTrade([...s.get, ...(s.myAdd ? [s.myAdd] : [])].map((p) => p.PLAYER_ID), s.give.map((p) => p.PLAYER_ID), team, s.opponent)} />
          </div>
        ))}
      </div>
      {result && result.items.length > 0 && (
        <div className="small text-secondary mt-2">{result.evaluated.toLocaleString('tr-TR')} aday takas değerlendirildi.</div>
      )}
    </>
  )
}

function PlayerLine({ p, note }: { p: Player; note?: string }) {
  const { openPlayer } = useAppState()
  return (
    <div className="d-flex align-items-center gap-2 small mb-1">
      <PlayerPhoto id={p.PLAYER_ID} name={p.PLAYER_NAME} size={24} />
      <button className="btn btn-link p-0 text-white fw-bold text-decoration-none text-start" onClick={() => openPlayer(p.PLAYER_ID)}>
        {p.PLAYER_NAME}
      </button>
      <span className="text-secondary text-nowrap">{p.TEAM_ABBREVIATION} ~ {p.POSITION}</span>
      <InjuryBadge player={p} />
      {note && <span className="badge text-bg-secondary">{note}</span>}
    </div>
  )
}

function SuggestionCard({ s, cats, weights, onOpen }: { s: Suggestion; cats: Cat[]; weights: Weights; onOpen: () => void }) {
  const label = acceptLabel(s.acceptProb)
  const acceptCls = label === 'Yüksek' ? 'text-bg-success' : label === 'Orta' ? 'text-bg-warning' : 'text-bg-danger'
  return (
    <div className="card bg-dark border-secondary text-white h-100">
      <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
        <span>↔ <strong>{s.opponent}</strong> <span className="text-secondary small">({s.give.length}-{s.get.length})</span></span>
        <span className="d-flex gap-1 flex-wrap">
          <span className="badge text-bg-success" title="Senin kazancın (ağırlıklı takım z)">Sen {fmtGain(s.gainMe)}</span>
          <span className={`badge ${s.gainOpp >= 0 ? 'text-bg-info' : 'text-bg-secondary'}`} title="Rakibin kazancı (kendi ihtiyacına göre)">
            Rakip {fmtGain(s.gainOpp)}
          </span>
          <span className={`badge ${acceptCls}`} title="Tahmini kabul ihtimali (rakibin kazancından)">
            Kabul: {label} (%{Math.round(s.acceptProb * 100)})
          </span>
        </span>
      </div>
      <div className="card-body">
        <div className="row">
          <div className="col-sm-6">
            <div className="text-danger small fw-bold mb-1">Ver</div>
            {s.give.map((p) => <PlayerLine key={p.PLAYER_ID} p={p} />)}
          </div>
          <div className="col-sm-6">
            <div className="text-success small fw-bold mb-1">Al</div>
            {s.get.map((p) => <PlayerLine key={p.PLAYER_ID} p={p} />)}
          </div>
        </div>
        {(s.myDrop || s.myAdd || s.oppDrop || s.oppAdd) && (
          <div className="border-top border-secondary pt-2 mt-1">
            {s.myAdd && <PlayerLine p={s.myAdd} note="sen serbest oyuncu olarak eklersin" />}
            {s.myDrop && <PlayerLine p={s.myDrop} note="sen bırakırsın" />}
            {s.oppAdd && <PlayerLine p={s.oppAdd} note="rakip serbest oyuncu olarak ekler" />}
            {s.oppDrop && <PlayerLine p={s.oppDrop} note="rakip bırakır" />}
          </div>
        )}
        <div className="d-flex flex-wrap gap-1 mt-2">
          {cats.map((c) => {
            const d = s.deltaMe[c] ?? 0
            const off = (weights[c] ?? 1) === 0
            const cls = off ? 'text-bg-secondary opacity-50' : d > 0.05 ? 'text-bg-success' : d < -0.05 ? 'text-bg-danger' : 'text-bg-secondary'
            return (
              <span key={c} className={`badge ${cls}`} title={`${CAT_LABEL[c]}: takım z değişimi${off ? ' (punt)' : ''}`}>
                {CAT_LABEL[c]} {fmtGain(d)}
              </span>
            )
          })}
        </div>
        {s.why.length > 0 && (
          <div className="small text-secondary mt-2">
            Neden? <strong className="text-white">{s.why.map((c) => CAT_LABEL[c]).join(' ve ')}</strong> güçleniyor
            {s.gainOpp > 0 ? '; rakip de kendi ihtiyacına göre kazanıyor.' : '.'}
          </div>
        )}
      </div>
      <div className="card-footer text-end">
        <button className="btn btn-sm btn-warning" onClick={onOpen}>⚖️ Takas Analizörü'nde aç</button>
      </div>
    </div>
  )
}
