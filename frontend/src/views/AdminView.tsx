import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { cancelPoll, checkPoll, saveManager, saveVoteRule, useAdminPolls, useManagers, useVoteRule } from '../api/hooks'
import type { Manager, PollCheck, PollTurnout, RuleTier } from '../api/types'
import { Alert } from '../components/Badges'
import { PollStatusBadge } from '../components/PollCard'
import { useStoredState } from '../lib/storage'
import {
  checkText, inviteMessage, personalLink, pollAnnouncement, turnoutName, turnoutSplit, RULE_MAX_TIERS, ruleError, ruleRanges, sortRule, timeLeft,
} from '../lib/vote'

/** Yöneticinin ürettiği linkler bu tarayıcıda saklanır (sunucu sadece özetini tutar, linki bir daha veremez). */
export type StoredLinks = Record<string, Record<string, string>>  // lig → takım → anahtar

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}

function CopyButton({ text, label = 'Kopyala' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button className="btn btn-sm btn-outline-secondary text-nowrap" onClick={async () => { if (await copy(text)) { setDone(true); setTimeout(() => setDone(false), 1500) } }}>
      {done ? '✓ Kopyalandı' : label}
    </button>
  )
}

function ManagerRow({ m, leagueId, adminKey, token, onToken }: {
  m: Manager; leagueId: string; adminKey: string; token: string | undefined; onToken: (t: string) => void
}) {
  const [name, setName] = useState(m.display_name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const qc = useQueryClient()
  const save = async (rotate: boolean, resetDevice = false) => {
    if (rotate && m.has_link && !confirm(`${m.team_name} için yeni link üretilsin mi? Eski link çalışmaz olur.`)) return
    if (resetDevice && !confirm(`${m.team_name} linkinin cihaz bağı kaldırılsın mı? Link açıldığı ilk cihaza yeniden bağlanır.`)) return
    setBusy(true); setError('')
    try {
      const r = await saveManager(adminKey, {
        league_id: leagueId, team_key: m.team_key, display_name: name.trim() || null, rotate, reset_device: resetDevice,
      })
      if (r.token) onToken(r.token)
      qc.invalidateQueries({ queryKey: ['managers', leagueId] })
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  const link = token ? personalLink(window.location.origin, window.location.pathname, leagueId, token) : ''
  return (
    <tr>
      <td className="text-nowrap">{m.team_name}</td>
      <td style={{ minWidth: 160 }}>
        <input className="form-control form-control-sm" value={name} maxLength={100} placeholder="Yöneticinin adı"
          onChange={(e) => setName(e.target.value)} onBlur={() => m.has_link && name !== (m.display_name ?? '') && save(false)} />
      </td>
      <td>
        {m.has_link ? <span className="badge text-bg-success">Link var</span> : <span className="badge text-bg-secondary">Link yok</span>}
        {m.has_link && (m.has_device
          ? <span className="badge text-bg-info ms-1" title={m.device_bound_at ? `Bağlandı: ${new Date(m.device_bound_at).toLocaleString('tr-TR')}` : ''}>📱 Cihaza bağlı</span>
          : <span className="badge text-bg-secondary ms-1" title="Link henüz açılmadı">Açılmadı</span>)}
        {m.has_link && !token && <div className="small text-secondary">Link bu tarayıcıda kayıtlı değil</div>}
      </td>
      <td className="text-nowrap">
        <div className="d-flex gap-1 flex-wrap">
          <button className="btn btn-sm btn-outline-warning" disabled={busy} onClick={() => save(true)}>{m.has_link ? 'Yenile' : 'Link oluştur'}</button>
          {m.has_device && <button className="btn btn-sm btn-outline-info" disabled={busy} onClick={() => save(false, true)}>Cihazı sıfırla</button>}
          {link && <CopyButton text={inviteMessage(name.trim() || null, m.team_name, link)} label="Mesajı kopyala" />}
          {link && <CopyButton text={link} label="Linki kopyala" />}
        </div>
        {error && <div className="text-danger small">{error}</div>}
      </td>
    </tr>
  )
}

/** Kademeli geçme kuralı: kullanılan oy sayısına göre gereken onay. Sadece yeni açılan oylamaları etkiler. */
function RuleEditor({ leagueId, adminKey, voters }: { leagueId: string; adminKey: string; voters: number }) {
  const q = useVoteRule(leagueId, adminKey)
  const [rows, setRows] = useState<RuleTier[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => { if (q.data) setRows(sortRule(q.data.rule)) }, [q.data])
  if (!q.data) return q.error ? <Alert>{q.error.message}</Alert> : <div className="text-secondary small mb-4">Yükleniyor…</div>

  const error = ruleError(rows)
  const dirty = JSON.stringify(sortRule(rows)) !== JSON.stringify(sortRule(q.data.rule))
  const set = (i: number, key: keyof RuleTier, v: string) =>
    setRows((r) => r.map((t, j) => (j === i ? { ...t, [key]: v === '' ? NaN : Number(v) } : t)))
  const save = async (rule: RuleTier[] | null) => {
    setBusy(true); setMsg(null)
    try {
      const r = await saveVoteRule(adminKey, leagueId, rule)
      setRows(sortRule(r.rule)); setMsg({ ok: true, text: 'Kaydedildi. Bundan sonra açılan oylamalarda geçerli.' })
      q.refetch()
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }) } finally { setBusy(false) }
  }
  return (
    <div className="mb-4" style={{ maxWidth: 560 }}>
      <h5>Geçme kuralı {q.data.is_default && <span className="badge text-bg-secondary align-middle ms-1">Varsayılan</span>}</h5>
      <p className="small text-secondary">
        Oylama bitince (herkes oy verince ya da 24 saat dolunca) <strong>kullanılan oy sayısına</strong> göre gereken onay.
        Kullanılan oy, satırdaki sayıya eşit ya da fazlaysa o satır geçerli (üstten alta). Açık oylamalar açıldıkları kuralla biter.
      </p>
      <table className="table table-sm align-middle mb-2">
        <thead><tr><th>Kullanılan oy en az</th><th>Gereken onay</th><th className="text-secondary fw-normal small">Aralık</th><th /></tr></thead>
        <tbody>
          {rows.map((t, i) => {
            const range = !error ? ruleRanges(rows, voters || undefined).find((r) => r.from === t.min_votes) : undefined
            return (
              <tr key={i}>
                <td><input type="number" min={0} className="form-control form-control-sm" style={{ width: 90 }}
                  value={Number.isNaN(t.min_votes) ? '' : t.min_votes} onChange={(e) => set(i, 'min_votes', e.target.value)} /></td>
                <td><input type="number" min={1} className="form-control form-control-sm" style={{ width: 90 }}
                  value={Number.isNaN(t.approvals) ? '' : t.approvals} onChange={(e) => set(i, 'approvals', e.target.value)} /></td>
                <td className="small text-secondary text-nowrap">
                  {range ? `${range.to === null ? `${range.from}+` : range.from === range.to ? range.from : `${range.from}-${range.to}`} oy` : '—'}
                </td>
                <td className="text-end">
                  <button className="btn btn-sm btn-outline-secondary" disabled={rows.length <= 1} title="Satırı sil"
                    onClick={() => setRows((r) => r.filter((_, j) => j !== i))}>✕</button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {error && <div className="text-danger small mb-2">{error}</div>}
      <div className="d-flex flex-wrap gap-2">
        <button className="btn btn-sm btn-outline-secondary" disabled={rows.length >= RULE_MAX_TIERS}
          onClick={() => setRows((r) => [...r, { min_votes: NaN, approvals: NaN }])}>+ Kademe</button>
        <button className="btn btn-sm btn-accent" disabled={busy || !!error || !dirty} onClick={() => save(sortRule(rows))}>Kaydet</button>
        {!q.data.is_default && (
          <button className="btn btn-sm btn-outline-warning" disabled={busy}
            onClick={() => confirm('Varsayılan kurala (9+ oy → 4, 6-8 → 3, 0-5 → 2) dönülsün mü?') && save(null)}>Varsayılana dön</button>
        )}
        {dirty && <button className="btn btn-sm btn-link" onClick={() => setRows(sortRule(q.data!.rule))}>Vazgeç</button>}
      </div>
      {msg && <div className={`small mt-2 ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</div>}
    </div>
  )
}

/** Oylama yönetimi: yönetici anahtarı, kişisel linkler ve oylamalar. Oylamayı Takas Analizi sayfasından açarsın. */
export function AdminView({ leagueId }: { leagueId: string }) {
  const [adminKey, setAdminKey] = useStoredState('fp.adminKey', '')
  const [draft, setDraft] = useState('')
  const [links, setLinks] = useStoredState<StoredLinks>('fp.voteLinks', {})
  const managers = useManagers(leagueId, adminKey)
  const polls = useAdminPolls(leagueId, adminKey)
  const qc = useQueryClient()

  if (!adminKey) {
    return (
      <div style={{ maxWidth: 480 }}>
        <h4>🔑 Oylama yönetimi</h4>
        <p className="text-secondary small">Render'daki <code>ADMIN_KEY</code> değerini gir. Bu tarayıcıda saklanır.</p>
        <form className="d-flex gap-2" onSubmit={(e) => { e.preventDefault(); setAdminKey(draft.trim()) }}>
          <input type="password" className="form-control" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Yönetici anahtarı" />
          <button className="btn btn-accent" type="submit">Giriş</button>
        </form>
      </div>
    )
  }
  const authError = managers.error ?? polls.error
  const leagueLinks = links[leagueId] ?? {}
  const setToken = (team: string, t: string) => setLinks((all) => ({ ...all, [leagueId]: { ...(all[leagueId] ?? {}), [team]: t } }))

  return (
    <div style={{ maxWidth: 1100 }}>
      <div className="d-flex justify-content-between align-items-center mb-3">
        <h4 className="mb-0">🔑 Oylama yönetimi</h4>
        <button className="btn btn-sm btn-outline-secondary" onClick={() => setAdminKey('')}>Çıkış</button>
      </div>
      {authError && <Alert>{authError.message}</Alert>}

      <RuleEditor leagueId={leagueId} adminKey={adminKey} voters={Math.max(0, (managers.data?.length ?? 0) - 2)} />

      <h5>Kişisel linkler</h5>
      <p className="small text-secondary">
        Her yöneticiye linkini Yahoo Messenger'dan <strong>özel mesajla</strong> bir kez gönder (lig sohbetine atma: link sahibinin adına oy verilir).
        Linkler kalıcıdır; yeni oylamalarda tekrar göndermene gerek yok. Sızan linki <strong>Yenile</strong> ile geçersiz kıl.
      </p>
      <p className="small text-secondary">
        🔒 Link <strong>ilk açıldığı cihaza bağlanır</strong>, başka cihazda çalışmaz; bir cihazdan da sadece bir takımın linki kullanılabilir.
        Bu yüzden başkalarının linkini kendin açma. Telefonunu değiştiren ya da tarayıcı verisini silen için <strong>Cihazı sıfırla</strong>.
        Aynı ağdan gelen oylar oylama bitince sonuçta “⚠ aynı ağ” diye işaretlenir.
      </p>
      <div className="table-responsive mb-4">
        <table className="table table-sm align-middle">
          <thead><tr><th>Takım</th><th>Görünen ad</th><th>Durum</th><th /></tr></thead>
          <tbody>
            {(managers.data ?? []).map((m) => (
              <ManagerRow key={m.team_key} m={m} leagueId={leagueId} adminKey={adminKey} token={leagueLinks[m.team_key]}
                onToken={(t) => setToken(m.team_key, t)} />
            ))}
          </tbody>
        </table>
        {managers.isLoading && <div className="text-secondary small">Yükleniyor…</div>}
      </div>

      <h5>Oylamalar</h5>
      <p className="small text-secondary">
        Yeni oylama: <strong>⚖️ Takas Analizi</strong> sayfasında iki takımı ve oyuncuları seç, <strong>🗳️ Oylamaya aç</strong>.
        Süreyi açarken sen belirlersin. Açık oylamada kimin oy kullandığını görürsün; kimin ne oy verdiğini göremezsin.
        <strong>Şu an geçer mi?</strong> ile oylama o anda bitse geçip geçmeyeceğini öğrenirsin (sadece sen; onay/veto sayısı gösterilmez).
      </p>
      <div className="list-group">
        {(polls.data ?? []).map((p) => (
          <div key={p.id} className="list-group-item">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
            <span><strong>#{p.id}</strong> {p.team_a.team_name} ⇄ {p.team_b.team_name}
              <span className="small text-secondary ms-2">
                {p.team_a.gives.map((x) => x.name).join(', ')} ⇄ {p.team_b.gives.map((x) => x.name).join(', ')}
              </span>
            </span>
            <span className="d-flex align-items-center gap-2 small">
              {p.status === 'open' ? <>{p.votes_cast}/{p.voter_count} oy · ⏱ {timeLeft(p.closes_at)}</>
                : p.approvals !== null ? <>{p.approvals} onay · {p.vetoes} veto (gereken {p.required_approvals})</> : null}
              <PollStatusBadge poll={p} />
              {p.status === 'open' && <CopyButton text={pollAnnouncement(p.team_a.team_name, p.team_b.team_name, new Date(p.closes_at))} label="Duyuruyu kopyala" />}
              {p.status === 'open' && (
                <button className="btn btn-sm btn-outline-danger" onClick={async () => {
                  if (!confirm(`#${p.id} oylaması iptal edilsin mi?`)) return
                  try { await cancelPoll(adminKey, leagueId, p.id) } catch (e) { alert(e instanceof Error ? e.message : String(e)) }
                  qc.invalidateQueries({ queryKey: ['adminPolls', leagueId] })
                }}>İptal</button>
              )}
            </span>
          </div>
          {p.status === 'open' && <CheckNow leagueId={leagueId} adminKey={adminKey} pollId={p.id} />}
          {p.status === 'open' && p.turnout && <Turnout turnout={p.turnout} />}
          </div>
        ))}
        {polls.data?.length === 0 && <div className="text-secondary small">Henüz oylama yok.</div>}
      </div>
    </div>
  )
}

/** İstek üzerine anlık sonuç: oylama şimdi bitse geçer mi. Sayılar gösterilmez; kendiliğinden yenilenmez. */
function CheckNow({ leagueId, adminKey, pollId }: { leagueId: string; adminKey: string; pollId: number }) {
  const [res, setRes] = useState<PollCheck | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async () => {
    setBusy(true); setError('')
    try { setRes(await checkPoll(adminKey, leagueId, pollId)) } catch (e) { setRes(null); setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  const t = res && checkText(res)
  return (
    <div className="small mt-2 d-flex flex-wrap align-items-center gap-2">
      <button className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={run}>
        {busy ? 'Bakılıyor…' : res ? '↻ Tekrar bak' : '🔍 Şu an geçer mi?'}
      </button>
      {t && res && (
        <>
          <span className={`fw-semibold ${res.passes ? 'text-success' : 'text-danger'}`}>{t.verdict}</span>
          <span className="text-secondary">
            {t.detail} · {new Date(res.checked_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
          </span>
          {t.league && <span className="text-secondary">· {t.league}</span>}
          <button className="btn btn-sm btn-link p-0" onClick={() => setRes(null)}>Gizle</button>
        </>
      )}
      {error && <span className="text-danger">{error}</span>}
    </div>
  )
}

/** Açık oylamada kim oy kullandı / kim bekleniyor (ne oy verdiği yok). */
function Turnout({ turnout }: { turnout: PollTurnout[] }) {
  const { voted, waiting } = turnoutSplit(turnout)
  const time = (iso: string | null) => (iso ? new Date(iso).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
  return (
    <div className="small mt-2 d-flex flex-column gap-1">
      <div>
        <span className="text-success fw-semibold">✓ Oy kullandı ({voted.length}):</span>{' '}
        {voted.length ? voted.map((t, i) => (
          <span key={t.team_key}>{i > 0 && ', '}{turnoutName(t)} <span className="text-secondary">{time(t.voted_at)}</span></span>
        )) : <span className="text-secondary">henüz kimse</span>}
      </div>
      <div>
        <span className="text-secondary fw-semibold">⏳ Bekleniyor ({waiting.length}):</span>{' '}
        {waiting.length ? waiting.map(turnoutName).join(', ') : <span className="text-secondary">kimse</span>}
      </div>
    </div>
  )
}
