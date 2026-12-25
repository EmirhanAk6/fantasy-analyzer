// Paylaşım kartı: takas ya da oylama sonucu tek görsel (PNG, 1080 px genişlik). Tarayıcıda çizilir; sunucuya bir şey gitmez.
import type { Cat, Player, Poll } from '../api/types'
import { CAT_LABEL, tradeCategories, type StatMode } from './stats'
import { fmtSnap, packageCompare, type Snapshot } from './vote'

export interface CardSide { team: string; players: string[] }
export interface CardRow { label: string; a: string; b: string; winner: 'a' | 'b' | null }
export interface CardModel {
  league: string
  title: string
  /** Oylama sonucu rozeti */
  result: { text: string; detail: string; good: boolean } | null
  a: CardSide
  b: CardSide
  rows: CardRow[]
  note: string
}

export function tradeCard(league: string, teamA: string, teamB: string, gaveA: Player[], gaveB: Player[], mode: StatMode, modeText: string, cats: Cat[]): CardModel {
  return {
    league, title: 'Takas', result: null,
    a: { team: teamA || 'Takım A', players: gaveA.map((p) => p.PLAYER_NAME) },
    b: { team: teamB || 'Takım B', players: gaveB.map((p) => p.PLAYER_NAME) },
    rows: tradeCategories(gaveA, gaveB, mode, cats).map((r) => ({ label: r.label, a: r.a, b: r.b, winner: r.good === null ? null : r.good ? 'a' : 'b' })),
    note: `Verilen oyuncuların toplamı, ${modeText}`,
  }
}

/** Biten oylamanın kartı. Açık ve iptal edilen oylamada null: sonuç erken sızmasın. Kimin ne oy verdiği karta yazılmaz. */
export function pollCard(league: string, poll: Poll): CardModel | null {
  if (poll.status !== 'passed' && poll.status !== 'rejected') return null
  const snap = poll.snapshot as Partial<Snapshot> | undefined
  const rows = snap?.sides && snap.cats ? packageCompare(snap.sides.a, snap.sides.b, snap.cats, 'avg') : []
  const good = poll.status === 'passed'
  return {
    league, title: 'Takas oylaması',
    result: { text: good ? 'GEÇTİ' : 'REDDEDİLDİ', detail: `${poll.approvals ?? 0} onay, ${poll.vetoes ?? 0} veto`, good },
    a: { team: poll.team_a.team_name, players: poll.team_a.gives.map((p) => p.name) },
    b: { team: poll.team_b.team_name, players: poll.team_b.gives.map((p) => p.name) },
    rows: rows.map((r) => ({ label: CAT_LABEL[r.cat], a: fmtSnap(r.a, r.cat, 'avg'), b: fmtSnap(r.b, r.cat, 'avg'), winner: r.winner })),
    note: 'Verilen oyuncuların toplamı, maç başı (oylama açıldığında)',
  }
}

const W = 1080, PAD = 64, COL = (W - 2 * PAD - 40) / 2
const C = { bg: '#0b1213', head: '#0f3d38', text: '#ecf4f2', dim: '#97aaa6', accent: '#14b8a6', win: '#134e4a', winText: '#ccfbf1', line: '#233233', bad: '#fb7185' }
const DISPLAY = "'Barlow Condensed', sans-serif", BODY = "Inter, sans-serif"

/** Metni sığana kadar küçültür, yine sığmazsa kısaltır. */
function fit(ctx: CanvasRenderingContext2D, text: string, size: number, min: number, width: number, font: (px: number) => string): string {
  let px = size
  do { ctx.font = font(px); px -= 2 } while (px >= min && ctx.measureText(text).width > width)
  let t = text
  while (t.length > 1 && ctx.measureText(t).width > width) t = `${t.replace(/…$/, '').slice(0, -1)}…`
  return t
}

export async function drawCard(m: CardModel): Promise<HTMLCanvasElement> {
  await Promise.all([document.fonts.load(`700 60px ${DISPLAY}`, 'ĞİŞğış'), document.fonts.load(`600 30px ${BODY}`, 'ĞİŞğış'), document.fonts.load(`400 30px ${BODY}`, 'ĞİŞğış')])
  const n = Math.max(m.a.players.length, m.b.players.length)
  const headH = m.result ? 270 : 170
  const sidesY = headH + 60, rowsY = sidesY + 100 + n * 50 + 34, rowH = 58
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = rowsY + m.rows.length * rowH + 110
  const ctx = canvas.getContext('2d')!
  const text = (t: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left') => {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(t, x, y)
  }
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, canvas.height)
  ctx.fillStyle = C.head; ctx.fillRect(0, 0, W, headH)
  ctx.textAlign = 'left'
  const league = fit(ctx, m.league, 30, 20, W - 2 * PAD, (px) => `400 ${px}px ${BODY}`)
  ctx.fillStyle = 'rgba(244,247,246,.75)'; ctx.fillText(league, PAD, 66)
  text(m.title, PAD, 134, `700 68px ${DISPLAY}`, '#f4f7f6')
  if (m.result) {
    ctx.font = `700 60px ${DISPLAY}`
    const w = ctx.measureText(m.result.text).width + 56
    ctx.fillStyle = m.result.good ? '#34d399' : C.bad
    ctx.beginPath(); ctx.roundRect(PAD, 164, w, 76, 16); ctx.fill()
    text(m.result.text, PAD + 28, 223, `700 60px ${DISPLAY}`, '#04201c')
    text(m.result.detail, PAD + w + 28, 214, `600 34px ${BODY}`, '#f4f7f6')
  }
  const side = (s: CardSide, x: number) => {
    text('Veren', x, sidesY + 6, `400 26px ${BODY}`, C.dim)
    ctx.textAlign = 'left'
    const name = fit(ctx, s.team, 50, 32, COL, (px) => `700 ${px}px ${DISPLAY}`)
    ctx.fillStyle = C.accent; ctx.fillText(name, x, sidesY + 60)
    s.players.forEach((p, i) => {
      const t = fit(ctx, p, 34, 24, COL, (px) => `600 ${px}px ${BODY}`)
      ctx.fillStyle = C.text; ctx.fillText(t, x, sidesY + 116 + i * 50)
    })
  }
  side(m.a, PAD); side(m.b, PAD + COL + 40)
  m.rows.forEach((r, i) => {
    const y = rowsY + i * rowH
    ctx.fillStyle = C.line; ctx.fillRect(PAD, y, W - 2 * PAD, 2)
    const cell = (v: string, cx: number, win: boolean) => {
      if (win) { ctx.fillStyle = C.win; ctx.beginPath(); ctx.roundRect(cx - 90, y + 9, 180, 42, 12); ctx.fill() }
      text(v, cx, y + 41, `${win ? 600 : 400} 31px ${BODY}`, win ? C.winText : C.dim, 'center')
    }
    cell(r.a, PAD + COL / 2, r.winner === 'a')
    text(r.label, W / 2, y + 40, `600 27px ${BODY}`, C.text, 'center')
    cell(r.b, W - PAD - COL / 2, r.winner === 'b')
  })
  text(m.note, PAD, canvas.height - 40, `400 24px ${BODY}`, C.dim)
  return canvas
}

/** Telefonda paylaşım menüsünü açar; desteklenmiyorsa PNG indirir. Kullanıcı vazgeçerse 'cancelled'. */
export async function shareCard(m: CardModel): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const canvas = await drawCard(m)
  const blob = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('Görsel oluşturulamadı.'))), 'image/png'))
  const file = new File([blob], m.result ? 'oylama-sonucu.png' : 'takas.png', { type: 'image/png' })
  // Bilgisayarda paylaşım menüsü yerine dosya iner (mesaja sürüklenir)
  if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}
