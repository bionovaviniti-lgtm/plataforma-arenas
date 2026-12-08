import { describe, it, expect } from 'vitest';
import { planGroupSizes, distributeRandom, distributeSeeded, validateManualGroups, groupName } from '../src/domain/groups.js';
import { roundRobin, matchCount } from '../src/domain/roundRobin.js';
import { rotatingSchedule, isRotatingSizeSupported } from '../src/domain/rotating.js';
import { normalizeResult } from '../src/domain/results.js';
import { computeStandings } from '../src/domain/standings.js';
import { buildBracket, seedPositions, knockoutPlacements, seedQualifiers } from '../src/domain/knockout.js';
import { finalPlacements } from '../src/domain/placement.js';
import { pointsFor, validateScoringRule, pickScoringRule, DEFAULT_PLACEMENTS } from '../src/domain/scoring.js';
import { computeRanking } from '../src/domain/ranking.js';

const ids = (n) => Array.from({ length: n }, (_, i) => i + 1);
const res = (a, b) => normalizeResult({ sets: [{ a, b }] });

describe('tamanhos dos grupos', () => {
  it('divide sem grupos desnecessariamente desiguais', () => {
    expect(planGroupSizes(16, { target: 4 })).toEqual([4, 4, 4, 4]);
    expect(planGroupSizes(20, { target: 5 })).toEqual([5, 5, 5, 5]);
    expect(planGroupSizes(18, { target: 4 })).toEqual([5, 5, 4, 4]);
    expect(planGroupSizes(9, { target: 4 })).toEqual([5, 4]);
    expect(planGroupSizes(7, { target: 4 })).toEqual([4, 3]);
    expect(planGroupSizes(10, { target: 4 })).toEqual([5, 5]);
    expect(planGroupSizes(11, { target: 4 })).toEqual([4, 4, 3]);
  });
  it('para qualquer total válido a diferença entre grupos é no máximo 1', () => {
    for (let n = 3; n <= 60; n++) {
      const sizes = planGroupSizes(n, { target: 4, minSize: 3, maxSize: 5 });
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      sizes.forEach((s) => expect(s >= 3 && s <= 5).toBe(true));
    }
  });
  it('recusa quando não há divisão válida', () => {
    expect(() => planGroupSizes(2, { minSize: 3, maxSize: 5 })).toThrow();
    expect(() => planGroupSizes(1)).toThrow();
  });
  it('duplas rotativas só aceitam tamanhos com rodízio completo', () => {
    expect(planGroupSizes(8, { target: 4, minSize: 4, maxSize: 5, rotating: true })).toEqual([4, 4]);
    expect(planGroupSizes(9, { target: 4, minSize: 4, maxSize: 5, rotating: true })).toEqual([5, 4]);
    expect(() => planGroupSizes(6, { target: 4, minSize: 3, maxSize: 6, rotating: true })).toThrow();
  });
  it('nomeia grupos A, B ... Z, AA', () => {
    expect(groupName(0)).toBe('A');
    expect(groupName(25)).toBe('Z');
    expect(groupName(26)).toBe('AA');
  });
});

describe('distribuição nos grupos', () => {
  const people = ids(16).map((id) => ({ id }));
  it('sorteio coloca todos exatamente uma vez', () => {
    const groups = distributeRandom(people, [4, 4, 4, 4], { seed: 42 });
    const flat = groups.flat().map((p) => p.id).sort((a, b) => a - b);
    expect(flat).toEqual(ids(16));
  });
  it('mesma semente gera o mesmo sorteio', () => {
    const a = distributeRandom(people, [4, 4, 4, 4], { seed: 7 });
    const b = distributeRandom(people, [4, 4, 4, 4], { seed: 7 });
    expect(a).toEqual(b);
  });
  it('cabeças de chave ficam em grupos diferentes', () => {
    const groups = distributeSeeded(people, [4, 4, 4, 4], { seed: 3 });
    expect(groups.map((g) => g[0].id)).toEqual([1, 2, 3, 4]);
    groups.forEach((g) => {
      const tiers = g.map((p) => Math.ceil(p.id / 4));
      expect(new Set(tiers).size).toBe(4); // um participante de cada pote
    });
  });
  it('cabeças de chave com grupos de tamanhos diferentes', () => {
    const p = ids(9).map((id) => ({ id }));
    const groups = distributeSeeded(p, [5, 4], { seed: 1 });
    expect(groups[0].length).toBe(5);
    expect(groups[1].length).toBe(4);
    expect(groups[0][0].id).toBe(1);
    expect(groups[1][0].id).toBe(2);
  });
  it('valida grupos manuais', () => {
    expect(validateManualGroups([[1, 2, 3], [4, 5, 6]], ids(6))).toBe(true);
    expect(() => validateManualGroups([[1, 2, 3], [3, 4, 5]], ids(5))).toThrow(/mais de um grupo/);
    expect(() => validateManualGroups([[1, 2, 3], [4, 5]], ids(6))).toThrow(/fora dos grupos/);
    expect(() => validateManualGroups([[1, 2, 3], [4, 5, 99]], ids(5))).toThrow(/não estão inscritos/);
  });
});

describe('todos contra todos', () => {
  it('gera n(n-1)/2 partidas sem duplicar nem faltar', () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8]) {
      const list = ids(n);
      const matches = roundRobin(list);
      expect(matches.length).toBe(matchCount(n));
      const keys = new Set(matches.map((m) => [m.a, m.b].sort().join('-')));
      expect(keys.size).toBe(matches.length);
      for (let i = 1; i <= n; i++) for (let j = i + 1; j <= n; j++) expect(keys.has(`${i}-${j}`)).toBe(true);
    }
  });
  it('5 participantes = 10 partidas, ninguém joga duas vezes na mesma rodada', () => {
    const matches = roundRobin(ids(5));
    expect(matches.length).toBe(10);
    const byRound = {};
    matches.forEach((m) => (byRound[m.round] ||= []).push(m.a, m.b));
    Object.values(byRound).forEach((players) => expect(new Set(players).size).toBe(players.length));
  });
});

describe('duplas rotativas', () => {
  it('cada atleta joga com todos os outros exatamente uma vez', () => {
    for (const n of [4, 5, 8, 9]) {
      const list = ids(n);
      const matches = rotatingSchedule(list);
      expect(matches.length).toBe((n * (n - 1)) / 4);
      const partners = new Set();
      matches.forEach((m) => {
        expect(new Set([m.a1, m.a2, m.b1, m.b2]).size).toBe(4);
        partners.add([m.a1, m.a2].sort().join('-'));
        partners.add([m.b1, m.b2].sort().join('-'));
      });
      expect(partners.size).toBe((n * (n - 1)) / 2);
    }
  });
  it('recusa tamanhos sem rodízio completo', () => {
    expect(isRotatingSizeSupported(6)).toBe(false);
    expect(() => rotatingSchedule(ids(6))).toThrow();
  });
});

describe('placar', () => {
  it('calcula sets, games e vencedor', () => {
    expect(normalizeResult({ sets: [{ a: 6, b: 4 }, { a: 3, b: 6 }, { a: 10, b: 8 }] })).toMatchObject({
      setsA: 2, setsB: 1, gamesA: 19, gamesB: 18, winnerSide: 'A',
    });
  });
  it('rejeita empate e vencedor incoerente', () => {
    expect(() => normalizeResult({ sets: [{ a: 6, b: 6 }] })).toThrow();
    expect(() => normalizeResult({ sets: [{ a: 6, b: 4 }, { a: 4, b: 6 }] })).toThrow();
    expect(() => normalizeResult({ sets: [{ a: 6, b: 4 }], winnerSide: 'B' })).toThrow();
  });
  it('aceita W.O.', () => {
    expect(normalizeResult({ walkover: true, winnerSide: 'B' })).toMatchObject({ winnerSide: 'B', walkover: true });
  });
});

describe('classificação do grupo', () => {
  const participants = ids(4).map((id) => ({ id }));
  const m = (a, b, ga, gb) => ({ sideA: [a], sideB: [b], result: res(ga, gb) });

  it('ordena por vitórias e saldo', () => {
    const matches = [m(1, 2, 6, 2), m(1, 3, 6, 3), m(1, 4, 6, 4), m(2, 3, 6, 1), m(2, 4, 6, 2), m(3, 4, 6, 5)];
    const rows = computeStandings(participants, matches);
    expect(rows.map((r) => r.id)).toEqual([1, 2, 3, 4]);
    expect(rows[0]).toMatchObject({ played: 3, wins: 3, losses: 0, gamesWon: 18, gamesLost: 9, winRate: 100 });
  });

  it('confronto direto desempata quem tem as mesmas vitórias e saldo', () => {
    // 1 e 2 com 2 vitórias e saldo igual; 2 venceu o confronto direto
    const matches = [m(2, 1, 6, 4), m(1, 3, 6, 4), m(1, 4, 6, 4), m(2, 3, 4, 6), m(2, 4, 6, 4), m(3, 4, 4, 6)];
    const rows = computeStandings(participants, matches, { tiebreakers: ['WINS', 'GAME_DIFF', 'HEAD_TO_HEAD'] });
    expect(rows[0].id).toBe(2);
    expect(rows[1].id).toBe(1);
  });

  it('a ordem dos critérios é configurável', () => {
    const matches = [m(1, 2, 6, 0), m(3, 1, 7, 6), m(3, 2, 7, 6)];
    // 3 tem mais vitórias; 1 tem mais saldo de games
    const byWins = computeStandings(ids(3).map((id) => ({ id })), matches, { tiebreakers: ['WINS', 'GAME_DIFF'] });
    const byGames = computeStandings(ids(3).map((id) => ({ id })), matches, { tiebreakers: ['GAME_DIFF', 'WINS'] });
    expect(byWins[0].id).toBe(3);
    expect(byGames[0].id).toBe(1);
  });

  it('pontos de classificação configuráveis e W.O.', () => {
    const matches = [{ sideA: [1], sideB: [2], result: normalizeResult({ walkover: true, winnerSide: 'A' }) }];
    const rows = computeStandings(ids(2).map((id) => ({ id })), matches, {
      tiebreakers: ['POINTS'],
      standingPoints: { win: 3, loss: 1, walkoverLoss: 0 },
    });
    expect(rows[0]).toMatchObject({ id: 1, points: 3 });
    expect(rows[1]).toMatchObject({ id: 2, points: 0 });
  });

  it('duplas rotativas contam o jogo para os dois atletas do lado', () => {
    const matches = [{ sideA: [1, 2], sideB: [3, 4], result: res(6, 3) }];
    const rows = computeStandings(participants, matches);
    expect(rows.find((r) => r.id === 1).wins).toBe(1);
    expect(rows.find((r) => r.id === 2).wins).toBe(1);
    expect(rows.find((r) => r.id === 3).losses).toBe(1);
  });
});

describe('mata-mata', () => {
  it('posições padrão de chave', () => {
    expect(seedPositions(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
  it('chave de 6 dá bye para os 2 melhores', () => {
    const seeds = ids(6).map((id) => ({ id }));
    const { size, rounds, matches } = buildBracket(seeds);
    expect(size).toBe(8);
    expect(rounds).toBe(3);
    const byes = matches.filter((m) => m.round === 1 && m.isBye);
    expect(byes.length).toBe(2);
    const semis = matches.filter((m) => m.round === 2);
    const advanced = semis.flatMap((m) => [m.sideA, m.sideB]).filter((x) => x !== null);
    expect(advanced.sort()).toEqual([1, 2]);
  });
  it('evita confronto do mesmo grupo na primeira rodada', () => {
    // 2 grupos, 2 classificados cada: A1, B1, A2, B2
    const seeds = [
      { id: 1, groupIndex: 0 }, { id: 2, groupIndex: 1 }, { id: 3, groupIndex: 1 }, { id: 4, groupIndex: 0 },
    ];
    const { matches } = buildBracket(seeds);
    matches.filter((m) => m.round === 1).forEach((m) => {
      const ga = seeds.find((s) => s.id === m.sideA).groupIndex;
      const gb = seeds.find((s) => s.id === m.sideB).groupIndex;
      expect(ga).not.toBe(gb);
    });
  });
  it('classificados: todos os primeiros antes dos segundos', () => {
    const q = seedQualifiers(
      [
        { groupIndex: 0, rows: [{ id: 1, position: 1, wins: 3, setDiff: 3, gameDiff: 9, gamesWon: 18 }, { id: 2, position: 2, wins: 2, setDiff: 1, gameDiff: 5, gamesWon: 16 }] },
        { groupIndex: 1, rows: [{ id: 3, position: 1, wins: 2, setDiff: 1, gameDiff: 3, gamesWon: 15 }, { id: 4, position: 2, wins: 2, setDiff: 1, gameDiff: 6, gamesWon: 17 }] },
      ],
      2
    );
    expect(q.map((x) => x.id)).toEqual([1, 3, 4, 2]);
  });
  it('colocações: campeão, vice, semifinalistas em 3º', () => {
    const { matches, rounds } = buildBracket(ids(4).map((id) => ({ id })));
    // semis: 1x4 e 2x3 ; vencem 1 e 3 ; final 1x3, vence 3
    const s1 = matches.find((m) => m.round === 1 && m.position === 0);
    const s2 = matches.find((m) => m.round === 1 && m.position === 1);
    s1.winnerSide = 'A';
    s2.winnerSide = s2.sideA === 3 ? 'A' : 'B';
    const final = matches.find((m) => m.round === 2);
    final.sideA = 1;
    final.sideB = 3;
    final.winnerSide = 'B';
    const p = knockoutPlacements(matches, rounds);
    expect(p.get(3)).toBe(1);
    expect(p.get(1)).toBe(2);
    expect(p.get(4)).toBe(3);
    expect(p.get(2)).toBe(3);
  });
});

describe('classificação final', () => {
  const g = (groupIndex, rows) => ({ groupIndex, rows });
  const row = (id, position, wins, setDiff = 0, gameDiff = 0) => ({ id, position, wins, setDiff, gameDiff, gamesWon: 0 });
  it('somente grupos: posição e depois desempenho entre grupos', () => {
    const placements = finalPlacements([
      g(0, [row(1, 1, 3, 3, 10), row(2, 2, 1)]),
      g(1, [row(3, 1, 3, 3, 12), row(4, 2, 2)]),
    ]);
    expect(placements.map((p) => p.id)).toEqual([3, 1, 4, 2]);
  });
  it('com mata-mata: não classificados dividem a colocação por posição', () => {
    const knockout = {
      rounds: 1,
      matches: [{ round: 1, sideA: 1, sideB: 3, winnerSide: 'A' }],
    };
    const placements = finalPlacements(
      [g(0, [row(1, 1, 2), row(2, 2, 1), row(5, 3, 0)]), g(1, [row(3, 1, 2), row(4, 2, 1), row(6, 3, 0)])],
      knockout
    );
    const get = (id) => placements.find((p) => p.id === id).placement;
    expect(get(1)).toBe(1);
    expect(get(3)).toBe(2);
    expect(get(2)).toBe(3);
    expect(get(4)).toBe(3);
    expect(get(5)).toBe(5);
    expect(get(6)).toBe(5);
  });
});

describe('pontuação', () => {
  const rule = { placements: DEFAULT_PLACEMENTS, participationPoints: 5, pointsPerWin: 0, rounding: 'NONE', minMatchesPlayed: 1 };
  it('soma colocação e participação', () => {
    expect(pointsFor({ placement: 1, wins: 4, played: 4 }, rule).totalPoints).toBe(105);
    expect(pointsFor({ placement: 6, wins: 1, played: 3 }, rule).totalPoints).toBe(35);
    expect(pointsFor({ placement: 20, wins: 0, played: 3 }, rule).totalPoints).toBe(5);
  });
  it('pontos por vitória, arredondamento e elegibilidade', () => {
    const r = { ...rule, pointsPerWin: 2.5, rounding: 'FLOOR' };
    expect(pointsFor({ placement: 2, wins: 3, played: 4 }, r).totalPoints).toBe(92);
    expect(pointsFor({ placement: 1, wins: 0, played: 0 }, rule)).toMatchObject({ totalPoints: 0, eligible: false });
  });
  it('recusa faixas sobrepostas', () => {
    expect(() => validateScoringRule({ placements: [{ from: 1, to: 2, points: 10 }, { from: 2, to: 3, points: 5 }] })).toThrow();
    expect(validateScoringRule({ placements: DEFAULT_PLACEMENTS })).toBe(true);
  });
  it('usa a tabela mais específica', () => {
    const rules = [
      { id: 1, isDefault: true },
      { id: 2, circuitId: 10 },
      { id: 3, circuitId: 10, categoryId: 5 },
      { id: 4, stageId: 7 },
    ];
    expect(pickScoringRule(rules, { stageId: 1, circuitId: 10, categoryId: 5 }).id).toBe(3);
    expect(pickScoringRule(rules, { stageId: 1, circuitId: 10, categoryId: 6 }).id).toBe(2);
    expect(pickScoringRule(rules, { stageId: 7, circuitId: 10, categoryId: 5 }).id).toBe(4);
    expect(pickScoringRule(rules, { stageId: 1, circuitId: 99, categoryId: 1 }).id).toBe(1);
    expect(pickScoringRule(rules, { stageCategoryRuleId: 2, stageId: 7, circuitId: 10, categoryId: 5 }).id).toBe(2);
  });
});

describe('ranking acumulado', () => {
  const sp = (athleteId, stageId, totalPoints, placement, wins = 0) => ({ athleteId, stageId, totalPoints, placement, wins, losses: 0 });
  it('soma as etapas e ordena', () => {
    const r = computeRanking([sp(1, 1, 100, 1), sp(1, 2, 60, 3), sp(2, 1, 80, 2), sp(2, 2, 100, 1), sp(3, 1, 30, 5)]);
    expect(r.map((x) => [x.athleteId, x.totalPoints, x.position])).toEqual([[2, 180, 1], [1, 160, 2], [3, 30, 3]]);
  });
  it('conta só as N melhores etapas quando configurado', () => {
    const r = computeRanking([sp(1, 1, 100, 1), sp(1, 2, 10, 9), sp(1, 3, 90, 2), sp(2, 1, 95, 2), sp(2, 2, 95, 2)], { countBestStages: 2 });
    // empatados em 190: desempata a melhor colocação (atleta 1 foi campeão)
    expect(r[0]).toMatchObject({ athleteId: 1, totalPoints: 190, position: 1 });
    expect(r[1]).toMatchObject({ athleteId: 2, totalPoints: 190, position: 2 });
  });
  it('empate total divide a posição e mínimo de etapas', () => {
    const r = computeRanking([sp(1, 1, 50, 3), sp(2, 1, 50, 3), sp(3, 1, 40, 4), sp(3, 2, 40, 4), sp(4, 2, 30, 5)], { minStagesForRanking: 1 });
    expect(r.find((x) => x.athleteId === 1).position).toBe(r.find((x) => x.athleteId === 2).position);
    const r2 = computeRanking([sp(1, 1, 50, 3), sp(3, 1, 40, 4), sp(3, 2, 40, 4)], { minStagesForRanking: 2 });
    expect(r2[0]).toMatchObject({ athleteId: 3, position: 1 });
    expect(r2[1]).toMatchObject({ athleteId: 1, position: null });
  });
});

import { validateFormat } from '../src/domain/results.js';
import { zonedToUtc, utcToZoned, weekdayOf, addDays } from '../src/domain/time.js';
import { daySlots, validateCourtHours, normalizePhone, shortCode } from '../src/domain/booking.js';

describe('placar por esporte', () => {
  const bt = { unit: 'GAMES', setsToWin: 1, target: 6, winBy: 1 };
  const volley = { unit: 'POINTS', setsToWin: 2, target: 21, lastSetTarget: 15, winBy: 2 };
  const futevolei = { unit: 'POINTS', setsToWin: 1, target: 18, winBy: 2 };
  const ok = (sets, f) => expect(() => validateFormat(sets, f)).not.toThrow();
  const bad = (sets, f) => expect(() => validateFormat(sets, f)).toThrow();

  it('beach tennis: set de 6 games com tie-break', () => {
    ok([{ a: 6, b: 4 }], bt);
    ok([{ a: 7, b: 6 }], bt);
    ok([{ a: 5, b: 7 }], bt);
    ok([{ a: 6, b: 5 }], bt); // winBy 1 (no-ad, comum no beach tennis)
    bad([{ a: 5, b: 3 }], bt);
    bad([{ a: 8, b: 6 }], bt);
    bad([{ a: 6, b: 2 }, { a: 6, b: 1 }], bt);
  });
  it('vôlei de areia: melhor de 3, sets de 21 e tie-break de 15, vantagem de 2', () => {
    ok([{ a: 21, b: 15 }, { a: 21, b: 19 }], volley);
    ok([{ a: 21, b: 18 }, { a: 19, b: 21 }, { a: 15, b: 12 }], volley);
    ok([{ a: 26, b: 24 }, { a: 21, b: 10 }], volley);
    ok([{ a: 21, b: 18 }, { a: 19, b: 21 }, { a: 17, b: 15 }], volley);
    bad([{ a: 21, b: 20 }, { a: 21, b: 10 }], volley); // sem vantagem de 2
    bad([{ a: 23, b: 20 }, { a: 21, b: 10 }], volley); // passou do alvo com 3 de diferença
    bad([{ a: 21, b: 18 }], volley); // partida não terminou
    bad([{ a: 21, b: 18 }, { a: 21, b: 18 }, { a: 15, b: 3 }], volley); // set a mais
    bad([{ a: 21, b: 18 }, { a: 19, b: 21 }, { a: 21, b: 12 }], volley); // set decisivo é até 15
  });
  it('futevôlei: set único até 18', () => {
    ok([{ a: 18, b: 12 }], futevolei);
    ok([{ a: 20, b: 18 }], futevolei);
    bad([{ a: 18, b: 17 }], futevolei);
    bad([{ a: 15, b: 10 }], futevolei);
  });
  it('normalizeResult aplica o formato e W.O. dispensa placar', () => {
    expect(() => normalizeResult({ sets: [{ a: 15, b: 10 }] }, futevolei)).toThrow(/vai até 18 pontos/);
    expect(normalizeResult({ walkover: true, winnerSide: 'A' }, futevolei).winnerSide).toBe('A');
  });
});

describe('datas no fuso da arena', () => {
  it('converte horário local de São Paulo para UTC e volta', () => {
    const utc = zonedToUtc('2027-03-01', '19:00', 'America/Sao_Paulo');
    expect(utc.toISOString()).toBe('2027-03-01T22:00:00.000Z');
    expect(utcToZoned(utc, 'America/Sao_Paulo')).toMatchObject({ date: '2027-03-01', time: '19:00', weekday: 1 });
  });
  it('funciona em fuso com horário de verão', () => {
    expect(zonedToUtc('2027-07-01', '10:00', 'America/New_York').toISOString()).toBe('2027-07-01T14:00:00.000Z');
    expect(zonedToUtc('2027-01-01', '10:00', 'America/New_York').toISOString()).toBe('2027-01-01T15:00:00.000Z');
  });
  it('dia da semana e soma de dias', () => {
    expect(weekdayOf('2027-03-07')).toBe(0);
    expect(addDays('2027-02-27', 2)).toBe('2027-03-01');
    expect(() => weekdayOf('2027-02-30')).toThrow();
  });
});

describe('agenda das quadras', () => {
  const tz = 'America/Sao_Paulo';
  const hours = [{ weekday: 1, openTime: '08:00', closeTime: '12:00', slotMinutes: 60, priceCents: 9000 }];
  it('gera os horários do dia e marca ocupados, passados e longe demais', () => {
    const busy = [{ startsAt: zonedToUtc('2027-03-01', '09:00', tz), endsAt: zonedToUtc('2027-03-01', '10:00', tz) }];
    const now = zonedToUtc('2027-03-01', '07:30', tz);
    const slots = daySlots({ date: '2027-03-01', timeZone: tz, hours, busy, now, settings: { minAdvanceMinutes: 60 } });
    expect(slots.map((s) => [s.start, s.status])).toEqual([['08:00', 'PAST'], ['09:00', 'BUSY'], ['10:00', 'FREE'], ['11:00', 'FREE']]);
    const far = daySlots({ date: '2027-03-01', timeZone: tz, hours, now, settings: { maxDaysAhead: 7 }, today: '2027-02-01' });
    expect(far.every((s) => s.status === 'TOO_FAR')).toBe(true);
    expect(daySlots({ date: '2027-03-02', timeZone: tz, hours, now })).toEqual([]);
  });
  it('reserva que cobre metade do horário também ocupa o horário', () => {
    const busy = [{ startsAt: zonedToUtc('2027-03-01', '10:30', tz), endsAt: zonedToUtc('2027-03-01', '11:30', tz) }];
    const slots = daySlots({ date: '2027-03-01', timeZone: tz, hours, busy, now: new Date(0) });
    expect(slots.filter((s) => s.status === 'BUSY').map((s) => s.start)).toEqual(['10:00', '11:00']);
  });
  it('valida o funcionamento das quadras', () => {
    expect(validateCourtHours(hours)).toBe(true);
    expect(() => validateCourtHours([{ weekday: 1, openTime: '12:00', closeTime: '08:00', slotMinutes: 60 }])).toThrow();
    expect(() => validateCourtHours([{ weekday: 1, openTime: '08:00', closeTime: '09:30', slotMinutes: 60 }])).toThrow(/número inteiro/);
    expect(() => validateCourtHours([...hours, { weekday: 1, openTime: '11:00', closeTime: '13:00', slotMinutes: 60 }])).toThrow(/sobrepostas/);
    expect(validateCourtHours([{ weekday: 5, openTime: '18:00', closeTime: '24:00', slotMinutes: 90 }])).toBe(true);
  });
  it('telefone e código', () => {
    expect(normalizePhone('(45) 99808-2917')).toBe('45998082917');
    expect(normalizePhone('+55 45 99808-2917')).toBe('45998082917');
    expect(() => normalizePhone('99808')).toThrow();
    expect(shortCode(10)).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
  });
});
