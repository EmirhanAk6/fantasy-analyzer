import { describe, expect, it } from 'vitest'

import type { Player } from '../api/types'
import {
  activeOverrides, applyTrade, countsForTeam, currentZ, fantasyTeams, fmtVal, formTrend, leagueRank, statVal, teamRoster, teamTotals, tradeCategories,
  tradeImpact, heatClass, rankColor, isExpected, rawVal, expectedTitle,
  availabilitySummary, bridgeText, dropCandidates, toggleDrop, DEFAULT_CATS, DEFAULT_INCLUSION, countedOnly, leagueRows, leagueShift, showInclusionToggle, toggleOverride, ilEligible, rosterCapacity,
} from './stats'

const player = (over: Partial<Player> = {}): Player => ({
  PLAYER_ID: 1, PLAYER_NAME: 'Test', TEAM_ABBREVIATION: 'TST', FANTASY_TEAM: 'Free Agent',POSITION: 'G', TOTAL_Z: 0,
  GP: 10, GP_L15: 5, GP_ROS: 60, GP_REMAINING: 70, GP_MISSED_INJ: 0,
  INJ_STATUS: '', INJ_TYPE: null, INJ_RETURN: null, INJ_NOTE: null,
  PTS: 20, PTS_L15: 25, PTS_TOT: 200, PTS_ROS: 1200,
  PTS_Z: 1, REB_Z: 0.5, AST_Z: 0, STL_Z: 0, BLK_Z: 0, FG3M_Z: 0, FG_PCT_Z: 0, FT_PCT_Z: 0, TOV_Z: -0.5,
  PTS_Z_L15: 2, REB_Z_L15: 0.5, AST_Z_L15: 0, STL_Z_L15: 0, BLK_Z_L15: 0, FG3M_Z_L15: 0, FG_PCT_Z_L15: 0, FT_PCT_Z_L15: 0, TOV_Z_L15: -0.5,
  FGM: 8, FGA: 16, FTM: 4, FTA: 5,
  ...over,
})

describe('stats', () => {
  it('statVal görünüme göre doğru sütunu okur', () => {
    const p = player()
    expect(statVal(p, 'PTS', 'avg')).toBe(20)
    expect(statVal(p, 'PTS', 'l15')).toBe(25)
    expect(statVal(p, 'PTS', 'tot')).toBe(200)
    expect(statVal(p, 'PTS', 'ros')).toBe(1200)
    expect(statVal(p, 'YOK', 'avg')).toBe(0)
  })

  it('currentZ punt kategorilerini dışarıda bırakır', () => {
    const p = player()
    expect(currentZ(p, [], 'avg')).toBe(1)
    expect(currentZ(p, ['PTS'], 'avg')).toBe(0)
    expect(currentZ(p, [], 'l15')).toBe(2)
  })

  it('formTrend son 15 günde maç yoksa null', () => {
    expect(formTrend(player({ GP_L15: 0 }), [])).toBeNull()
    expect(formTrend(player(), [])).toBeCloseTo(1)
  })

  it('fmtVal maç başında ondalık, toplamda tam sayı', () => {
    expect(fmtVal(12.345, 'avg')).toBe('12.3')
    expect(fmtVal(12.6, 'tot')).toBe('13')
  })

  it('Z ısı tonu ve sıra rengi eşikleri', () => {
    expect(heatClass(2)).toBe('fp-heat fp-heat-p2')
    expect(heatClass(0.6)).toBe('fp-heat fp-heat-p1')
    expect(heatClass(0)).toBe('fp-heat')
    expect(heatClass(-0.6)).toBe('fp-heat fp-heat-n1')
    expect(heatClass(-2)).toBe('fp-heat fp-heat-n2')
    expect(rankColor(1, 12)).toBe('var(--fp-good)')
    expect(rankColor(6, 12)).toBe('inherit')
    expect(rankColor(12, 12)).toBe('var(--fp-bad)')
  })

  it('takas: TOV azalması iyi, yüzdeler isabet/denemeden', () => {
    const a = [player({ TOV: 1, FGM: 10, FGA: 20 })]
    const b = [player({ TOV: 3, FGM: 5, FGA: 20 })]
    const rows = tradeCategories(a, b, 'avg')
    expect(rows.find((r) => r.label === 'TOV')!.good).toBe(true)
    const fg = rows.find((r) => r.label === 'FG%')!
    expect(fg.a).toBe('50.0%')
    expect(fg.diff).toBe('+25.0 puan')
    expect(rows.find((r) => r.label === 'PTS')!.good).toBeNull()
  })

  it('fantasyTeams Free Agent hariç takımları tekil ve sıralı döner', () => {
    const ps = [player({ FANTASY_TEAM: 'Zeta' }), player({ FANTASY_TEAM: 'Alfa' }), player({ FANTASY_TEAM: 'Zeta' }), player()]
    expect(fantasyTeams(ps)).toEqual(['Alfa', 'Zeta'])
  })

  it('teamRoster takımın oyuncularını Z-skora göre sıralar', () => {
    const ps = [
      player({ PLAYER_ID: 1, FANTASY_TEAM: 'Alfa', PTS_Z: 0.5 }),
      player({ PLAYER_ID: 2, FANTASY_TEAM: 'Beta', PTS_Z: 5 }),
      player({ PLAYER_ID: 3, FANTASY_TEAM: 'Alfa', PTS_Z: 2 }),
    ]
    expect(teamRoster(ps, 'Alfa', [], 'avg').map((p) => p.PLAYER_ID)).toEqual([3, 1])
    expect(teamRoster(ps, '', [], 'avg')).toEqual([])
  })

  describe('takas sonrası takım durumu', () => {
    const league = () => [
      player({ PLAYER_ID: 1, FANTASY_TEAM: 'Ben', PTS: 10, TOV: 1, PTS_Z: 0 }),
      player({ PLAYER_ID: 2, FANTASY_TEAM: 'Ben', PTS: 30, TOV: 4, PTS_Z: 3 }),
      player({ PLAYER_ID: 3, FANTASY_TEAM: 'Rakip', PTS: 25, TOV: 2, PTS_Z: 2 }),
      player({ PLAYER_ID: 4, FANTASY_TEAM: 'Rakip', PTS: 5, TOV: 1, PTS_Z: -1 }),
      player({ PLAYER_ID: 5, FANTASY_TEAM: 'Ucuncu', PTS: 30, TOV: 2, PTS_Z: 2 }),
      player({ PLAYER_ID: 6, PTS: 50 }),
    ]

    it('applyTrade oyuncuları karşı takıma taşır, hedef yoksa yerinde bırakır', () => {
      const after = applyTrade(league(), [3], [2], 'Ben', 'Rakip')
      expect(after.find((p) => p.PLAYER_ID === 3)!.FANTASY_TEAM).toBe('Ben')
      expect(after.find((p) => p.PLAYER_ID === 2)!.FANTASY_TEAM).toBe('Rakip')
      expect(applyTrade(league(), [3], [2], 'Ben', '').find((p) => p.PLAYER_ID === 2)!.FANTASY_TEAM).toBe('Ben')
    })

    it('teamTotals ve leagueRank (TOV az olan iyi)', () => {
      const ps = league()
      const all = fantasyTeams(ps).map((t) => teamTotals(ps, t, [], 'avg'))
      expect(teamTotals(ps, 'Ben', [], 'avg').cats.PTS).toBe(40)
      expect(leagueRank(all, 'Ben', 'PTS')).toBe(1)
      expect(leagueRank(all, 'Ben', 'TOV')).toBe(3)
      expect(leagueRank(all, 'Ucuncu', 'TOV')).toBe(1)
    })

  

  it('leagueShift bütün takımları verir; iki tarafın değeri tradeImpact ile aynı, diğerleri değişmez', () => {
    const shift = leagueShift(league(), [3], [2], 'Ben', 'Rakip')
    expect(shift.map((t) => t.team)).toEqual(fantasyTeams(league()))
    const impact = tradeImpact(league(), [3], [2], 'Ben', 'Rakip', [], 'avg')
    for (const t of shift) {
      const i = impact.find((x) => x.team === t.team)
      expect(t.after).toEqual(i ? i.after.cats : t.now)
    }
  })

  it('tradeImpact önce/sonra, sıra ve kadro değişimini verir', () => {
      const [me, other] = tradeImpact(league(), [3], [2], 'Ben', 'Rakip', [], 'avg')
      expect(me.team).toBe('Ben')
      expect(other.team).toBe('Rakip')
      const pts = me.rows.find((r) => r.cat === 'PTS')!
      expect([pts.before, pts.after, pts.diff, pts.good]).toEqual(['40.0', '35.0', '-5.0', false])
      expect([pts.rankBefore, pts.rankAfter]).toEqual([1, 1])
      const tov = me.rows.find((r) => r.cat === 'TOV')!
      expect(tov.good).toBe(true)
      expect(me.roster.find((r) => r.player.PLAYER_ID === 3)!.incoming).toBe(true)
      expect(me.outgoing.map((p) => p.PLAYER_ID)).toEqual([2])
      expect(me.leagueSize).toBe(3)
    })

    it('iki takımla art arda takas: verilenler kendi hedef takımlarına gider', () => {
      // Rakip'ten 3'ü al, 1'i Rakip'e ver; Ucuncu'dan 5'i al, 2'yi Ucuncu'ya ver (şu an seçili karşı takım Ucuncu)
      const giveTo = { 1: 'Rakip' }
      const after = applyTrade(league(), [3, 5], [1, 2], 'Ben', 'Ucuncu', giveTo)
      const team = (id: number) => after.find((p) => p.PLAYER_ID === id)!.FANTASY_TEAM
      expect([team(1), team(2), team(3), team(5)]).toEqual(['Rakip', 'Ucuncu', 'Ben', 'Ben'])

      const res = tradeImpact(league(), [3, 5], [1, 2], 'Ben', 'Ucuncu', [], 'avg', giveTo)
      expect(res.map((r) => r.team).sort()).toEqual(['Ben', 'Rakip', 'Ucuncu'])
      const size = (t: string) => res.find((r) => r.team === t)!
      expect([size('Ben').before.players, size('Ben').after.players]).toEqual([2, 2])
      expect([size('Rakip').before.players, size('Rakip').after.players]).toEqual([2, 2])
      expect([size('Ucuncu').before.players, size('Ucuncu').after.players]).toEqual([1, 1])
      expect(size('Rakip').after.cats.PTS).toBe(15) // 4 (5) + 1 (10)
    })

    it('sakat oyuncular lig karşılaştırmasıyla aynı kurala göre takım toplamına katılmaz', () => {
      const longOut = player({ PLAYER_ID: 10, FANTASY_TEAM: 'Ben', PTS: 30, PTS_ROS: 300, GP_MISSED_INJ: 10, INJ_STATUS: 'Out' })
      const dayToDay = player({ PLAYER_ID: 11, FANTASY_TEAM: 'Ben', PTS: 10, PTS_ROS: 600, GP_MISSED_INJ: 2, INJ_STATUS: 'Out' })
      const healthy = player({ PLAYER_ID: 12, FANTASY_TEAM: 'Ben', PTS: 20, PTS_ROS: 1200 })
      // 0,5–3 maç kaçıracak Out oyuncu sayılır, 3'ten fazlası sayılmaz
      expect([countsForTeam(longOut), countsForTeam(dayToDay), countsForTeam({ ...dayToDay, GP_MISSED_INJ: 3 }), countsForTeam(healthy)])
        .toEqual([false, true, true, true])

      const ps = [longOut, dayToDay, healthy]
      const avg = teamTotals(ps, 'Ben', [], 'avg')
      expect([avg.cats.PTS, avg.z, avg.players, avg.excluded]).toEqual([30, 2, 3, 1])
      // Kalan sezon da aynı seçimle: uzun süreli sakat varsayılan olarak çıkar
      const ros = teamTotals(ps, 'Ben', [], 'ros')
      expect([ros.cats.PTS, ros.z]).toEqual([1800, 2])

      const [me] = tradeImpact(ps, [], [], 'Ben', '', [], 'avg')
      expect(me.roster.find((r) => r.player.PLAYER_ID === 10)!.counted).toBe(false)
      expect(me.roster.find((r) => r.player.PLAYER_ID === 12)!.counted).toBe(true)
    })

    it('Free Agent tarafı için sadece benim takımım döner', () => {
      const res = tradeImpact(league(), [6], [1], 'Ben', 'Free Agent', [], 'avg')
      expect(res.map((r) => r.team)).toEqual(['Ben'])
      expect(res[0].after.cats.PTS).toBe(80)
    })
  })
})

describe('beklenen ortalama', () => {
  it('isExpected sadece EXP_W < 1 ise', () => {
    expect(isExpected(player())).toBe(false)
    expect(isExpected(player({ EXP_W: 1 }))).toBe(false)
    expect(isExpected(player({ EXP_W: 0.04 }))).toBe(true)
  })

  it('rawVal harmanlanmışsa ham değeri döner', () => {
    const p = player({ GP: 1, EXP_W: 0.04, PREV_GP: 70, PTS: 18.3, PTS_RAW: 2 })
    expect(rawVal(p, 'PTS')).toBe(2)
    expect(rawVal(player(), 'PTS')).toBe(20)
    expect(rawVal(player(), 'YOK')).toBeNull()
    expect(expectedTitle(p)).toBe('Bu sezon 1 maç: ortalama %4 bu sezon + %96 geçen sezon (70 maç)')
  })
})

describe('ortalamaya katılma seçimleri', () => {
  const longOut = player({ PLAYER_ID: 1, FANTASY_TEAM: 'Ben', GP_MISSED_INJ: 10, INJ_STATUS: 'Out', PTS: 20, PTS_ROS: 100 })
  const healthy = player({ PLAYER_ID: 2, FANTASY_TEAM: 'Ben', PTS: 10, PTS_ROS: 600 })
  const rival = player({ PLAYER_ID: 3, FANTASY_TEAM: 'Rakip', PTS: 25, PTS_ROS: 650 })
  const ps = [longOut, healthy, rival]

  it('genel anahtar uzun süreli sakatı katar, elle seçim kuraldan önce gelir', () => {
    expect(countsForTeam(longOut, DEFAULT_INCLUSION)).toBe(false)
    expect(countsForTeam(longOut, { includeInjured: true, overrides: {} })).toBe(true)
    expect(countsForTeam(longOut, { includeInjured: true, overrides: { 1: false } })).toBe(false)
    expect(countsForTeam(healthy, { includeInjured: false, overrides: { 2: false } })).toBe(false)
  })

  it('elle seçim ayarı kapalıyken seçimler hesaba girmez, sadece kural geçerli', () => {
    const saved = { 1: true, 2: false }
    const off = { includeInjured: false, overrides: activeOverrides(false, saved) }
    expect([countsForTeam(longOut, off), countsForTeam(healthy, off)]).toEqual([false, true])
    const on = { includeInjured: false, overrides: activeOverrides(true, saved) }
    expect([countsForTeam(longOut, on), countsForTeam(healthy, on)]).toEqual([true, false])
    expect(saved).toEqual({ 1: true, 2: false })
  })

  it('toggleOverride kuralla aynı değere dönünce elle seçimi siler', () => {
    const on = toggleOverride(DEFAULT_INCLUSION, longOut)
    expect(on).toEqual({ 1: true })
    expect(toggleOverride({ includeInjured: false, overrides: on }, longOut)).toEqual({})
  })

  it('teamTotals ve leagueRows seçimleri hem maç başına hem kalan sezona uygular', () => {
    expect(teamTotals(ps, 'Ben', [], 'avg').cats.PTS).toBe(10)
    const inc = { includeInjured: true, overrides: {} }
    expect(teamTotals(ps, 'Ben', [], 'avg', DEFAULT_CATS, inc).cats.PTS).toBe(30)
    // Kalan sezon: varsayılan kuralda uzun süreli sakat çıkar, anahtar ya da Σ ile katılır
    expect(teamTotals(ps, 'Ben', [], 'ros').cats.PTS).toBe(600)
    expect(teamTotals(ps, 'Ben', [], 'ros', DEFAULT_CATS, inc).cats.PTS).toBe(700)
    expect(teamTotals(ps, 'Ben', [], 'ros', DEFAULT_CATS, { includeInjured: false, overrides: { 1: true } }).cats.PTS).toBe(700)
    expect(teamTotals(ps, 'Ben', [], 'ros', DEFAULT_CATS, { includeInjured: true, overrides: { 2: false } }).cats.PTS).toBe(100)
    expect(leagueRows(ps, ['Ben', 'Rakip'], [], 'ros', DEFAULT_CATS, inc).find((r) => r.team === 'Ben')!.gpRos).toBe(120)
    expect(countedOnly(ps, { includeInjured: false, overrides: { 2: false } }).map((p) => p.PLAYER_ID)).toEqual([3])

    const before = leagueRows(ps, ['Ben', 'Rakip'], [], 'avg')
    expect(before.find((r) => r.team === 'Ben')).toMatchObject({ players: 1, excludedIds: [1], ranks: { PTS: 2 } })
    const after = leagueRows(ps, ['Ben', 'Rakip'], [], 'avg', DEFAULT_CATS, inc)
    expect(after.find((r) => r.team === 'Ben')).toMatchObject({ players: 2, excludedIds: [], ranks: { PTS: 1 } })
  })

  it('showInclusionToggle: takımdaki sakat ya da elle seçilmiş oyuncu', () => {
    expect(showInclusionToggle(longOut)).toBe(true)
    expect(showInclusionToggle(healthy)).toBe(false)
    expect(showInclusionToggle(healthy, { includeInjured: false, overrides: { 2: false } })).toBe(true)
    expect(showInclusionToggle({ ...longOut, FANTASY_TEAM: 'Free Agent' })).toBe(false)
  })
})

describe('oynama oranı dökümü', () => {
  it('model verisiyle tam döküm, yoksa sadece oran', () => {
    expect(availabilitySummary(player())).toBeNull()
    expect(availabilitySummary(player({ AVAILABILITY: 0.88 }))).toBe('tahmini oynama oranı %88')
    const p = player({
      AVAILABILITY: 0.88, AV_HIST_GP: 140, AV_HIST_TEAM_GP: 164, AV_SERIOUS_N: 1, AV_SERIOUS_GP: 28,
      AV_B2B: 0.65, AV_OTHER: 0.92, AV_END: 0.7,
    })
    expect(availabilitySummary(p)).toBe(
      'Son 2 sezon 140/164 maç · yok sayılan ciddi seri: 1 (28 maç) · back-to-back 2. gece %65 · diğer maçlar %92 · sezon sonu %70 · tahmini oynama oranı %88',
    )
    expect(availabilitySummary(player({ AVAILABILITY: 0.8, AV_HIST_GP: 0, AV_HIST_TEAM_GP: 0, AV_SERIOUS_N: 0, AV_B2B: 0.8, AV_OTHER: 0.9, AV_END: 0.85 })))
      .toMatch(/^Son 2 sezonda maç yok/)
  })
})

describe('kadro sınırı', () => {
  // 4 kişilik kadro, sınır 3: uzun süreli sakat yıldız (Σ ✗ ama yer kaplar) + yerine alınan zayıf oyuncu
  const star = player({ PLAYER_ID: 1, FANTASY_TEAM: 'Ben', PTS: 30, PTS_ROS: 900, PTS_Z: 3, GP_MISSED_INJ: 20, GP_REMAINING: 60, INJ_STATUS: 'Out' })
  const a = player({ PLAYER_ID: 2, FANTASY_TEAM: 'Ben', PTS: 20, PTS_ROS: 1200, PTS_Z: 1 })
  const b = player({ PLAYER_ID: 3, FANTASY_TEAM: 'Ben', PTS: 15, PTS_ROS: 900, PTS_Z: 0.5 })
  const fill = player({ PLAYER_ID: 4, FANTASY_TEAM: 'Ben', PTS: 5, PTS_ROS: 300, PTS_Z: -1, REB_Z: 0, TOV_Z: 0 })
  const ps = [star, a, b, fill]
  const inc = { includeInjured: false, overrides: {}, rosterLimit: 3 }

  it('kapalıyken değişiklik yok', () => {
    expect(teamTotals(ps, 'Ben', [], 'avg').cats.PTS).toBe(40)
    expect(teamTotals(ps, 'Ben', [], 'avg').dropped).toEqual([])
  })

  it('Σ ✗ sakat yer kaplamaz (IL gibi); Σ ✓ yapılınca en düşük Z\'li çıkar ve sakat dönene kadar köprü olur', () => {
    const off = teamTotals(ps, 'Ben', [], 'avg', DEFAULT_CATS, inc)
    expect([off.cats.PTS, off.dropped.length]).toEqual([40, 0])

    const withStar = { ...inc, overrides: { 1: true } }
    const avg = teamTotals(ps, 'Ben', [], 'avg', DEFAULT_CATS, withStar)
    expect(avg.cats.PTS).toBe(65)
    expect(avg.dropped.map((d) => [d.player.PLAYER_ID, d.forPlayer?.PLAYER_ID, d.bridge])).toEqual([[4, 1, 20 / 60]])
    expect(teamTotals(ps, 'Ben', [], 'ros', DEFAULT_CATS, withStar).cats.PTS).toBeCloseTo(3000 + 300 * (20 / 60))
    const row = leagueRows(ps, ['Ben'], [], 'ros', DEFAULT_CATS, withStar)[0]
    expect(row.excludedIds).toEqual([4])
    expect(bridgeText(avg.dropped[0])).toBe('Test: kadro sınırı, Test dönene kadar köprü (kalan sezona ~%33 payla katılır)')
  })

  it('takas sınırı aşınca çıkan oyuncu ve farkın sınırdan gelen kısmı gösterilir', () => {
    const c = player({ PLAYER_ID: 6, FANTASY_TEAM: 'Ben', PTS: 8, PTS_Z: 0.2 })
    const r = player({ PLAYER_ID: 7, FANTASY_TEAM: 'Rakip', PTS: 25, PTS_Z: 2 })
    const x = player({ PLAYER_ID: 8, FANTASY_TEAM: 'Rakip', PTS: 12, PTS_Z: 0.5 })
    const all = [a, b, c, r, x]
    const [me] = tradeImpact(all, [7], [], 'Ben', 'Rakip', [], 'avg', {}, DEFAULT_CATS, inc)
    expect(me.limitChanges.nowDropped.map((p) => p.PLAYER_ID)).toEqual([6])
    const pts = me.rows.find((row) => row.cat === 'PTS')!
    expect([pts.diff, pts.limitEffect]).toEqual(['+17.0', '-8.0'])
  })

  it('sınırla çıkanlar takastan etkilenmiyorsa ✂ etkisi yok (oranlarda kalıntı da yok)', () => {
    const c = player({ PLAYER_ID: 6, FANTASY_TEAM: 'Ben', PTS: 8, PTS_Z: -3, FGM: 1, FGA: 9 })
    const d = player({ PLAYER_ID: 9, FANTASY_TEAM: 'Ben', PTS: 9, PTS_Z: 0.1 })
    const r = player({ PLAYER_ID: 7, FANTASY_TEAM: 'Rakip', PTS: 25, PTS_Z: 2, FGM: 10, FGA: 15 })
    const g = player({ PLAYER_ID: 10, FANTASY_TEAM: 'Ben', PTS: 11, PTS_Z: 0.3, FGM: 2, FGA: 8 })
    // Ben 5 kişi, sınır 4: c (en düşük Z) takastan önce ve sonra çıkan oyuncu
    const all = [a, b, c, d, g, r]
    const [me] = tradeImpact(all, [7], [10], 'Ben', 'Rakip', [], 'avg', {}, DEFAULT_CATS, { ...inc, rosterLimit: 4 })
    expect(me.limitChanges).toEqual({ nowDropped: [], restored: [] })
    expect(me.rows.every((row) => row.limitEffect === null)).toBe(true)
  })

  it('sakat yoksa çıkan oyuncu ROS\'a hiç katılmaz; takas sonrası kadro da sınırlanır', () => {
    const healthy = [a, b, fill, player({ PLAYER_ID: 5, FANTASY_TEAM: 'Ben', PTS: 10, PTS_ROS: 600, PTS_Z: 0 })]
    const ros = teamTotals(healthy, 'Ben', [], 'ros', DEFAULT_CATS, inc)
    expect([ros.cats.PTS, ros.dropped[0].bridge]).toEqual([2700, 0])
    const [me] = tradeImpact(healthy, [], [], 'Ben', '', [], 'avg', {}, DEFAULT_CATS, inc)
    expect(me.roster.find((r) => r.player.PLAYER_ID === 4)).toMatchObject({ counted: false, dropped: { bridge: 0 } })
  })
})

describe('kadro sınırı: bırakılacak oyuncu seçimi', () => {
  // Z: 1..7 → PLAYER_ID ile artar; sınır 4 → 3 oyuncu çıkar
  const ben = [1, 2, 3, 4, 5, 6, 7].map((n) => player({ PLAYER_ID: n, FANTASY_TEAM: 'Ben', PTS: n, PTS_ROS: n * 100, PTS_Z: n }))
  const inc = { includeInjured: true, overrides: {}, rosterLimit: 4 }
  const out = (ps: Player[], dropPicks = {}) => teamTotals(ps, 'Ben', [], 'avg', DEFAULT_CATS, { ...inc, dropPicks }).dropped.map((d) => d.player.PLAYER_ID)

  it('en kötü 5 aday; kalsın denenin yerine sıradaki çıkar, seçilen çıkar, sayı değişmez', () => {
    const cand = dropCandidates(ben, ben.slice(0, 3), inc, []).map((p) => p.PLAYER_ID)
    expect(cand).toEqual([1, 2, 3, 4, 5])
    expect(out(ben)).toEqual([1, 2, 3])
    const keep3 = toggleDrop(undefined, 3, [1, 2, 3], cand)
    expect(out(ben, { Ben: keep3 })).toEqual([1, 2, 4])
    const drop5 = toggleDrop(keep3, 5, [1, 2, 4], cand)
    expect(out(ben, { Ben: drop5 })).toEqual([1, 2, 5])
    // Başka takımın seçimi etkilemez
    expect(out(ben, { Rakip: drop5 })).toEqual([1, 2, 3])
    // Üst üste "kalsın": çıkanlar hep adaylardan
    let pick = drop5
    for (const id of [1, 2, 3, 4]) {
      const now = out(ben, { Ben: pick })
      if (now.includes(id)) pick = toggleDrop(pick, id, now, cand)
    }
    expect(out(ben, { Ben: pick }).every((id) => cand.includes(id))).toBe(true)
    // Listede olmayan eski seçim yeni seçimi engellemez
    expect(toggleDrop({ drop: [98, 99], keep: [97] }, 5, [1, 2, 3], cand)).toEqual({ drop: [5], keep: [] })
  })

  it('takastan önce ve sonra aynı seçim: fark sadece takastan', () => {
    const r = player({ PLAYER_ID: 8, FANTASY_TEAM: 'Rakip', PTS: 20, PTS_Z: 9 })
    const all = [...ben, r]
    const pts = (dropPicks = {}) => tradeImpact(all, [8], [1], 'Ben', 'Rakip', [], 'avg', {}, DEFAULT_CATS, { ...inc, dropPicks })[0].rows.find((x) => x.cat === 'PTS')!
    // Otomatik: verilen 1 zaten sayılmıyordu, yerine 4 çıkar
    expect([pts().diff, pts().limitEffect]).toEqual(['+16.0', '-3.0'])
    const same = pts({ Ben: { drop: [2, 3, 5], keep: [4] } })
    expect([same.diff, same.limitEffect]).toEqual(['+19.0', null])
  })

  it('köprü: çıkanların en iyisi en geç dönecek sakatla eşleşir, sakat yetmezse en zayıf hiç katılmaz', () => {
    const ps = ben.map((p) => (p.PLAYER_ID === 7 ? { ...p, GP_MISSED_INJ: 30, GP_REMAINING: 60 } : p.PLAYER_ID === 6 ? { ...p, GP_MISSED_INJ: 6, GP_REMAINING: 60 } : p))
    const { dropped } = teamTotals(ps, 'Ben', [], 'ros', DEFAULT_CATS, inc)
    expect(dropped.map((d) => [d.player.PLAYER_ID, d.forPlayer?.PLAYER_ID ?? null, d.bridge])).toEqual([[1, null, 0], [2, 6, 0.1], [3, 7, 0.5]])
  })
})

describe('kadro kapasitesi (lig ayarı)', () => {
  const slots = { active: 13, il: 3, positions: [], il_statuses: ['Injured (IL-eligible)', 'Out (short-term injury)', 'Out For Season', 'Questionable', 'Doubtful'] }
  const p = (over: Partial<Player>) => player({ FANTASY_TEAM: 'Ben', ...over })

  it('IL uygunluğu ligin durumlarına göre', () => {
    const dtd = p({ INJ_STATUS: 'Day-To-Day', GP_MISSED_INJ: 1 })
    const outShort = p({ INJ_STATUS: 'Out', GP_MISSED_INJ: 2 })
    const outLong = p({ INJ_STATUS: 'Out', GP_MISSED_INJ: 20 })
    const healthy = p({})
    expect([dtd, outShort, outLong, healthy].map((x) => ilEligible(x, slots.il_statuses))).toEqual([true, true, true, false])
    // Sadece uzun süreli sakatlar (Yahoo varsayılanına yakın) ya da durumlar okunamadıysa
    expect([dtd, outShort, outLong].map((x) => ilEligible(x, ['Injured (IL-eligible)', 'Out For Season']))).toEqual([false, false, true])
    expect([dtd, outShort, outLong].map((x) => ilEligible(x, []))).toEqual([false, false, true])
  })

  it('kapasite = aktif yer + IL\'e konabilecekler (en fazla IL yeri)', () => {
    const roster = [...Array(12)].map(() => p({})).concat([p({ INJ_STATUS: 'Day-To-Day' })])
    expect(rosterCapacity(roster, 13, slots)).toBe(14)
    expect(rosterCapacity(roster, 13, { ...slots, il_statuses: ['Out For Season'] })).toBe(13)
    const fourHurt = [...Array(4)].map(() => p({ INJ_STATUS: 'Out', GP_MISSED_INJ: 20 }))
    expect(rosterCapacity(fourHurt, 13, slots)).toBe(16)
    // Lig ayarı yoksa toplama katılmayan (uzun süreli sakat) her oyuncu IL sayılır
    expect(rosterCapacity(fourHurt, 14, null)).toBe(18)
  })
})
