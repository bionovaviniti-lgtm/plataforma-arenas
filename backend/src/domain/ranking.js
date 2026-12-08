// Ranking acumulado de um circuito/categoria a partir dos pontos homologados.

/**
 * stagePoints: [{ athleteId, stageId, totalPoints, placement, wins, losses }]
 * config: { countBestStages: number|null, minStagesForRanking: number }
 * retorna [{ athleteId, position, totalPoints, stagesPlayed, wins, losses, bestPlacement, countedStages }]
 * Atletas abaixo do mínimo de etapas ficam no fim, sem posição.
 */
export function computeRanking(stagePoints, config = {}) {
  const best = config.countBestStages ? Number(config.countBestStages) : null;
  const minStages = Number(config.minStagesForRanking || 0);
  const byAthlete = new Map();
  for (const sp of stagePoints) {
    if (!byAthlete.has(sp.athleteId)) byAthlete.set(sp.athleteId, []);
    byAthlete.get(sp.athleteId).push(sp);
  }
  const rows = [...byAthlete.entries()].map(([athleteId, list]) => {
    const sorted = [...list].sort((a, b) => b.totalPoints - a.totalPoints);
    const counted = best ? sorted.slice(0, best) : sorted;
    const total = counted.reduce((s, x) => s + x.totalPoints, 0);
    return {
      athleteId,
      totalPoints: Math.round(total * 100) / 100,
      stagesPlayed: list.length,
      wins: list.reduce((s, x) => s + (x.wins || 0), 0),
      losses: list.reduce((s, x) => s + (x.losses || 0), 0),
      bestPlacement: Math.min(...list.map((x) => x.placement)),
      countedStages: counted.map((x) => x.stageId),
      eligible: list.length >= minStages,
    };
  });
  const compare = (a, b) =>
    b.totalPoints - a.totalPoints || a.bestPlacement - b.bestPlacement || b.wins - a.wins;
  const eligible = rows.filter((r) => r.eligible).sort((a, b) => compare(a, b) || a.athleteId - b.athleteId);
  const others = rows.filter((r) => !r.eligible).sort((a, b) => compare(a, b) || a.athleteId - b.athleteId);
  // empate total divide a posição (1, 2, 2, 4)
  eligible.forEach((r, i) => {
    r.position = i > 0 && compare(eligible[i - 1], r) === 0 ? eligible[i - 1].position : i + 1;
  });
  others.forEach((r) => {
    r.position = null;
  });
  return [...eligible, ...others];
}
