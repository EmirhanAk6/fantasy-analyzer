import { useEffect, useRef, useState } from 'react'

import type { Player } from '../api/types'
import { Alert, InjuryBadge, TrendBadge } from '../components/Badges'
import { ModeToggle } from '../components/Filters'
import { InclusionToggle } from '../components/Inclusion'
import { OpenPollButton } from '../components/OpenPollButton'
import { PlayerPhoto } from '../components/PlayerPhoto'
import { ShareButton } from '../components/ShareButton'
import { TradePlayers } from '../components/TradePlayers'
import { TradeImpact } from '../components/TradeImpact'
import {
  CAT_LABEL, countedOnly, countsForTeam, currentZ, fantasyTeams, FREE_AGENT, giveTarget, MODE_SHORT, teamRoster, tradeCategories,
} from '../lib/stats'
import { tradeCard } from '../lib/shareCard'
import { useAppState } from '../state'

type Side = 'A' | 'B'
/** Telefonda tek seferde bir bölüm görünür: alınanlar, verilenler, sonuç */
type Tab = Side | 'R'
const TABS: { id: Tab; label: string }[] = [{ id: 'A', label: 'Aldıkların' }, { id: 'B', label: 'Verdiklerin' }, { id: 'R', label: 'Sonuç' }]

/** Verilen oyuncunun gideceği takım */
function DestBadge({ team }: { team: string }) {
  return team
    ? <span className="fp-trade-dest" title={`Bu oyuncunun gideceği takım: ${team}`}>→ {team}</span>
    : <span className="fp-trade-dest text-warning-emphasis" title="Karşı takım seçilmedi">→ ?</span>
}

function RosterPanel({ side, players, team, picked, otherTeam, myTeamName }: {
  side: Side; players: Player[]; team: string; picked: Player[]; otherTeam: string; myTeamName: string | null
}) {
  const { giveTo, addToTrade, removeFromTrade, setTradeTeam, statMode: mode, punts, cats, inclusion } = useAppState()
  const roster = teamRoster(players, team, punts, mode, cats)
  const pickedIds = new Set(picked.map((p) => p.PLAYER_ID))
  // Oyuncu tablosundan eklenmiş, seçili takımda olmayan oyuncular
  const others = picked.filter((p) => p.FANTASY_TEAM !== team)
  // Takım değişince liste başa döner; seçili oyuncu aşağıda kalıyorsa (ör. takas önerisinden gelince) ona kaydırılır
  const list = useRef<HTMLDivElement>(null)
  const loaded = roster.length > 0
  useEffect(() => {
    const box = list.current
    if (!box) return
    const first = box.querySelector<HTMLElement>('.fp-trade-row.active')
    const below = first ? first.offsetTop + first.offsetHeight - box.clientHeight : 0
    box.scrollTop = Math.max(0, below)
  }, [team, loaded])

  const row = (p: Player, foreign = false) => {
    const on = pickedIds.has(p.PLAYER_ID)
    const counted = countsForTeam(p, inclusion)
    return (
      <label key={p.PLAYER_ID} className={`fp-trade-row ${on ? 'active' : ''}`}>
        <input type="checkbox" className="form-check-input m-0" checked={on} aria-label={p.PLAYER_NAME}
          onChange={() => (on ? removeFromTrade(side, p.PLAYER_ID) : addToTrade(side, p.PLAYER_ID))} />
        <PlayerPhoto id={p.PLAYER_ID} name={p.PLAYER_NAME} size={32} />
        <span className="fp-trade-who">
          <strong className="d-block text-truncate">{p.PLAYER_NAME}</strong>
          <span className="small text-secondary text-nowrap">
            {p.TEAM_ABBREVIATION} · {p.POSITION}
            <TrendBadge player={p} punts={punts} cats={cats} />
            <InjuryBadge player={p} />
          </span>
          {foreign && <span className="fp-trade-dest">{p.FANTASY_TEAM}</span>}
          {side === 'B' && on && <DestBadge team={giveTarget(p.PLAYER_ID, otherTeam, giveTo)} />}
        </span>
        {p.FANTASY_TEAM !== FREE_AGENT && <InclusionToggle player={p} />}
        <span className={`fp-trade-z tabular ${counted ? '' : 'text-secondary text-decoration-line-through'}`}
          title={counted ? undefined : 'Ortalamaya katılmıyor: takas karşılaştırmasına girmez'}>
          {currentZ(p, punts, mode, cats).toFixed(2)}
        </span>
      </label>
    )
  }

  return (
    <section className={`fp-card fp-trade-roster fp-trade-${side.toLowerCase()}`} aria-label={`Takım ${side}`}>
      <div className="p-3">
        <h2 className="fp-trade-side">
          <span className={side === 'A' ? 'text-success' : 'text-danger'}>Takım {side}</span>{' '}
          <span className="text-secondary fw-normal">({side === 'A' ? 'Senin Aldıkların' : 'Senin Verdiklerin'})</span>
        </h2>
        <select className="form-select fw-semibold" aria-label={`Takım ${side} seç`} value={team} onChange={(e) => setTradeTeam(side, e.target.value)}>
          <option value="">— Takım seç —</option>
          {fantasyTeams(players).map((t) => <option key={t} value={t}>{t}{t === myTeamName ? ' (Benim)' : ''}</option>)}
          <option value={FREE_AGENT}>Free Agent</option>
        </select>
      </div>
      {others.length > 0 && (
        <>
          <div className="px-3 pb-2 small text-secondary">Diğer takımlardan eklenenler</div>
          {others.map((p) => row(p, true))}
          {team && <div className="px-3 py-2 small text-secondary border-top">Seçili takımın kadrosu</div>}
        </>
      )}
      {!team && !others.length && <div className="px-3 pb-3 small text-secondary">Kadroyu görmek için takım seç.</div>}
      {team && !roster.length && <div className="px-3 pb-3 small text-secondary">Bu takımda eşleşen oyuncu yok.</div>}
      <div ref={list} className="fp-trade-scroll">{roster.map((p) => row(p))}</div>
    </section>
  )
}

/** Takas analizi sayfası (#takas-analizi): iki kadro, ortada canlı karşılaştırma, altta takas sonrası takım durumu. */
export function TradeView({ players, loading, error, myTeamName, leagueName }: {
  leagueName: string
  players: Player[]; loading: boolean; error: Error | null; myTeamName: string | null
}) {
  const { tradeA, tradeB, giveTo, tradeTeams, setTradeTeam, statMode: mode, punts, cats, inclusion } = useAppState()
  const [tab, setTab] = useState<Tab>(tradeA.length && tradeB.length ? 'R' : 'A')
  const byId = new Map(players.map((p) => [p.PLAYER_ID, p]))
  const pick = (ids: number[]) => ids.map((id) => byId.get(id)).filter((p): p is Player => !!p)
  const teamA = pick(tradeA)
  const teamB = pick(tradeB)

  const teams = fantasyTeams(players)
  const valid = (t: string) => t === FREE_AGENT || teams.includes(t)
  // Lig değişince seçim geçersiz kalabilir; B tarafı varsayılan olarak benim takımım
  const selA = valid(tradeTeams.A) ? tradeTeams.A : ''
  const selB = valid(tradeTeams.B) ? tradeTeams.B : myTeamName && teams.includes(myTeamName) ? myTeamName : ''
  useEffect(() => {
    if (selB && selB !== tradeTeams.B) setTradeTeam('B', selB)
  }, [selB, tradeTeams.B, setTradeTeam])

  if (error && !players.length) return <Alert>{error.message}</Alert>
  if (loading && !players.length) return <div className="text-secondary">Yükleniyor…</div>

  // Ortalamaya katılmayan (Σ ✗) oyuncular takas karşılaştırmasına da girmez (lig tablosuyla aynı seçimler)
  const countedA = countedOnly(teamA, inclusion)
  const countedB = countedOnly(teamB, inclusion)
  const total = (list: Player[]) => list.reduce((s, p) => s + currentZ(p, punts, mode, cats), 0)
  const zA = total(countedA)
  const zB = total(countedB)
  const diff = zA - zB
  const empty = !teamA.length && !teamB.length
  const tone = empty || Math.abs(diff) <= 0.005 ? '' : diff > 0 ? 'good' : 'bad'
  const verdict = empty ? 'Takasa oyuncu ekle' : tone === 'good' ? 'Takım A Kazanıyor!' : tone === 'bad' ? 'Takım B Kazanıyor!' : 'Tamamen Eşit Bir Takas'
  const diffText = `${diff > 0.005 ? '+' : ''}${(Math.abs(diff) <= 0.005 ? 0 : diff).toFixed(2)}`
  const injured = [...teamA.map((p) => ['A', p] as const), ...teamB.map((p) => ['B', p] as const)].filter(([, p]) => p.INJ_STATUS)

  const score = (picked: Player[], z: number) => {
    const out = picked.filter((p) => !countsForTeam(p, inclusion)).length
    return (
      <div className="fp-trade-score">
        <div className="fp-display">{z.toFixed(2)}</div>
        <div className="small text-secondary">
          {picked.length ? picked.map((p) => p.PLAYER_NAME).join(', ') : '0 oyuncu'}{out > 0 && <> · {out} katılmıyor (Σ ✗)</>}
        </div>
      </div>
    )
  }

  return (
    <div className="fp-trade" data-tab={tab}>
      <div className="fp-segment d-lg-none mb-3" role="group" aria-label="Bölüm">
        {TABS.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}{t.id === 'A' && teamA.length > 0 && ` (${teamA.length})`}{t.id === 'B' && teamB.length > 0 && ` (${teamB.length})`}
          </button>
        ))}
      </div>

      <div className="fp-trade-grid">
        <RosterPanel side="A" players={players} team={selA} picked={teamA} otherTeam={selA} myTeamName={myTeamName} />
        <section className="fp-card fp-trade-center fp-trade-r" aria-label="Karşılaştırma">
          <div className="fp-board fp-trade-board">
            <div className="fp-trade-scores">
              {score(teamA, zA)}
              <span className={`fp-trade-pill ${tone}`}>{diffText} Z</span>
              {score(teamB, zB)}
            </div>
            <div className="fw-bold" aria-live="polite">{verdict}</div>
            {punts.length > 0 && <div className="small text-secondary">Punt, Z'ye katılmıyor: {punts.map((c) => CAT_LABEL[c]).join(', ')}</div>}
          </div>
          {empty ? (
            <p className="text-secondary text-center p-4 mb-0">
              İki tarafta takım seçip oyuncuları işaretle ya da oyuncu tablosundaki A / B düğmelerini kullan.
            </p>
          ) : (
            <table className="table fp-trade-table text-center align-middle mb-0">
              <thead>
                <tr><th scope="col">Takım A</th><th scope="col">Kategori</th><th scope="col">Takım B</th><th scope="col">Fark (A − B)</th></tr>
              </thead>
              <tbody>
                {tradeCategories(countedA, countedB, mode, cats).map((r) => (
                  <tr key={r.label}>
                    <td className={r.good === true ? 'win' : ''}>{r.a}{r.subA && <small>{r.subA}</small>}</td>
                    <th scope="row">{r.label}</th>
                    <td className={r.good === false ? 'win' : ''}>{r.b}{r.subB && <small>{r.subB}</small>}</td>
                    <td className={r.good === null ? 'text-secondary' : r.good ? 'text-success' : 'text-danger'}>{r.diff}</td>
                  </tr>
                ))}
              </tbody>
              <caption className="small text-center pb-2">{MODE_SHORT[mode]}</caption>
            </table>
          )}
        </section>
        <RosterPanel side="B" players={players} team={selB} picked={teamB} otherTeam={selA} myTeamName={myTeamName} />
      </div>

      <div className="fp-trade-r">
        {!empty && <TradePlayers got={teamA} gave={teamB} />}
        {teamA.length > 0 && teamB.length > 0 && (
          <ShareButton className="mt-3 me-3" model={tradeCard({
            league: leagueName, receiverA: selB, fromA: teamA, fromB: teamB,
            destOf: (p) => { const t = giveTarget(p.PLAYER_ID, selA, giveTo); return t === FREE_AGENT ? 'Serbest oyuncu' : t },
            counts: (p) => countsForTeam(p, inclusion), mode, modeText: MODE_SHORT[mode], cats,
          })} />
        )}
        {!empty && <OpenPollButton players={players} teamA={selA} teamB={selB} gaveA={teamA} gaveB={teamB} />}

        {injured.length > 0 && (
          <div className="alert alert-warning mt-3 mb-0 small">
            <strong>Takasta sakat oyuncu var:</strong>
            <ul className="mb-1">
              {injured.map(([s, p]) => (
                <li key={`${s}${p.PLAYER_ID}`}>
                  Takım {s}: <strong>{p.PLAYER_NAME}</strong> – {p.INJ_STATUS}
                  {p.INJ_TYPE ? ` (${p.INJ_TYPE})` : ''}{p.INJ_RETURN ? `, dönüş ${p.INJ_RETURN}` : ''}
                  {p.GP_MISSED_INJ ? `, ~${p.GP_MISSED_INJ} maç kaçıracak` : ''}
                </li>
              ))}
            </ul>
            {mode !== 'ros' && <>Sakatlığın etkisini görmek için <strong>Kalan Sezon (Tahmin)</strong> görünümüne geç; kaçırılacak maçlar orada düşülüyor.</>}
          </div>
        )}

        {!empty && (
          <TradeImpact players={players} receive={tradeA} give={tradeB} myTeam={selB} otherTeam={selA} giveTo={giveTo}
            myTeamName={myTeamName} punts={punts} mode={mode} />
        )}
      </div>

      <div className="fp-trade-bar d-lg-none">
        <div className="flex-grow-1">
          <strong>{verdict}</strong>
          <div className="small text-secondary tabular">Z-Skor · {zA.toFixed(2)} / {zB.toFixed(2)}</div>
        </div>
        <span className="fp-display tabular">{diffText}</span>
        {tab !== 'R' && <button type="button" className="btn btn-accent" onClick={() => { setTab('R'); window.scrollTo(0, 0) }}>Sonucu gör</button>}
      </div>
    </div>
  )
}

export function TradeHeader() {
  return (
    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <h1 className="fp-page-title mb-0">Takas Analizi</h1>
      <ModeToggle />
    </div>
  )
}
