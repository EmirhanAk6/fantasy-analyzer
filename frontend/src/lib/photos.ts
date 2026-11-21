// Oyuncu fotoğrafları: NBA'in resmî görsel sunucusu, NBA oyuncu kimliğiyle (PLAYER_ID)

const HEADSHOT_BASE = 'https://cdn.nba.com/headshots/nba/latest'

/** Fotoğraf adresi (260x190; 48 px'e kadar gösterim için yeterli). */
export function headshotUrl(playerId: number): string {
  return `${HEADSHOT_BASE}/260x190/${playerId}.png`
}

/** Fotoğraf yüklenemezse gösterilecek baş harfler: "LeBron James" → "LJ", "Nikola Jokić" → "NJ". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w) && !/^(jr|sr|ii|iii|iv|v)\.?$/i.test(w))
  if (parts.length === 0) return '?'
  const first = parts[0][0]
  const last = parts.length > 1 ? parts[parts.length - 1][0] : ''
  return (first + last).toLocaleUpperCase('tr')
}
