// Mata-mata: seleção dos classificados, chave com cabeças de chave e colocações finais.
import { DomainError } from './errors.js';

export function nextPowerOfTwo(n) {
  let p = 1;
  while (p < n) p *= 2;
  return Math.max(p, 2);
}

// Ordem padrão de chave: em 8 -> [1,8,4,5,2,7,3,6]; o 1 e o 2 só se encontram na final.
export function seedPositions(size) {
  let order = [1, 2];
  while (order.length < size) {
    const next = order.length * 2 + 1;
    order = order.flatMap((s) => [s, next - s]);
  }
  return order;
}

export function roundName(round, totalRounds) {
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return 'Final';
  if (fromEnd === 1) return 'Semifinal';
  if (fromEnd === 2) return 'Quartas de final';
  if (fromEnd === 3) return 'Oitavas de final';
  return `${2 ** (fromEnd + 1)}ª de final`;
}

/**
 * Ordena os classificados de todos os grupos: primeiro todos os 1º colocados (comparados entre si),
 * depois os 2º, e assim por diante.
 * standingsByGroup: [{ groupIndex, rows: [{ id, position, wins, setDiff, gameDiff, gamesWon }] }]
 */
export function seedQualifiers(standingsByGroup, qualifiersPerGroup) {
  if (qualifiersPerGroup < 1) throw new DomainError('Classificados por grupo deve ser pelo menos 1.');
  const list = [];
  for (const g of standingsByGroup) {
    g.rows
      .filter((r) => r.position <= qualifiersPerGroup)
      .forEach((r) => list.push({ ...r, groupIndex: g.groupIndex }));
  }
  list.sort(
    (a, b) =>
      a.position - b.position ||
      b.wins - a.wins ||
      b.setDiff - a.setDiff ||
      b.gameDiff - a.gameDiff ||
      b.gamesWon - a.gamesWon ||
      a.groupIndex - b.groupIndex
  );
  return list.map((q, i) => ({ ...q, seed: i + 1 }));
}

/**
 * Monta a chave. seeds: [{ id, groupIndex? }] em ordem de força (seed 1 primeiro).
 * Retorna { size, rounds, matches } onde matches = [{ round, position, sideA, sideB, isBye, next }]
 * Quem fica sem adversário (bye) avança direto. Na primeira rodada evita, quando possível,
 * que dois participantes do mesmo grupo se enfrentem.
 */
export function buildBracket(seeds) {
  if (seeds.length < 2) throw new DomainError('O mata-mata precisa de pelo menos 2 classificados.');
  const size = nextPowerOfTwo(seeds.length);
  const rounds = Math.log2(size);
  const positions = seedPositions(size);
  const slots = positions.map((seedNumber) => seeds[seedNumber - 1] ?? null);

  avoidSameGroupClashes(slots);

  const matches = [];
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    for (let p = 0; p < count; p++) {
      const match = {
        round: r,
        position: p,
        sideA: null,
        sideB: null,
        isBye: false,
        next: r < rounds ? { round: r + 1, position: Math.floor(p / 2), side: p % 2 === 0 ? 'A' : 'B' } : null,
      };
      if (r === 1) {
        match.sideA = slots[p * 2]?.id ?? null;
        match.sideB = slots[p * 2 + 1]?.id ?? null;
        match.isBye = match.sideA === null || match.sideB === null;
      }
      matches.push(match);
    }
  }
  // avança automaticamente quem recebeu bye
  for (const m of matches.filter((x) => x.round === 1 && x.isBye)) {
    const winner = m.sideA ?? m.sideB;
    m.winnerSide = m.sideA !== null ? 'A' : 'B';
    if (m.next && winner !== null) {
      const target = matches.find((x) => x.round === m.next.round && x.position === m.next.position);
      if (m.next.side === 'A') target.sideA = winner;
      else target.sideB = winner;
    }
  }
  return { size, rounds, matches };
}

function avoidSameGroupClashes(slots) {
  const pairsCount = slots.length / 2;
  const sameGroup = (i) => {
    const a = slots[i * 2];
    const b = slots[i * 2 + 1];
    return a && b && a.groupIndex !== undefined && a.groupIndex === b.groupIndex;
  };
  for (let i = 0; i < pairsCount; i++) {
    if (!sameGroup(i)) continue;
    // troca o lado mais fraco com o lado mais fraco de outro confronto, se resolver os dois
    for (let j = 0; j < pairsCount; j++) {
      if (j === i) continue;
      const bi = i * 2 + 1;
      const bj = j * 2 + 1;
      if (!slots[bi] || !slots[bj]) continue;
      [slots[bi], slots[bj]] = [slots[bj], slots[bi]];
      if (!sameGroup(i) && !sameGroup(j)) break;
      [slots[bi], slots[bj]] = [slots[bj], slots[bi]];
    }
  }
}

/**
 * Colocações a partir do mata-mata.
 * matches: [{ round, sideA, sideB, winnerSide, isBye }] já disputadas, rounds = total de rodadas
 * Campeão 1º, vice 2º, perdedores da semi 3º, das quartas 5º, das oitavas 9º...
 */
export function knockoutPlacements(matches, rounds) {
  const final = matches.find((m) => m.round === rounds);
  if (!final || !final.winnerSide) throw new DomainError('A final ainda não tem resultado.');
  const placements = new Map();
  for (const m of matches) {
    if (m.isBye || !m.winnerSide) continue;
    const loser = m.winnerSide === 'A' ? m.sideB : m.sideA;
    if (loser === null || loser === undefined) continue;
    placements.set(loser, 2 ** (rounds - m.round) + 1);
  }
  placements.set(final.winnerSide === 'A' ? final.sideA : final.sideB, 1);
  return placements;
}
