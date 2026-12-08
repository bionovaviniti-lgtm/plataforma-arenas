// Classificação final de uma categoria em uma etapa.
import { knockoutPlacements } from './knockout.js';

const crossGroupCompare = (a, b) =>
  a.position - b.position ||
  b.wins - a.wins ||
  b.setDiff - a.setDiff ||
  b.gameDiff - a.gameDiff ||
  b.gamesWon - a.gamesWon ||
  a.groupIndex - b.groupIndex;

/**
 * standingsByGroup: [{ groupIndex, rows: [{ id, position, wins, losses, setDiff, gameDiff, gamesWon }] }]
 * knockout: { matches, rounds } | null
 * retorna [{ id, placement }] ordenado.
 *
 * - Somente grupos: ordem pela posição no grupo e, entre grupos, por vitórias, saldo de sets e games.
 * - Com mata-mata: colocação do mata-mata para os classificados; os demais dividem a colocação
 *   por posição no grupo (todos os 3º colocados empatam, depois todos os 4º...).
 */
export function finalPlacements(standingsByGroup, knockout = null) {
  const all = standingsByGroup.flatMap((g) => g.rows.map((r) => ({ ...r, groupIndex: g.groupIndex })));

  if (!knockout) {
    all.sort(crossGroupCompare);
    return all.map((r, i) => ({ id: r.id, placement: i + 1 }));
  }

  const ko = knockoutPlacements(knockout.matches, knockout.rounds);
  const result = [...ko.entries()].map(([id, placement]) => ({ id, placement }));
  const qualifiedCount = result.length;
  const rest = all.filter((r) => !ko.has(r.id));
  const byPosition = new Map();
  rest.forEach((r) => {
    if (!byPosition.has(r.position)) byPosition.set(r.position, []);
    byPosition.get(r.position).push(r);
  });
  let next = qualifiedCount + 1;
  [...byPosition.keys()]
    .sort((a, b) => a - b)
    .forEach((pos) => {
      const rows = byPosition.get(pos);
      rows.forEach((r) => result.push({ id: r.id, placement: next }));
      next += rows.length;
    });
  return result.sort((a, b) => a.placement - b.placement);
}
