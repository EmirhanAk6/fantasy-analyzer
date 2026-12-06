// Takas önerileri arka planda (Web Worker) hesaplanır: büyük liglerde ~0.5 sn sürebilir, sayfa donmasın.
import type { Player } from '../api/types'
import { suggestTrades, type SuggestOptions, type SuggestResult } from './tradeSuggest'

export interface SuggestRequest { id: number; players: Player[]; team: string; opts: SuggestOptions }
export type SuggestResponse = { id: number; result: SuggestResult } | { id: number; error: string }

self.onmessage = (e: MessageEvent<SuggestRequest>) => {
  const { id, players, team, opts } = e.data
  let msg: SuggestResponse
  try {
    msg = { id, result: suggestTrades(players, team, opts) }
  } catch (err) {
    console.error('Takas önerisi hesaplanamadı', err)
    msg = { id, error: err instanceof Error ? err.message : String(err) }
  }
  self.postMessage(msg)
}
