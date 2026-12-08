// Classificação do grupo com critérios de desempate configuráveis.
import { DomainError } from './errors.js';

export const TIEBREAKERS = {
  WINS: 'Número de vitórias',
  POINTS: 'Pontos na classificação',
  LOSSES: 'Menos derrotas',
  SET_DIFF: 'Saldo de sets',
  GAME_DIFF: 'Saldo de games',
  SETS_WON: 'Sets ganhos',
  GAMES_WON: 'Games ganhos',
  SET_RATIO: 'Média de sets (ganhos/perdidos)',
  GAME_RATIO: 'Média de games (ganhos/perdidos)',
  HEAD_TO_HEAD: 'Confronto direto',
};

export function validateTiebreakers(list) {
  if (!Array.isArray(list) || list.length === 0) {
    throw new DomainError('Informe pelo menos um critério de classificação.');
  }
  const invalid = list.filter((k) => !TIEBREAKERS[k]);
  if (invalid.length) throw new DomainError(`Critério de desempate desconhecido: ${invalid.join(', ')}.`);
  if (new Set(list).size !== list.length) throw new DomainError('Critério de desempate repetido.');
  return list;
}

const ratio = (won, lost) => (lost === 0 ? (won === 0 ? 0 : Number.POSITIVE_INFINITY) : won / lost);

/**
 * participants: [{ id }]  (na ordem do grupo; a ordem é o último critério de desempate)
 * matches: [{ sideA: [ids], sideB: [ids], result: { setsA, setsB, gamesA, gamesB, winnerSide, walkover } | null }]
 * options: { tiebreakers: [...], standingPoints: { win, loss, walkoverLoss } }
 * retorna linhas ordenadas com position, played, wins, losses, points, sets/games, saldo e aproveitamento.
 */
export function computeStandings(participants, matches, options = {}) {
  const tiebreakers = validateTiebreakers(options.tiebreakers ?? ['WINS', 'SET_DIFF', 'GAME_DIFF', 'HEAD_TO_HEAD']);
  const pts = { win: 1, loss: 0, walkoverLoss: null, ...(options.standingPoints || {}) };
  const rows = new Map();
  participants.forEach((p, index) => {
    rows.set(p.id, {
      id: p.id,
      order: index,
      played: 0,
      wins: 0,
      losses: 0,
      points: 0,
      setsWon: 0,
      setsLost: 0,
      gamesWon: 0,
      gamesLost: 0,
    });
  });

  const finished = matches.filter((m) => m.result);
  for (const m of finished) {
    const r = m.result;
    for (const side of ['A', 'B']) {
      const ids = side === 'A' ? m.sideA : m.sideB;
      const won = r.winnerSide === side;
      const mySets = side === 'A' ? r.setsA : r.setsB;
      const theirSets = side === 'A' ? r.setsB : r.setsA;
      const myGames = side === 'A' ? r.gamesA : r.gamesB;
      const theirGames = side === 'A' ? r.gamesB : r.gamesA;
      for (const id of ids) {
        const row = rows.get(id);
        if (!row) continue;
        row.played++;
        if (won) {
          row.wins++;
          row.points += pts.win;
        } else {
          row.losses++;
          row.points += r.walkover && pts.walkoverLoss !== null ? pts.walkoverLoss : pts.loss;
        }
        row.setsWon += mySets;
        row.setsLost += theirSets;
        row.gamesWon += myGames;
        row.gamesLost += theirGames;
      }
    }
  }

  const all = [...rows.values()];
  const ordered = rankBlock(all, 0, tiebreakers, finished);
  return ordered.map((row, i) => ({
    ...row,
    position: i + 1,
    setDiff: row.setsWon - row.setsLost,
    gameDiff: row.gamesWon - row.gamesLost,
    winRate: row.played ? Math.round((row.wins / row.played) * 1000) / 10 : 0,
  }));
}

function criterionValue(key, row, block, matches) {
  switch (key) {
    case 'WINS':
      return row.wins;
    case 'POINTS':
      return row.points;
    case 'LOSSES':
      return -row.losses;
    case 'SET_DIFF':
      return row.setsWon - row.setsLost;
    case 'GAME_DIFF':
      return row.gamesWon - row.gamesLost;
    case 'SETS_WON':
      return row.setsWon;
    case 'GAMES_WON':
      return row.gamesWon;
    case 'SET_RATIO':
      return ratio(row.setsWon, row.setsLost);
    case 'GAME_RATIO':
      return ratio(row.gamesWon, row.gamesLost);
    case 'HEAD_TO_HEAD':
      return headToHeadWins(row.id, block, matches);
    default:
      return 0;
  }
}

// Vitórias do participante apenas nos jogos entre os empatados (minitorneio).
// Só considera partidas em que todos os jogadores dos dois lados estão empatados.
function headToHeadWins(id, block, matches) {
  const ids = new Set(block.map((r) => r.id));
  let wins = 0;
  for (const m of matches) {
    const players = [...m.sideA, ...m.sideB];
    if (!players.every((p) => ids.has(p))) continue;
    const mySide = m.sideA.includes(id) ? 'A' : m.sideB.includes(id) ? 'B' : null;
    if (mySide && m.result.winnerSide === mySide) wins++;
  }
  return wins;
}

// Ordena recursivamente: aplica um critério, separa os empatados e aplica o próximo só neles.
function rankBlock(block, criterionIndex, tiebreakers, matches) {
  if (block.length <= 1) return block;
  if (criterionIndex >= tiebreakers.length) {
    return [...block].sort((a, b) => a.order - b.order);
  }
  const key = tiebreakers[criterionIndex];
  const valued = block.map((row) => ({ row, value: criterionValue(key, row, block, matches) }));
  valued.sort((a, b) => b.value - a.value);
  const result = [];
  let i = 0;
  while (i < valued.length) {
    let j = i;
    while (j + 1 < valued.length && valued[j + 1].value === valued[i].value) j++;
    const tied = valued.slice(i, j + 1).map((v) => v.row);
    result.push(...rankBlock(tied, criterionIndex + 1, tiebreakers, matches));
    i = j + 1;
  }
  return result;
}
