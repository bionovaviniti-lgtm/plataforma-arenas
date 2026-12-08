// Cálculo dos pontos de ranking de uma colocação, conforme a tabela de pontuação.
import { DomainError } from './errors.js';

export const DEFAULT_PLACEMENTS = [
  { from: 1, to: 1, points: 100 },
  { from: 2, to: 2, points: 80 },
  { from: 3, to: 3, points: 60 },
  { from: 4, to: 4, points: 50 },
  { from: 5, to: 8, points: 30 },
  { from: 9, to: 16, points: 15 },
];

export function validateScoringRule(rule) {
  const placements = rule.placements;
  if (!Array.isArray(placements)) throw new DomainError('A tabela de colocações é obrigatória.');
  const sorted = [...placements].sort((a, b) => a.from - b.from);
  sorted.forEach((p, i) => {
    if (!Number.isInteger(p.from) || !Number.isInteger(p.to) || p.from < 1 || p.to < p.from) {
      throw new DomainError(`Faixa de colocação inválida (${p.from} a ${p.to}).`);
    }
    if (typeof p.points !== 'number' || p.points < 0) {
      throw new DomainError(`Pontuação inválida para ${p.from}º lugar.`);
    }
    if (i > 0 && p.from <= sorted[i - 1].to) {
      throw new DomainError(`As faixas ${sorted[i - 1].from}–${sorted[i - 1].to} e ${p.from}–${p.to} se sobrepõem.`);
    }
  });
  if (!['NONE', 'ROUND', 'FLOOR', 'CEIL'].includes(rule.rounding ?? 'NONE')) {
    throw new DomainError('Regra de arredondamento inválida.');
  }
  return true;
}

function applyRounding(value, rounding) {
  switch (rounding) {
    case 'ROUND':
      return Math.round(value);
    case 'FLOOR':
      return Math.floor(value);
    case 'CEIL':
      return Math.ceil(value);
    default:
      return Math.round(value * 100) / 100;
  }
}

/**
 * rule: { placements, participationPoints, pointsPerWin, rounding, minMatchesPlayed }
 * Participação soma para todos os elegíveis; colocação usa a faixa correspondente.
 */
export function pointsFor({ placement, wins = 0, played = 0 }, rule) {
  const eligible = played >= (rule.minMatchesPlayed ?? 0);
  if (!eligible) {
    return { placementPoints: 0, participationPoints: 0, winPoints: 0, totalPoints: 0, eligible: false };
  }
  const range = (rule.placements || []).find((p) => placement >= p.from && placement <= p.to);
  const placementPoints = range ? range.points : 0;
  const participationPoints = rule.participationPoints ?? 0;
  const winPoints = (rule.pointsPerWin ?? 0) * wins;
  const totalPoints = applyRounding(placementPoints + participationPoints + winPoints, rule.rounding ?? 'NONE');
  return { placementPoints, participationPoints, winPoints, totalPoints, eligible: true };
}

// Escolhe a tabela mais específica disponível.
export function pickScoringRule(rules, { stageCategoryRuleId, stageId, circuitId, categoryId }) {
  if (stageCategoryRuleId) {
    const r = rules.find((x) => x.id === stageCategoryRuleId);
    if (r) return r;
  }
  const match = (fn) => rules.find(fn);
  return (
    match((r) => r.stageId === stageId && r.categoryId === categoryId) ||
    match((r) => r.stageId === stageId && !r.categoryId) ||
    match((r) => !r.stageId && r.circuitId === circuitId && r.categoryId === categoryId) ||
    match((r) => !r.stageId && r.circuitId === circuitId && !r.categoryId) ||
    match((r) => !r.stageId && !r.circuitId && r.categoryId === categoryId) ||
    match((r) => r.isDefault) ||
    null
  );
}
