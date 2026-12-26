import { describe, expect, it } from 'vitest'

import type { GameLog, Player } from '../api/types'
import {
  better, buildSnapshot, gamesLeft, newDeviceId, packageCompare, gameCell, gamesAverage, inviteMessage, parseVoteHash, personalLink, snapKeys,
  snapRatioSub, snapTotal, snapVal, teamInjuries, timeLeft, requiredFor, ruleError, ruleRanges, ruleText,
  cellText, dayText, injuryShort, injuryType, leagueBars, liveInjury, pollAnnouncement, positionText, rankShift, shortNames, snapRow, turnoutText, vetoMissing, vetoText,
  durationError, durationText, turnoutSplit, turnoutName, checkText,
} from './vote'

const player = (over: Partial<Player> = {}): Player => ({
  PLAYER_ID: 1, PLAYER_NAME: 'Test', TEAM_ABBREVIATION: 'ATL', FANTASY_TEAM: 'A', POSITION: 'G', TOTAL_Z: 0,
  GP: 10, GP_L15: 5, GP_ROS: 60, GP_REMAINING: 70, GP_MISSED_INJ: 0,
  INJ_STATUS: '', INJ_TYPE: null, INJ_RETURN: null, INJ_NOTE: null,
  PTS: 20, PTS_L15: 25, PTS_TOT: 212, PTS_ROS: 1200, REB: 5, AST: 7, STL: 1, BLK: 0.5, FG3M: 2, TOV: 3,
  FGM: 8, FGA: 16, FTM: 4, FTA: 5, FGM_L15: 9, FGA_L15: 18, FTM_L15: 4, FTA_L15: 4,
  FGM_ROS: 480, FGA_ROS: 960, FTM_ROS: 240, FTA_ROS: 300,
  ...over,
})

const game = (over: Partial<GameLog> = {}): GameLog => ({
  date: '2026-11-25', opp: 'BOS', home: false, wl: 'W', MIN: 34,
  PTS: 28, REB: 2, AST: 12, STL: 1, BLK: 0, FG3M: 4, FGM: 9, FGA: 21, FTM: 6, FTA: 6, TOV: 5, ...over,
})

describe('kişisel link', () => {
  it('adresin # kısmından anahtarı okur', () => {
    expect(parseVoteHash('#oylama/abcdefghijklmnopqrstu-_')).toBe('abcdefghijklmnopqrstu-_')
    expect(parseVoteHash('#oylama')).toBeNull()
    expect(parseVoteHash('#oylama/kisa')).toBeNull()
    expect(parseVoteHash('#oylama/<script>alert(1)</script>xxxxxxxx')).toBeNull()
    expect(parseVoteHash('#oyuncular')).toBeUndefined()
  })

  it('cihaz kimliği base64url ve linkteki anahtarla aynı biçim kuralına uyar', () => {
    const id = newDeviceId(new Uint8Array(16).fill(255))
    expect(id).toBe('_____________________w')
    expect(/^[A-Za-z0-9_-]{16,100}$/.test(newDeviceId())).toBe(true)
    expect(newDeviceId()).not.toBe(newDeviceId())
  })

  it('link ve davet mesajı', () => {
    const link = personalLink('https://site.com', '/', '37808', 'TOKEN123')
    expect(link).toBe('https://site.com/?lig=37808#oylama/TOKEN123')
    expect(inviteMessage('Ahmet', 'Kara Şimşekler', link)).toContain('Merhaba Ahmet, DÜZGÜN LİG takas oylamaları için Kara Şimşekler')
    expect(inviteMessage(null, 'X', link).startsWith('Merhaba,')).toBe(true)
    expect(inviteMessage(null, 'X', link)).toContain('ilk açtığın cihaza')
  })
})

describe('anlık görüntü', () => {
  const cats = ['PTS', 'FG_PCT', 'FT_PCT', 'TOV'] as const

  it('oranların pay/paydası ve GP saklanır', () => {
    expect(snapKeys([...cats]).sort()).toEqual(['FGA', 'FGM', 'FTA', 'FTM', 'GP', 'MIN', 'PTS', 'TOV'])
    const snap = buildSnapshot([player()], [player({ PLAYER_ID: 2, PLAYER_NAME: 'B' })], [], { 1: [game()] }, [...cats])
    const p = snap.sides.a[0]
    expect(p.stats.avg!.PTS).toBe(20)
    expect(p.stats.tot!.PTS).toBe(212)
    expect(p.stats.ros!.PTS).toBe(1200)
    expect(p.stats.avg!.GP).toBe(10)
    expect(p.stats.ros!.GP).toBe(60)
    expect(p.games).toHaveLength(1)
    expect(snap.sides.b[0].games).toEqual([])
    expect(p.injury).toBeNull()
  })

  it('paket toplamı: sayaçlar toplanır, yüzdeler toplam isabet / toplam deneme', () => {
    const snap = buildSnapshot([player(), player({ PLAYER_ID: 2, PTS: 6, FGM: 3, FGA: 4 })], [], [], {}, [...cats])
    const side = snap.sides.a
    expect(snapTotal(side, 'PTS', 'avg')).toBe(26)
    expect(snapTotal(side, 'FG_PCT', 'avg')).toBeCloseTo(11 / 20)  // yüzdelerin ortalaması olsaydı (0.5+0.75)/2
    expect(snapRatioSub(side, 'FG_PCT', 'avg')).toBe('11.0/20.0')
    expect(snapRatioSub(side, 'FG_PCT', 'ros')).toBe('960/1920')
    expect(snapRatioSub(side, 'PTS', 'avg')).toBeNull()
    expect(snapVal(side[1], 'FG_PCT', 'avg')).toBeCloseTo(0.75)
    expect(snapTotal([], 'FG_PCT', 'avg')).toBeNull()
  })

  it('NBA takımındaki diğer sakatlar (takastakiler hariç, Out önce)', () => {
    const all = [
      player({ PLAYER_ID: 1, INJ_STATUS: 'Out' }),
      player({ PLAYER_ID: 3, PLAYER_NAME: 'Zed', INJ_STATUS: 'Day-To-Day' }),
      player({ PLAYER_ID: 4, PLAYER_NAME: 'Abe', INJ_STATUS: 'Out', INJ_RETURN: '2026-12-12', INJ_TYPE: 'Shoulder' }),
      player({ PLAYER_ID: 5, PLAYER_NAME: 'Sağlam' }),
      player({ PLAYER_ID: 6, TEAM_ABBREVIATION: 'BOS', INJ_STATUS: 'Out' }),
    ]
    expect(teamInjuries(all, [all[0]])).toEqual({
      ATL: [
        { name: 'Abe', status: 'Out', type: 'Shoulder', return: '2026-12-12', games_left: 0 },
        { name: 'Zed', status: 'Day-To-Day', type: null, return: null, games_left: null },
      ],
    })
  })
})

describe('maç kayıtları', () => {
  it('hücreler ve son maç ortalaması', () => {
    expect(gameCell(game(), 'FG_PCT')).toBe('9/21')
    expect(gameCell(game(), 'PTS')).toBe('28')
    const avg = gamesAverage([game(), game({ PTS: 12, FGM: 3, FGA: 9 })], ['PTS', 'FG_PCT'])
    expect(avg.PTS).toBe(20)
    expect(avg.FG_PCT).toBeCloseTo(12 / 30)
    expect(gamesAverage([], ['PTS']).PTS).toBeNull()
    // Oynamadığı takım maçı (dnp, 0'lar) ortalamaya girmez
    const zero = game({ dnp: true, MIN: 0, PTS: 0, FGM: 0, FGA: 0 })
    expect(gamesAverage([zero, game(), zero], ['PTS']).PTS).toBe(28)
  })

  it('ortalamaya göre iyi/kötü (TOV ters)', () => {
    expect(better('PTS', 25, 20)).toBe(true)
    expect(better('TOV', 4, 3)).toBe(false)
    expect(better('PTS', 20.01, 20)).toBeNull()
    expect(better('PTS', null, 20)).toBeNull()
  })
})

describe('gösterim', () => {
  it('kalan süre', () => {
    const now = new Date('2026-11-28T12:00:00Z')
    expect(timeLeft('2026-11-29T05:42:00Z', now)).toBe('17 sa 42 dk')
    expect(timeLeft('2026-11-28T12:30:00Z', now)).toBe('30 dk')
    expect(timeLeft('2026-11-28T11:00:00Z', now)).toBe('süre doldu')
  })

  it('güncel sakatlık listeden, oyuncu listede yoksa kayıttan', () => {
    const inj = { status: 'Out', type: null, return: '2026-12-01', note: null, missed: 2 }
    const p = { ...buildSnapshot([player()], [], [], {}, ['PTS']).sides.a[0], injury: inj }
    expect(liveInjury(p, undefined)).toBe(inj)
    expect(liveInjury(p, player())).toBeNull()   // iyileşti
    expect(liveInjury(p, player({ INJ_STATUS: 'Out', INJ_RETURN: '2026-12-10', INJ_GAMES_LEFT: 5 }))).toMatchObject({ return: '2026-12-10', games_left: 5 })
  })
})

describe('sakatlık dönüşü', () => {
  it('kalan maç: takvimden, yoksa tahmini kaçırılacak maç', () => {
    expect(gamesLeft(player({ INJ_STATUS: 'Out', INJ_RETURN: '2026-12-12', INJ_GAMES_LEFT: 6, GP_MISSED_INJ: 6.4 }))).toBe(6)
    expect(gamesLeft(player({ INJ_STATUS: 'Out', INJ_RETURN: '2026-12-12', GP_MISSED_INJ: 2.6 }))).toBe(3)
    expect(gamesLeft(player({ INJ_STATUS: 'Out', GP_MISSED_INJ: 5 }))).toBeNull()       // tarih yok: tahmin gösterilmez
    expect(gamesLeft(player({ INJ_STATUS: 'Out For Season', INJ_GAMES_LEFT: 40 }))).toBeNull()
    expect(gamesLeft(player())).toBeNull()
  })

  it('metin', () => {
    expect(injuryShort({ status: 'Out', games_left: 6 })).toBe('6 maç yok')
    expect(injuryShort({ status: 'Out', games_left: 0 })).toBe('Sonraki maçta dönebilir')
    expect(injuryShort({ status: 'Out', games_left: null })).toBe('Dönüşü belirsiz')
    expect(injuryShort({ status: 'Day-To-Day' })).toBe('Maç günü karar')
    expect(injuryShort({ status: 'Out For Season', games_left: 3 })).toBe('Sezonu kapattı')
    expect([injuryType('Ankle'), injuryType('Lower Leg'), injuryType(null)]).toEqual(['Ayak bileği', 'Lower Leg', ''])
    expect([dayText('2027-01-02'), dayText('2026-12-19', true)]).toEqual(['2 Ocak', '19 Ara'])
  })

  it('anlık görüntüde kalan maç saklanır', () => {
    const p = player({ INJ_STATUS: 'Out', INJ_RETURN: '2026-12-12', INJ_GAMES_LEFT: 4 })
    const snap = buildSnapshot([p], [], [p, player({ PLAYER_ID: 9, PLAYER_NAME: 'Arkadaş', INJ_STATUS: 'Out', INJ_RETURN: '2026-12-20', INJ_GAMES_LEFT: 8 })], {})
    expect(snap.sides.a[0].injury?.games_left).toBe(4)
    expect(snap.team_injuries.ATL[0].games_left).toBe(8)
  })
})

describe('paket karşılaştırması', () => {
  it('kazanan taraf; TOV ve yüzdeler', () => {
    const snap = buildSnapshot(
      [player(), player({ PLAYER_ID: 2, PTS: 6, TOV: 1, FGM: 3, FGA: 4 })],
      [player({ PLAYER_ID: 3, PTS: 30, TOV: 2, FGM: 8, FGA: 20 })], [], {}, ['PTS', 'FG_PCT', 'TOV'])
    const rows = Object.fromEntries(packageCompare(snap.sides.a, snap.sides.b, snap.cats, 'avg').map((r) => [r.cat, r]))
    expect(rows.PTS.a).toBe(26)
    expect(rows.PTS.winner).toBe('b')              // 26 < 30
    expect(rows.TOV.winner).toBe('b')              // 4 > 2: az olan iyi
    expect(rows.FG_PCT.winner).toBe('a')           // 11/20 > 8/20
    expect(rows.FG_PCT.subA).toBe('11.0/20.0')
  })
})

describe('kademeli geçme kuralı', () => {
  const rule = [{ min_votes: 0, approvals: 2 }, { min_votes: 9, approvals: 4 }, { min_votes: 6, approvals: 3 }]
  it('kullanılan oy sayısına göre gereken onay', () => {
    expect([0, 5, 6, 8, 9, 10].map((n) => requiredFor(rule, n))).toEqual([2, 2, 3, 3, 4, 4])
  })
  it('aralıkları ve metni üretir', () => {
    expect(ruleText(rule, 10)).toBe('9-10 oy → 4 onay · 6-8 oy → 3 onay · 0-5 oy → 2 onay')
    expect(ruleText(rule)).toBe('9+ oy → 4 onay · 6-8 oy → 3 onay · 0-5 oy → 2 onay')
    // 4 seçmenli oylamada üst kademeler hiç gerçekleşmez
    expect(ruleRanges(rule, 4)).toEqual([{ from: 0, to: 4, approvals: 2 }])
  })
  it('doğrular', () => {
    expect(ruleError(rule)).toBeNull()
    expect(ruleError([{ min_votes: 5, approvals: 2 }])).toMatch(/0 oydan/)
    expect(ruleError([{ min_votes: 0, approvals: 1 }, { min_votes: 3, approvals: 4 }])).toMatch(/toplanamaz/)
    expect(ruleError([{ min_votes: 0, approvals: 1 }, { min_votes: 0, approvals: 2 }])).toMatch(/Aynı/)
  })
})


describe('oylama süresi ve katılım', () => {
  it('süreyi doğrular ve yazar', () => {
    expect(durationError(24)).toBe('')
    expect(durationError(0.5)).not.toBe('')
    expect(durationError(200)).not.toBe('')
    expect(durationError(NaN)).not.toBe('')
    expect([6, 24, 36, 1.5, 168].map(durationText)).toEqual(['6 saat', '1 gün', '1 gün 12 saat', '1 saat 30 dk', '7 gün'])
  })
  it('katılımı oy kullanan / bekleyen diye ayırır', () => {
    const t = (k: string, at: string | null, name: string | null = null) =>
      ({ team_key: k, team_name: `T${k}`, display_name: name, voted: at !== null, voted_at: at })
    const { voted, waiting } = turnoutSplit([t('1', '2026-12-03T10:00:00Z'), t('2', null), t('3', '2026-12-03T09:00:00Z', 'Ahmet')])
    expect(voted.map((x) => x.team_key)).toEqual(['3', '1'])
    expect(waiting.map(turnoutName)).toEqual(['T2'])
    expect(turnoutName(voted[0])).toBe('Ahmet (T3)')
  })
})

describe('checkText', () => {
  const base = {
    poll_id: 1, passes: true, votes_cast: 5, voter_count: 8, required_approvals: 2,
    checked_at: '2026-12-06T20:00:00Z', league_rule_differs: false, passes_league_rule: null,
  }
  it('geçer/geçmez ve oy durumu, onay sayısı yok', () => {
    const t = checkText(base)
    expect(t.verdict).toContain('GEÇER')
    expect(t.detail).toBe('5/8 oy kullanıldı · bu oy sayısıyla gereken 2 onay')
    expect(t.league).toBeNull()
    expect(checkText({ ...base, passes: false }).verdict).toContain('GEÇMEZ')
  })
  it('ligin kuralı farklıysa ayrıca söyler', () => {
    expect(checkText({ ...base, passes: false, league_rule_differs: true, passes_league_rule: true }).league)
      .toBe('Ligin şu anki kuralıyla: geçer (bu oylama açıldığı kuralla biter)')
  })
})

describe('oylama ekranı', () => {
  const poll = {
    team_a: { team_key: '1', team_name: 'Fırtına', gives: [] }, team_b: { team_key: '2', team_name: 'Boğaz', gives: [] },
    closes_at: '2026-12-27T18:00:00Z', voter_count: 10,
    approval_rule: [{ min_votes: 6, approvals: 3 }, { min_votes: 0, approvals: 2 }],
  }

  it('duyuru gereken onayı oylamanın kuralından yazar', () => {
    const text = pollAnnouncement(poll)
    expect(text).toContain('Fırtına ⇄ Boğaz')
    expect(text).toContain('6-10 oy → 3 onay · 0-5 oy → 2 onay')
  })

  it('kısa adlar: ek atılır, çakışan soyadına baş harf', () => {
    expect(shortNames(['Jaren Jackson Jr.', 'Shai Gilgeous-Alexander'])).toEqual(['Jackson', 'Gilgeous-Alexander'])
    expect(shortNames(['Jalen Williams', 'Mark Williams', 'Luka Dončić'])).toEqual(['J. Williams', 'M. Williams', 'Dončić'])
    expect(positionText('G-F')).toBe('Guard / Forvet')
    expect(positionText('PG,SG')).toBe('PG / SG')
  })

  it('katılım metni', () => {
    expect([0, 1, 3, 6, 7, 9].map((n) => turnoutText(n, 10))).toEqual([
      '10 kişiden henüz oy veren yok', "10 kişiden 1'i oy verdi", "10 kişiden 3'ü oy verdi", "10 kişiden 6'sı oy verdi",
      "10 kişiden 7'si oy verdi", "10 kişiden 9'u oy verdi"])
    expect(turnoutText(10, 12)).toBe("12 kişiden 10'u oy verdi")
    expect(turnoutText(10, 10)).toBe('Herkes oy verdi')
  })

  it('veto: sebep zorunlu, "Diğer" açıklama ister', () => {
    expect(vetoMissing(null, 'yazı')).toBe('Önce sebep seç')
    expect(vetoMissing('other', '  ')).toBe('Önce sebebini yaz')
    expect(vetoMissing('other', 'x')).toBeNull()
    expect(vetoMissing('injury', '')).toBeNull()
    expect(vetoText(poll, 'side_b', 'çok fark var')).toBe('Boğaz fazla kazanıyor · “çok fark var”')
    expect(vetoText(poll, 'balance', null)).toBe('Lig dengesi bozuluyor')
    expect(vetoText(poll, 'other', 'x')).toBe('“x”')
    expect(vetoText(poll, null, 'eski oy')).toBe('“eski oy”')
  })

  it('toplam görünümü; eski oylamada ortalama × maç', () => {
    const p = buildSnapshot([player()], [], [], {}, ['PTS', 'FG_PCT']).sides.a[0]
    expect(cellText(snapVal(p, 'PTS', 'tot'), 'PTS', 'tot')).toBe('212')
    const old = { ...p, stats: { avg: p.stats.avg, ros: p.stats.ros } }
    expect(snapRow(old, 'tot')).toMatchObject({ GP: 10, PTS: 200, FGM: 80 })
    expect(cellText(snapVal(old, 'FG_PCT', 'tot'), 'FG_PCT', 'tot')).toBe('50.0')
  })

  it('lig sırası ortalaması', () => {
    const rows = (pairs: number[][]) => pairs.map(([rankBefore, rankAfter]) => ({ rankBefore, rankAfter }))
    expect(rankShift(rows([[4, 5], [8, 7]]))).toMatchObject({ before: 6, after: 6, good: null })
    expect(rankShift(rows([[4, 3], [8, 8]]))).toMatchObject({ after: 5.5, good: true, text: 'Lig sırası biraz iyileşiyor' })
    expect(rankShift(rows([[4, 6], [8, 9]]))).toMatchObject({ good: false, text: 'Lig sırası belirgin şekilde kötüleşiyor' })
    expect(rankShift([])).toBeNull()
  })

  it('lig tablosu: sıra, ortak çubuk ölçeği, TOV ters', () => {
    const league = [
      { team: 'A', now: { PTS: 100, TOV: 10 }, after: { PTS: 90, TOV: 14 } },
      { team: 'B', now: { PTS: 90, TOV: 14 }, after: { PTS: 100, TOV: 10 } },
      { team: 'C', now: { PTS: 95, TOV: null }, after: { PTS: 95, TOV: null } },
    ]
    const pts = leagueBars(league, 'PTS')
    expect(pts.now.map((t) => [t.team, t.rank, t.bar])).toEqual([['A', 1, 100], ['C', 2, 60], ['B', 3, 20]])
    expect(pts.after.map((t) => t.team)).toEqual(['B', 'C', 'A'])
    expect(leagueBars(league, 'TOV').now.map((t) => [t.team, t.rank, t.bar])).toEqual([['A', 1, 100], ['B', 2, 20], ['C', 3, 0]])
  })
})
