import { describe, expect, it } from 'vitest'

import type { Player } from '../api/types'
import {
  fmtAvgDiff, outForTrades, tradeAverages, sizeOf, acceptLabel, acceptProb, pickDiverse, packageValueOf, replacementLevel, tradeValue, priorityWeights, resolvePriorities, rosterBalance, suggestTrades, tradeKey, type Suggestion,
} from './tradeSuggest'
import { filledSlots, playsAny, positionsOf, startingSlots, type Pos } from './positions'
import { tradeImpact } from './stats'

let nextId = 1
/** Kategori değerleri maç başı; ROS = 60 maç. */
const pl = (team: string, pos: string, s: Partial<Record<string, number>> = {}, over: Partial<Player> = {}): Player => {
  const base: Record<string, number> = {
    PTS: 10, REB: 5, AST: 3, STL: 1, BLK: 0.5, FG3M: 1, TOV: 1.5, FGM: 4, FGA: 9, FTM: 2, FTA: 2.5, ...s,
  }
  const row: Player = {
    PLAYER_ID: nextId++, PLAYER_NAME: `${team}-${nextId}`, TEAM_ABBREVIATION: 'TST', FANTASY_TEAM: team, POSITION: pos, TOTAL_Z: 0,
    GP: 10, GP_L15: 5, GP_ROS: 60, GP_REMAINING: 60, GP_MISSED_INJ: 0,
    INJ_STATUS: '', INJ_TYPE: null, INJ_RETURN: null, INJ_NOTE: null, ...over,
  }
  for (const [k, v] of Object.entries(base)) {
    row[k] = v
    row[`${k}_L15`] = v
    row[`${k}_ROS`] = v * 60
  }
  return row
}

/** Dengeli 10 kişilik kadro */
const roster = (team: string, s: Partial<Record<string, number>> = {}) => [
  ...['G', 'G', 'G-F', 'G'].map((p) => pl(team, p, s)),
  ...['F', 'F', 'F-C', 'F'].map((p) => pl(team, p, s)),
  ...['C', 'C-F'].map((p) => pl(team, p, s)),
]

describe('pozisyon', () => {
  it('NBA pozisyonunu slot harflerine çevirir', () => {
    expect([...positionsOf(pl('A', 'G-F'))].sort()).toEqual(['PF', 'PG', 'SF', 'SG'])
    expect([...positionsOf(pl('A', 'PG,SG,SF'))]).toEqual(['PG', 'SG', 'SF'])
    expect([...positionsOf(pl('A', 'Center'))]).toEqual(['C'])
    expect(positionsOf(pl('A', '')).size).toBe(0)
  })

  it('doldurulan slot sayısı en büyük eşleştirme', () => {
    expect(filledSlots(roster('A'))).toBe(10)
    // Pivotsuz kadro: 2 C slotu boş kalır
    const noC = [...['G', 'G', 'G', 'G', 'G'].map((p) => pl('A', p)), ...['F', 'F', 'F', 'F', 'F'].map((p) => pl('A', p))]
    expect(filledSlots(noC)).toBe(8)
    // G-F oyuncusu boşta kalan slota kaydırılır
    expect(filledSlots([pl('A', 'G'), pl('A', 'G'), pl('A', 'G'), pl('A', 'G-F')])).toBe(4)
  })

  it('Yahoo pozisyonuyla PG ve SG ayrı yerlerdir; ligin kendi yerleri kullanılır', () => {
    const slots = startingSlots({ active: 4, il: 1, il_statuses: [], positions: ['PG', 'SG', 'G', 'C', 'BN', 'IL'] })
    const pgs = [pl('A', 'PG'), pl('A', 'PG'), pl('A', 'PG')]
    expect(filledSlots(pgs, slots)).toBe(2)                          // PG + G; SG boş
    expect(filledSlots([...pgs.slice(1), pl('A', 'PG,SG')], slots)).toBe(3)
  })
})

describe('ağırlık ve kabul', () => {
  it('3 seviye öncelik: seçilmeyen kategori normal, otomatik punt punt; ağırlıklar 2 / 1 / 0', () => {
    const p = resolvePriorities(['PTS', 'REB', 'AST', 'STL'], ['REB'], { AST: 'high', STL: 'punt' })
    expect(p).toEqual({ PTS: 'normal', REB: 'punt', AST: 'high', STL: 'punt' })
    expect(priorityWeights(p)).toEqual({ PTS: 1, REB: 0, AST: 2, STL: 0 })
    // Kullanıcı otomatik punt'u geri açabilir
    expect(resolvePriorities(['REB'], ['REB'], { REB: 'normal' })).toEqual({ REB: 'normal' })
  })


  it('kabul ihtimali asıl rakibin değer farkından', () => {
    // Değer eşit → orta; 1 değer kaybı düşük, 1 değer kazancı yüksek; kategori puanı biraz etkiler; uçlar %5–95
    expect(acceptLabel(acceptProb(0))).toBe('Orta')
    expect(acceptLabel(acceptProb(-1))).toBe('Düşük')
    expect(acceptLabel(acceptProb(1))).toBe('Yüksek')
    expect(acceptProb(0, 1)).toBeGreaterThan(acceptProb(0, 0))
    expect(acceptProb(50)).toBe(0.95)
    expect(acceptProb(-50)).toBe(0.05)
  })
})

describe('oyuncu değeri', () => {
  it('Z toplamı; kalan sezonda oynayacağı maç payıyla; paket değeri serbest oyuncu seviyesinin üstü', () => {
    nextId = 1
    const star = pl('A', 'G', {}, { PTS_Z: 3, AST_Z: 2.5, REB_Z: -0.5, PTS_Z_L15: 1 } as Partial<Player>)
    expect(tradeValue(star, ['PTS', 'REB', 'AST'], 'avg')).toBeCloseTo(5)
    expect(tradeValue(star, ['PTS', 'REB', 'AST'], 'l15')).toBeCloseTo(1)
    // Kalan 60 maçın 30'unu oynayacak → yarı değer
    expect(tradeValue({ ...star, GP_ROS: 30 }, ['PTS', 'REB', 'AST'], 'ros')).toBeCloseTo(2.5)
    // Serbest oyuncu seviyesi: 5. en iyi serbest oyuncu
    expect(replacementLevel([3, 2, 1.5, 1, 0.5, 0, -1])).toBe(0.5)
    expect(replacementLevel([2, 1])).toBe(1)
    expect(replacementLevel([])).toBe(0)
    // Seviye 1: yıldız (11 → 10) toplamı aynı iki orta oyuncudan (6 + 6 → 5 + 5) değerli; seviye altı 0
    expect(packageValueOf([11], 1)).toBeCloseTo(10 ** 1.5)
    expect(packageValueOf([11], 1)).toBeGreaterThan(packageValueOf([6, 6], 1))
    expect(packageValueOf([0.5], 1)).toBe(0)
  })
})

describe('suggestTrades', () => {
  // Ben: ribaund çok, asist az. Rakip: asist çok, ribaund az. Diğerleri ortalama.
  const league = () => {
    nextId = 1
    const me = roster('Ben', { REB: 8, AST: 1.8 })
    // Rakip ribaundda sonuncu ama bir üstteki takıma yakın: ribaundçu alınca sırası yükselir
    const opp = roster('Rakip', { REB: 3.6, AST: 6 })
    // Diğerleri birbirine yakın ama farklı: sıra değişimi ölçülebilsin
    const others = ['C1', 'C2', 'C3', 'C4'].flatMap((t, i) => roster(t, { AST: 1.9 + 0.2 * i, REB: 4 + 0.5 * i, PTS: 9 + i, STL: 0.9 + 0.1 * i }))
    // Asistçi serbest oyuncu: 2-1'de kadrosu azalan takım onu ekleyip daha çok sıra kazanabilir
    const fa = [pl('Free Agent', 'G', { PTS: 12, AST: 8 }), pl('Free Agent', 'C', { REB: 9 })]
    return [...me, ...opp, ...others, ...fa]
  }

  it('otomatik ağırlıklar küsuratsız: punt dışı her kategori 1', () => {
    const r = suggestTrades(league(), 'Ben', { mode: 'avg' })
    for (const c of r.cats) expect([0, 1]).toContain(r.needs.weights[c])
  })

  it('asist ihtiyacını kapatan ribaund ↔ asist takası öne çıkar', () => {
    const players = league()
    const r = suggestTrades(players, 'Ben', { mode: 'ros', opponent: 'Rakip' })
    expect(r.items.length).toBeGreaterThan(0)
    const top = r.items[0]
    expect(top.opponent).toBe('Rakip')
    expect(top.gainMe).toBeGreaterThan(0)
    expect(top.changesMe.AST!.after!).toBeGreaterThan(top.changesMe.AST!.before!)
    // Puan = kategori puanlarının toplamı (ortalama değişimi / takımlar arası tipik fark × öncelik)
    const expected = r.cats.reduce((s, c) => s + top.changesMe[c]!.score, 0)
    expect(top.gainMe).toBeCloseTo(expected, 1)
    // Sıralama kazanca göre
    for (let i = 1; i < r.items.length; i++) expect(r.items[i - 1].gainMe).toBeGreaterThanOrEqual(r.items[i].gainMe)
  })

  it('otomatik ağırlıklar ve punt: ligde çok geride olunan kategori punt', () => {
    nextId = 1
    const players = [
      ...roster('Ben', { REB: 8, AST: 1 }), ...roster('Rakip', { REB: 2, AST: 6 }),
      ...['C1', 'C2', 'C3', 'C4'].flatMap((t) => roster(t)),
    ]
    const r = suggestTrades(players, 'Ben', { mode: 'avg' })
    expect(r.needs.punts).toContain('AST')
    expect(r.weights.AST).toBe(0)
    expect(r.needs.ranks.REB).toBe(1)
    // Yakın arayla son sırada olmak punt değildir
    const near = suggestTrades(league(), 'Ben', { mode: 'avg' })
    expect(near.needs.ranks.AST).toBe(6)
    expect(near.needs.punts).not.toContain('AST')
  })

  it('kullanıcı ağırlığı otomatiği ezer', () => {
    const r = suggestTrades(league(), 'Ben', { mode: 'avg', weights: { AST: 2 } })
    expect(r.weights.AST).toBe(2)
  })

  it('dokunulmaz oyuncu verilmez, tolerans uygulanır', () => {
    const players = league()
    const mine = players.filter((p) => p.FANTASY_TEAM === 'Ben').map((p) => p.PLAYER_ID)
    const r = suggestTrades(players, 'Ben', { mode: 'ros', untouchable: mine.slice(0, 5) })
    for (const s of r.items) for (const p of s.give) expect(mine.slice(0, 5)).not.toContain(p.PLAYER_ID)
    // Ben kazanırım, değer dengesi korunur (rakibin puanı şart değil)
    for (const s of r.items) {
      expect(s.gainMe).toBeGreaterThan(0)
      // Değer dengesi: rakip en fazla 0.5 değer kaybeder (varsayılan); kategorilerde en fazla 1 + 0.5 puan
      expect(s.valueDelta).toBeGreaterThanOrEqual(-0.5 - 0.05)
      expect(s.gainOpp).toBeGreaterThanOrEqual(-1.5 - 0.01)
    }
    const strict = suggestTrades(players, 'Ben', { mode: 'ros', valueMargin: 0 })
    for (const s of strict.items) expect(s.valueDelta).toBeGreaterThanOrEqual(-0.05)
  })

  it('2-1: kadrosu azalan takım serbest oyuncu ekler, artan bırakır', () => {
    // Sadece AST önemli: 2 ver 1 al + asistçi serbest oyuncu, 2-2'den daha çok sıra kazandırır
    nextId = 1
    const players = [
      ...roster('Ben', { REB: 8, AST: 1.8 }),
      // Rakip diğer kategorilerde rahat önde: bir oyuncu bırakınca sırası düşmez
      ...roster('Rakip', { REB: 3.6, AST: 6, PTS: 15, STL: 1.5, BLK: 1, FG3M: 2, TOV: 1 }),
      ...['C1', 'C2', 'C3', 'C4'].flatMap((t, i) => roster(t, { AST: [1.9, 2.1, 2.3, 2.7][i], REB: 4 + 0.5 * i })),
      pl('Free Agent', 'G', { PTS: 12, AST: 8 }),
    ]
    const onlyAst = Object.fromEntries(['PTS', 'REB', 'STL', 'BLK', 'FG3M', 'FG_PCT', 'FT_PCT', 'TOV'].map((c) => [c, 0]))
    const r = suggestTrades(players, 'Ben', { mode: 'ros', limit: 200, opponent: 'Rakip', valueMargin: 100, weights: { ...onlyAst, AST: 1 } })
    const twoForOne = r.items.find((s) => s.give.length === 2 && s.get.length === 1)
    if (twoForOne) {
      expect(twoForOne.myAdds[0]?.FANTASY_TEAM).toBe('Free Agent')
      expect(twoForOne.oppDrops).toHaveLength(1)
    }
    const oneForTwo = r.items.find((s) => s.give.length === 1 && s.get.length === 2)
    if (oneForTwo) {
      expect(oneForTwo.myDrops).toHaveLength(1)
      expect(oneForTwo.get.map((p) => p.PLAYER_ID)).not.toContain(oneForTwo.myDrops[0].PLAYER_ID)
    }
    expect(twoForOne).toBeTruthy()
  })

  it('kadro yeri: boş yeri olan takım 1 verip 2 alırken bırakmaz, dolu takım bırakır', () => {
    nextId = 1
    const players = [
      ...roster('Ben', { REB: 8, AST: 1.8 }),
      ...roster('Rakip', { REB: 3.6, AST: 6, PTS: 15, STL: 1.5, BLK: 1, FG3M: 2, TOV: 1 }),
      ...['C1', 'C2', 'C3', 'C4'].flatMap((t, i) => roster(t, { AST: [1.9, 2.1, 2.3, 2.7][i], REB: 4 + 0.5 * i })),
      pl('Free Agent', 'G', { PTS: 12, AST: 8 }),
    ]
    const onlyAst = Object.fromEntries(['PTS', 'REB', 'STL', 'BLK', 'FG3M', 'FG_PCT', 'FT_PCT', 'TOV'].map((c) => [c, 0]))
    const base = { mode: 'ros' as const, limit: 200, opponent: 'Rakip', valueMargin: 100, weights: { ...onlyAst, AST: 1 }, sizes: ['1-2'] }
    const slots = { active: 10, il: 1, positions: [], il_statuses: ['Out (short-term injury)', 'Questionable'] }
    // Kadrolar 10 kişi; yer 11 → 1 verip 2 alan bırakmaz
    const open = suggestTrades(players, 'Ben', { ...base, rosterSize: 11 })
    expect(open.items.length).toBeGreaterThan(0)
    for (const s of open.items) expect(s.myDrops).toHaveLength(0)
    // Yer 10 (dolu) → 1 bırakır
    const full = suggestTrades(players, 'Ben', { ...base, rosterSize: 10 })
    expect(full.items.length).toBeGreaterThan(0)
    for (const s of full.items) expect(s.myDrops).toHaveLength(1)
    // Lig ayarı: 10 aktif + 1 IL; kadroda IL'e konabilecek (Questionable) biri var → kapasite 11, bırakmaz
    const ben = players.filter((p) => p.FANTASY_TEAM === 'Ben')
    const withDtd = players.map((p) => (p === ben[9] ? { ...p, INJ_STATUS: 'Day-To-Day' } : p))
    const il = suggestTrades(withDtd, 'Ben', { ...base, rosterSize: 10, rosterSlots: slots })
    for (const s of il.items) expect(s.myDrops).toHaveLength(0)
    // Ligin IL'i Questionable'a izin vermiyorsa dolu sayılır
    const strict = suggestTrades(withDtd, 'Ben', { ...base, rosterSize: 10, rosterSlots: { ...slots, il_statuses: ['Out For Season'] } })
    for (const s of strict.items) expect(s.myDrops).toHaveLength(1)
  })

  it('kadro dengesi hesabı (oyuncu sayısı, kapasite önce/sonra)', () => {
    // 13 oyuncu, kapasite 14 (ör. 13 aktif + IL'e konabilecek 1 sakat): 1 ver 2 al → 14, bırakma yok
    expect(rosterBalance(13, 14, 14, 14)).toEqual({ drops: 0, adds: 0 })
    // 13/13 dolu (IL'e uygun sakat yok): 1 ver 2 al → 1 bırak
    expect(rosterBalance(13, 14, 13, 13)).toEqual({ drops: 1, adds: 0 })
    // Gelen oyuncu IL'e uygun sakat: kapasite 13 → 14, bırakma yok
    expect(rosterBalance(13, 14, 13, 14)).toEqual({ drops: 0, adds: 0 })
    // Zaten fazla (15/14) ve 1 ver 2 al → 16: sadece takasın getirdiği fazlalık
    expect(rosterBalance(15, 16, 14, 14)).toEqual({ drops: 1, adds: 0 })
    // 2 ver 1 al: takas öncesi sayıya kadar serbest oyuncu (zaten boş olan yer doldurulmaz, kapasite aşılmaz)
    expect(rosterBalance(14, 13, 14, 14)).toEqual({ drops: 0, adds: 1 })
    expect(rosterBalance(15, 14, 14, 14)).toEqual({ drops: 0, adds: 0 })
  })

  it('kadro sınırı açıkken lig sıraları Takas Analizörü ile aynı', () => {
    nextId = 1
    const players = [
      ...roster('Ben', { REB: 8, AST: 1.8 }),
      ...roster('Rakip', { REB: 3.6, AST: 6, PTS: 15 }),
      // Sınırı aşan takım: 13 oyuncu, sınır 10 → en düşük Z'li 3'ü toplamdan çıkar
      ...roster('Kalabalık', { REB: 5, AST: 2.5 }), pl('Kalabalık', 'G', { AST: 4 }), pl('Kalabalık', 'F', { REB: 7 }), pl('Kalabalık', 'C', { REB: 6 }),
      ...['C1', 'C2'].flatMap((t, i) => roster(t, { AST: [1.9, 2.3][i], REB: 4 + i })),
    ]
    const inc = { includeInjured: false, overrides: {}, rosterLimit: 10 }
    const r = suggestTrades(players, 'Ben', { mode: 'avg', inclusion: inc, limit: 50, opponent: 'Rakip', valueMargin: 100, sizes: ['1-1'] })
    expect(r.items.length).toBeGreaterThan(0)
    for (const s of r.items) {
      const impact = tradeImpact(players, s.get.map((p) => p.PLAYER_ID), s.give.map((p) => p.PLAYER_ID), 'Ben', 'Rakip', [], 'avg', {}, r.cats, inc)
      const mine = impact.find((t) => t.team === 'Ben')!
      for (const row of mine.rows) {
        expect(s.changesMe[row.cat]?.rankBefore).toBe(row.rankBefore)
        expect(s.changesMe[row.cat]?.rankAfter).toBe(row.rankAfter)
      }
    }
  })

  it('kadro sınırı takasla değişince kategori değerleri de Takas Analizörü ile aynı (✂ etkisi dahil)', () => {
    nextId = 1
    // Kadro yeri 11 (boş yer var, bırakma gerekmez) ama "Kadro sınırı uygula" 10: 1 ver 2 al sonrası en düşük Z'li toplamdan çıkar
    const players = [
      ...roster('Free Agent', { PTS: 4, REB: 2, AST: 1 }),
      ...roster('Ben', { REB: 8, AST: 1.8 }),
      ...roster('Rakip', { REB: 8, AST: 6, PTS: 15 }),
      ...['C1', 'C2'].flatMap((t, i) => roster(t, { AST: [1.9, 2.3][i], REB: 4 + i })),
    ]
    for (const p of players) p.TOTAL_Z = p.PLAYER_ID % 7
    const inc = { includeInjured: false, overrides: {}, rosterLimit: 10 }
    const r = suggestTrades(players, 'Ben', {
      mode: 'avg', inclusion: inc, limit: 50, opponent: 'Rakip', valueMargin: 100, sizes: ['1-1', '1-2'], rosterSize: 11,
    })
    let limited = 0
    for (const s of r.items) {
      expect(s.myDrops).toEqual([])
      const impact = tradeImpact(players, [...s.get, ...s.myAdds].map((p) => p.PLAYER_ID), s.give.map((p) => p.PLAYER_ID), 'Ben', 'Rakip', [], 'avg', {}, r.cats, inc)
      const mine = impact.find((t) => t.team === 'Ben')!
      if (mine.after.dropped.length) limited++
      for (const c of r.cats) {
        expect(s.changesMe[c]?.before).toBeCloseTo(mine.before.cats[c] as number, 6)
        expect(s.changesMe[c]?.after).toBeCloseTo(mine.after.cats[c] as number, 6)
      }
    }
    // Sınırın takasla devreye girdiği (Ben 11 oyuncuya çıkan) öneriler de var
    expect(limited).toBeGreaterThan(0)
  })

  it('pozisyon dengesi: tek pivotu vermek (yerine pivot gelmeden) önerilmez', () => {
    nextId = 1
    const me = [...['G', 'G', 'G', 'G', 'G'].map((p) => pl('Ben', p, { AST: 1 })), ...['F', 'F', 'F', 'F'].map((p) => pl('Ben', p, { AST: 1 })),
      pl('Ben', 'C', { BLK: 3, AST: 1 })]
    const myC = me[me.length - 1].PLAYER_ID
    const opp = [...['G', 'G', 'G', 'G', 'G'].map((p) => pl('Rakip', p, { AST: 6 })), ...['F', 'F', 'F'].map((p) => pl('Rakip', p, { AST: 6 })),
      pl('Rakip', 'C'), pl('Rakip', 'C')]
    const r = suggestTrades([...me, ...opp, ...roster('X'), ...roster('Y')], 'Ben', { mode: 'avg', limit: 500, weights: { AST: 2, BLK: 0 } })
    for (const s of r.items) {
      if (!s.give.some((p) => p.PLAYER_ID === myC)) continue
      const cIn = [...s.get, ...s.myAdds].some((p) => positionsOf(p).has('C'))
      expect(cIn).toBe(true)
    }
  })

  it('pozisyon tercihi: alınan / verilen paketlerde istenen pozisyon var, takaslamak istenenle birlikte çalışır', () => {
    nextId = 1
    const pos = ['PG', 'PG,SG', 'SG,SF', 'PG', 'SF', 'SF,PF', 'PF', 'PF,C', 'C', 'C']
    const team = (n: string, s: Partial<Record<string, number>>) => pos.map((x, i) => pl(n, x, { ...s, PTS: 20 - i }))
    const players = [...team('Ben', { AST: 2 }), ...team('Rakip', { AST: 5 }), ...team('X', { REB: 8 }), ...team('Y', { BLK: 2 })]
    const run = (o: { getPos?: Pos[]; givePos?: Pos[]; mustGive?: number[] }) =>
      suggestTrades(players, 'Ben', { mode: 'avg', limit: 100, valueMargin: 3, ...o }).items
    const c = run({ getPos: ['C'] })
    expect(c.length).toBeGreaterThan(0)
    expect(c.every((s) => s.get.some((p) => playsAny(p, ['C'])))).toBe(true)
    // Pivotlar takımın en düşük değerlileri: ikili paketlere de girebilmeli
    expect(c.some((s) => s.get.length > 1)).toBe(true)
    const both = run({ getPos: ['PG', 'C'], givePos: ['SF'] })
    expect(both.length).toBeGreaterThan(0)
    expect(both.every((s) => s.get.some((p) => playsAny(p, ['PG', 'C'])) && s.give.some((p) => playsAny(p, ['SF'])))).toBe(true)
    const want = players[0].PLAYER_ID
    const w = run({ givePos: ['C'], mustGive: [want] })
    expect(w.every((s) => s.give.some((p) => p.PLAYER_ID === want) && s.give.some((p) => playsAny(p, ['C'])))).toBe(true)
    expect(run({ getPos: [], givePos: [] }).map((s) => s.key)).toEqual(run({}).map((s) => s.key))
  })

  it('takım ligde yoksa boş sonuç', () => {
    const r = suggestTrades(league(), 'Yok', { mode: 'avg' })
    expect(r.items).toEqual([])
  })
})

describe('pickDiverse', () => {
  const s = (give: Player[], get: Player[], gainMe: number): Suggestion => ({
    key: tradeKey(give, get), opponent: 'R', give, get, myDrops: [], myAdds: [], oppDrops: [], oppAdds: [],
    gainMe, gainOpp: 0, balance: gainMe, valueGive: 0, valueGet: 0, valueDelta: 0, playerValues: {}, acceptProb: 0.5, changesMe: {}, changesOpp: {}, why: [],
  })
  it('alt takas en az aynı kazancı veriyorsa büyük takas elenir', () => {
    nextId = 1
    const [a, b, x] = [pl('Ben', 'G'), pl('Ben', 'G'), pl('R', 'G')]
    const big = s([a, b], [x], 1)
    const small = s([a], [x], 1.2)
    expect(pickDiverse([small, big], 10)).toEqual([small])
    const better = s([a, b], [x], 1.5)
    expect(pickDiverse([better, small], 10)).toEqual([better, small])
  })
  it('bir oyuncu en fazla 3 öneride', () => {
    nextId = 1
    const a = pl('Ben', 'G')
    const list = [1, 2, 3, 4].map((i) => s([a], [pl('R', 'G')], 5 - i))
    expect(pickDiverse(list, 10)).toHaveLength(3)
  })
})

describe('takas tipleri', () => {
  /** 10 takım × 13 oyuncu + 40 serbest oyuncu; oyuncular sabit tohumlu rastgele (test her seferinde aynı) */
  const big = () => {
    nextId = 1
    let seed = 7
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    const g = () => { let x = 0; for (let i = 0; i < 6; i++) x += rnd(); return x - 3 }
    const POS = ['G', 'G', 'G-F', 'F', 'F', 'F-C', 'C', 'G', 'F', 'C', 'G-F', 'F', 'G']
    const mk = (team: string, pos: string, q: number) => {
      const bigMan = pos.includes('C') ? 1 : 0, guard = pos.startsWith('G') ? 1 : 0
      const PTS = Math.max(3, 14 * q + 3 * g())
      const FGA = Math.max(3, PTS / 2.2), FTA = Math.max(0.5, PTS / 5)
      return pl(team, pos, {
        PTS, REB: Math.max(1, (3 + 5 * bigMan) * q + 1.5 * g()), AST: Math.max(0.5, (1.5 + 4 * guard) * q + g()),
        STL: Math.max(0.2, 0.9 * q + 0.3 * g()), BLK: Math.max(0, (0.3 + 1.2 * bigMan) * q + 0.3 * g()),
        FG3M: Math.max(0, (1 + 1.5 * (1 - bigMan)) * q + 0.6 * g()), TOV: Math.max(0.4, 1.6 * q + 0.4 * g()),
        FGA, FGM: FGA * (0.44 + 0.06 * bigMan + 0.03 * g()), FTA, FTM: FTA * (0.78 - 0.1 * bigMan + 0.05 * g()),
      })
    }
    const out: Player[] = []
    for (let t = 0; t < 10; t++) POS.forEach((p) => out.push(mk(`T${t}`, p, 0.7 + 0.8 * rnd())))
    for (let i = 0; i < 40; i++) out.push(mk('Free Agent', POS[i % 13], 0.3 + 0.4 * rnd()))
    return out
  }

  it('3 oyunculu takaslar: kadro farkı kadar oyuncu bırakılır / serbest oyuncu eklenir', () => {
    const r = suggestTrades(big(), 'T0', { mode: 'avg', limit: 50, valueMargin: 100, sizes: ['3-1', '1-3'] })
    expect(r.items.length).toBeGreaterThan(0)
    for (const s of r.items) {
      expect(['3-1', '1-3']).toContain(sizeOf(s))
      if (sizeOf(s) === '3-1') {
        expect(s.oppDrops).toHaveLength(2)
        expect(s.myAdds.length).toBeLessThanOrEqual(2)
      } else {
        expect(s.myDrops).toHaveLength(2)
        expect(s.oppAdds.length).toBeLessThanOrEqual(2)
      }
    }
  })

  it('tip filtresi: sadece seçilen tip', () => {
    const r = suggestTrades(big(), 'T0', { mode: 'avg', limit: 30, valueMargin: 100, sizes: ['1-1'] })
    expect(r.items.length).toBeGreaterThan(0)
    expect(r.items.every((s) => sizeOf(s) === '1-1')).toBe(true)
  })

  it('karışık liste tek tipe yığılmaz', () => {
    const r = suggestTrades(big(), 'T0', { mode: 'avg', limit: 20, valueMargin: 100 })
    const types = new Set(r.items.map(sizeOf))
    expect(types.size).toBeGreaterThanOrEqual(3)
    // Eşit paylaşım: hiçbir tip listenin yarısından fazlasını almaz
    for (const t of types) expect(r.items.filter((s) => sizeOf(s) === t).length).toBeLessThanOrEqual(10)
  })

  it('kapatılan öneri listeye girmez, yerine başka öneri gelir', () => {
    const players = big()
    const first = suggestTrades(players, 'T0', { mode: 'avg', limit: 5 })
    expect(first.items.length).toBe(5)
    const top = first.items[0].key
    const again = suggestTrades(players, 'T0', { mode: 'avg', limit: 5, hidden: [top] })
    expect(again.items.map((s) => s.key)).not.toContain(top)
    expect(again.items.length).toBe(5)
    expect(again.hiddenCount).toBe(1)
  })

  it('takaslamak istediğim oyuncu: her öneride verilir, bırakılmaz, 3 öneri sınırına takılmaz', () => {
    const players = big()
    const mine = players.filter((p) => p.FANTASY_TEAM === 'T0')
    // Kadronun ortasından bir oyuncu (en değerli 8'in dışında kalabilecek biri de olabilir)
    const target = mine[9]
    const r = suggestTrades(players, 'T0', { mode: 'avg', limit: 10, valueMargin: 3, mustGive: [target.PLAYER_ID] })
    expect(r.mustGive.map((p) => p.PLAYER_ID)).toEqual([target.PLAYER_ID])
    expect(r.items.length).toBeGreaterThan(3)
    for (const s of r.items) {
      expect(s.give.map((p) => p.PLAYER_ID)).toContain(target.PLAYER_ID)
      expect(s.myDrops.map((p) => p.PLAYER_ID)).not.toContain(target.PLAYER_ID)
    }
    // Dokunulmaz da seçilmişse dokunulmaz geçerli: istenen yok sayılır
    const both = suggestTrades(players, 'T0', { mode: 'avg', limit: 5, mustGive: [target.PLAYER_ID], untouchable: [target.PLAYER_ID] })
    expect(both.mustGive).toEqual([])
    for (const s of both.items) expect(s.give.map((p) => p.PLAYER_ID)).not.toContain(target.PLAYER_ID)
  })
})

describe('pickDiverse karışım', () => {
  it('her tipten en iyisi listeye girer, sonra kazanca göre sıralanır', () => {
    nextId = 1
    const ps = Array.from({ length: 30 }, () => pl('A', 'G'))
    const mk = (give: Player[], get: Player[], g: number): Suggestion => ({
      key: tradeKey(give, get), opponent: 'R', give, get, myDrops: [], myAdds: [], oppDrops: [], oppAdds: [],
      gainMe: g, gainOpp: g, balance: g, valueGive: 0, valueGet: 0, valueDelta: 0, playerValues: {}, acceptProb: 0.5, changesMe: {}, changesOpp: {}, why: [],
    })
    // 6 tane güçlü 2-1, bir zayıf 1-1 ve bir zayıf 2-2
    const list = [
      ...Array.from({ length: 6 }, (_, i) => mk([ps[i * 3], ps[i * 3 + 1]], [ps[i * 3 + 2]], 10 - i)),
      mk([ps[20]], [ps[21]], 1), mk([ps[22], ps[23]], [ps[24], ps[25]], 0.5),
    ]
    const mixed = pickDiverse(list, 4, true)
    expect(mixed.map(sizeOf).sort()).toEqual(['1-1', '2-1', '2-1', '2-2'])
    expect(mixed[0].gainMe).toBe(10)
    // Karışım kapalıyken sadece kazanç sırası
    expect(pickDiverse(list, 4).every((x) => sizeOf(x) === '2-1')).toBe(true)
  })
})

describe('takastaki oyuncuların ortalamaları', () => {
  it('oyuncu değerleri, paket toplamı ve benim açımdan fark (bırakılan ve eklenen dahil)', () => {
    nextId = 1
    const a = pl('Ben', 'G', { AST: 6, PTS: 10, TOV: 2, FGM: 4, FGA: 10 })
    const drop = pl('Ben', 'F', { AST: 1, PTS: 4, TOV: 1, FGM: 2, FGA: 4 })
    const b = pl('Rakip', 'G', { AST: 3, PTS: 20, TOV: 2.5, FGM: 9, FGA: 18 })
    const t = tradeAverages({ give: [a], get: [b], myDrops: [drop], myAdds: [] }, ['PTS', 'AST', 'TOV', 'FG_PCT'], 'avg')
    expect(t.out.map((r) => r.note)).toEqual([undefined, 'bırakılır'])
    expect(t.in[0].values.PTS).toBe(20)
    expect(t.outTotal.PTS).toBe(14)
    expect(t.diff.PTS).toBe(6)
    expect(t.good.PTS).toBe(true)
    expect(t.diff.AST).toBe(-4)
    expect(t.good.AST).toBe(false)
    // TOV: 2.5 − 3 = −0.5 → azalış iyi
    expect(t.good.TOV).toBe(true)
    // FG%: birleşik isabet/deneme (6/14 → 9/18)
    expect(t.outTotal.FG_PCT).toBeCloseTo(6 / 14)
    expect(t.diff.FG_PCT).toBeCloseTo(0.5 - 6 / 14)
    expect([fmtAvgDiff(t, 'PTS', 'avg'), fmtAvgDiff(t, 'TOV', 'avg'), fmtAvgDiff(t, 'FG_PCT', 'avg')]).toEqual(['+6.0', '−0.5', '+7.1'])
  })
  it('sayılmayan oyuncu satırda kalır, toplam ve farka girmez', () => {
    const a = pl('Ben', 'G', { PTS: 10 }), b = pl('Rakip', 'G', { PTS: 20 }), hurt = pl('Rakip', 'G', { PTS: 30 })
    const t = tradeAverages({ give: [a], get: [b, hurt], myDrops: [], myAdds: [] }, ['PTS'], 'ros', (p) => p !== hurt)
    expect(t.in.map((r) => r.values.PTS)).toEqual([1200, 1800])
    expect([t.inTotal.PTS, t.diff.PTS, fmtAvgDiff(t, 'PTS', 'ros')]).toEqual([1200, 600, '+600'])
  })
})

describe('uzun süre sakat oyuncular takasa katılmaz', () => {
  it('sezonu kapatan oyuncu verilmez, alınmaz, bırakılmaz; elle toplama katılmışsa istisna', () => {
    nextId = 1
    const me = roster('Ben', { REB: 8, AST: 1.8 })
    const opp = roster('Rakip', { REB: 3.6, AST: 6 })
    // İki tarafta da yıldız ama sezonu kapatmış oyuncu
    const myStar = pl('Ben', 'G', { PTS: 25, AST: 7 }, { INJ_STATUS: 'Out', GP_MISSED_INJ: 60 })
    const oppStar = pl('Rakip', 'F', { PTS: 24, REB: 9, AST: 6 }, { INJ_STATUS: 'Out', GP_MISSED_INJ: 60 })
    const injFa = pl('Free Agent', 'G', { PTS: 20, AST: 9 }, { INJ_STATUS: 'Out', GP_MISSED_INJ: 30 })
    const players = [...me, myStar, ...opp, oppStar, ...['C1', 'C2'].flatMap((t, i) => roster(t, { AST: 2 + i, REB: 4 + i })), injFa,
      pl('Free Agent', 'C', { REB: 9 })]
    const r = suggestTrades(players, 'Ben', { mode: 'avg', limit: 200, valueMargin: 3 })
    expect(r.items.length).toBeGreaterThan(0)
    const bad = new Set([myStar.PLAYER_ID, oppStar.PLAYER_ID, injFa.PLAYER_ID])
    for (const s of r.items) {
      for (const p of [...s.give, ...s.get, ...s.myDrops, ...s.myAdds, ...s.oppDrops, ...s.oppAdds]) expect(bad.has(p.PLAYER_ID)).toBe(false)
    }
    expect(r.injuredOut.map((p) => p.PLAYER_ID).sort()).toEqual([myStar.PLAYER_ID, oppStar.PLAYER_ID].sort())
    // Kısa süreli sakat (≤3 maç) takasa katılabilir; elle Σ ✓ yapılan uzun süreli sakat da
    expect(outForTrades(pl('X', 'G', {}, { INJ_STATUS: 'Out', GP_MISSED_INJ: 2 }))).toBe(false)
    expect(outForTrades(myStar, { includeInjured: false, overrides: { [myStar.PLAYER_ID]: true } })).toBe(false)
  })
})


describe('değer dengesi: yıldız iki orta oyuncuya verilmez', () => {
  it('rakip yıldızını (yüksek Z) iki orta oyuncuya vermez; kabul ihtimali değer farkıyla', () => {
    nextId = 1
    const z = (v: number) => ({ PTS_Z: v } as Partial<Player>)
    const me = [...['G', 'G', 'F', 'F', 'C'].map((p) => pl('Ben', p, { PTS: 12 }, z(3))), ...['G', 'F', 'C'].map((p) => pl('Ben', p, { PTS: 6 }, z(0)))]
    const star = pl('Rakip', 'G', { PTS: 30 }, z(9))
    const opp = [star, ...['G', 'F', 'F', 'C', 'C', 'G', 'F'].map((p) => pl('Rakip', p, { PTS: 8 }, z(1)))]
    const others = ['C1', 'C2', 'C3'].flatMap((t, i) => ['G', 'G', 'F', 'F', 'C', 'C', 'G', 'F'].map((p) => pl(t, p, { PTS: 9 + i }, z(1.5))))
    const fa = ['G', 'F', 'C', 'G', 'F', 'C'].map((p) => pl('Free Agent', p, { PTS: 5 }, z(0.5)))
    const r = suggestTrades([...me, ...opp, ...others, ...fa], 'Ben', { mode: 'avg', limit: 200, sizes: ['2-1', '2-2'] })
    // 2 × 3 Z (seviye 0.5 → 2.5 + 2.5) yıldıza (8.5) çok uzak: yıldız hiçbir öneride gelmez
    for (const s of r.items) expect(s.get.some((p) => p.PLAYER_ID === star.PLAYER_ID)).toBe(false)
    // Sınır gevşetilse bile kabul ihtimali düşük görünür
    const loose = suggestTrades([...me, ...opp, ...others, ...fa], 'Ben', { mode: 'avg', limit: 200, sizes: ['2-1'], valueMargin: 100 })
    const withStar = loose.items.find((s) => s.get.some((p) => p.PLAYER_ID === star.PLAYER_ID))
    expect(withStar).toBeTruthy()
    expect(withStar!.valueDelta).toBeLessThan(-3)
    expect(withStar!.acceptProb).toBeLessThan(0.1)
  })
})
