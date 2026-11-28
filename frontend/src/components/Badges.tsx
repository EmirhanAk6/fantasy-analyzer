import type { InjuredPlayer, Player } from '../api/types'
import { expectedTitle, formTrend, heatClass, isExpected, isOut } from '../lib/stats'
import type { Cat } from '../api/types'

export function ZBadge({ z }: { z: number }) {
  return <span className="fp-display fs-5 tabular" style={{ color: z >= 0 ? 'var(--fp-accent-text)' : 'var(--fp-bad)' }}>{z.toFixed(2)}</span>
}

/** Değeri Z-skora göre ısı tonuyla gösterir. */
export function ZText({ z, children }: { z: number; children: React.ReactNode }) {
  return <span className={heatClass(z)}>{children}</span>
}

export function TrendBadge({ player, punts, cats }: { player: Player; punts: Cat[]; cats?: Cat[] }) {
  const t = formTrend(player, punts, cats)
  if (t === null) return <small className="text-secondary ms-1" title="Son 15 günde maç yok">–</small>
  const title = `Son 15 gün formu: ${t >= 0 ? '+' : ''}${t.toFixed(2)} Z (${player.GP_L15} maç)`
  if (t >= 1.5) return <span className="ms-1 text-success fw-bold" title={title}>▲▲</span>
  if (t >= 0.5) return <span className="ms-1 text-success" title={title}>▲</span>
  if (t <= -1.5) return <span className="ms-1 text-danger fw-bold" title={title}>▼▼</span>
  if (t <= -0.5) return <span className="ms-1 text-danger" title={title}>▼</span>
  return <span className="ms-1 text-secondary" title={title}>•</span>
}

/** Bu sezon az maçı olan, ortalaması geçen sezonla harmanlanan oyuncu. */
export function ExpectedBadge({ player }: { player: Player }) {
  if (!isExpected(player)) return null
  return <span className="badge bg-info text-dark ms-1" style={{ cursor: 'help' }} title={expectedTitle(player)}>≈ {player.GP} maç</span>
}

export function InjuryBadge({ player }: { player: Player }) {
  const st = player.INJ_STATUS
  if (!st) return null
  let label = 'GTD'
  let cls = 'bg-warning text-dark'
  if (st === 'Out For Season') {
    label = 'SEZON'
    cls = 'bg-body border border-danger text-danger'
  } else if (isOut(st)) {
    label = 'O'
    cls = 'bg-danger'
  }
  const title = [
    `${st}${player.INJ_TYPE ? ` – ${player.INJ_TYPE}` : ''}`,
    player.INJ_RETURN ? `Tahmini dönüş: ${player.INJ_RETURN}` : st === 'Out For Season' ? '' : 'Dönüş tarihi belirsiz',
    player.GP_MISSED_INJ ? `Kaçırması beklenen: ~${player.GP_MISSED_INJ} maç` : '',
    player.INJ_NOTE || '',
  ].filter(Boolean).join('\n')
  return <span className={`badge ${cls} ms-1`} style={{ cursor: 'help' }} title={title}>🚑 {label}</span>
}

export function TeamInjuryBadge({ injured }: { injured: InjuredPlayer[] }) {
  if (!injured.length) return null
  const outs = injured.filter((i) => isOut(i.status)).length
  const title = injured.map((i) => [
    `${i.name}: ${i.status}`,
    i.return ? ` (dönüş ${i.return})` : '',
    i.missed ? `, ~${i.missed} maç` : '',
    i.excluded ? ' – ortalamaya katılmadı' : '',
  ].join('')).join('\n')
  return (
    <span className={`badge ${outs ? 'bg-danger' : 'bg-warning text-dark'} ms-1`} style={{ cursor: 'help' }} title={title}>
      🚑 {injured.length}
    </span>
  )
}

export function Alert({ kind = 'warning', children, small }: { kind?: string; children: React.ReactNode; small?: boolean }) {
  return <div className={`alert alert-${kind} py-2 ${small ? 'small' : ''}`}>{children}</div>
}
