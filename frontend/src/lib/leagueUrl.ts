// Yayındaki sitede seçili lig adreste tutulur (?lig=12345): link paylaşılabilir, geri tuşu çalışır.

export interface RecentLeague {
  id: string
  name: string
}

const MAX_RECENT = 8

/** Kullanıcının yazdığı lig ID'si ya da Yahoo lig adresi → lig ID (geçersizse null). */
export function parseLeagueId(input: string): string | null {
  const s = input.trim()
  if (/^\d{1,12}$/.test(s)) return s
  const m = s.match(/\/nba\/(\d{1,12})(?:[/?#]|$)/)
  return m ? m[1] : null
}

/** Adresin sorgu kısmından lig ID ('' = başlangıç sayfası). */
export function leagueFromSearch(search: string): string {
  const id = new URLSearchParams(search).get('lig') ?? ''
  return /^\d{1,12}$/.test(id) ? id : ''
}

/** Sorgu kısmını verilen ligle günceller; diğer parametreler korunur. */
export function searchWithLeague(search: string, id: string): string {
  const qs = new URLSearchParams(search)
  if (id) qs.set('lig', id)
  else qs.delete('lig')
  const out = qs.toString()
  return out ? `?${out}` : ''
}

/** Son açılan ligler: en yeni başta, tekrar yok, en fazla MAX_RECENT. */
export function rememberLeague(list: RecentLeague[], league: RecentLeague): RecentLeague[] {
  return [league, ...list.filter((l) => l.id !== league.id)].slice(0, MAX_RECENT)
}

/** Ziyaretçinin en son kaldığı yer: lig ('' = başlangıç sayfası) ve sekme (adresteki # kısmı, ör. 'eslesmeler'). */
export interface LastPlace {
  league: string
  tab: string
}

/** Site açılınca gidilecek yer ya da null (adres zaten bir lig/sekme gösteriyorsa ona dokunulmaz).
 *  urlLeague: adresteki lig, urlTab: adresteki sekme ('' = yok). */
export function placeToRestore(urlLeague: string, urlTab: string, last: LastPlace | null): LastPlace | null {
  if (!last) return null
  if (urlLeague) return null  // paylaşılan link / yer imi önceliklidir
  if (!last.league) return null
  return { league: last.league, tab: urlTab || last.tab }
}
