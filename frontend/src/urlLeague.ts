// Yayındaki sitede seçili lig adreste (?lig=12345). Geri/ileri tuşları da izlenir.
import { useCallback, useEffect, useState } from 'react'

import { leagueFromSearch, searchWithLeague } from './lib/leagueUrl'

export function useUrlLeague() {
  const [id, setId] = useState(() => leagueFromSearch(window.location.search))
  useEffect(() => {
    const onPop = () => setId(leagueFromSearch(window.location.search))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  /** Lige git ('' = başlangıç sayfası). Açık sekme (#oyuncular ...) korunur, tab verilirse o açılır.
   *  replace: geçmişe yeni kayıt eklenmez (açılışta son yere dönerken). */
  const go = useCallback((next: string, opts: { tab?: string; replace?: boolean } = {}) => {
    const { pathname, search, hash } = window.location
    const tabHash = opts.tab ? `#${opts.tab}` : hash || '#oyuncular'
    const url = `${pathname}${searchWithLeague(search, next)}${next ? tabHash : ''}`
    if (opts.replace) window.history.replaceState(null, '', url)
    else window.history.pushState(null, '', url)
    setId(next)
    window.scrollTo(0, 0)
  }, [])
  return [id, go] as const
}
