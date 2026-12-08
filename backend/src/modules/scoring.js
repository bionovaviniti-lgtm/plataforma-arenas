// Tabelas de pontuação e ranking (área administrativa)
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, parseId, conflict, notFound } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, MANAGERS } from '../middleware/auth.js';
import { validateScoringRule } from '../domain/scoring.js';
import { recomputeRanking } from '../services/tournament.js';
import { assertOwnedId } from '../lib/tenant.js';

export const scoringRouter = Router();

const ruleFields = z.object({
  name: z.string().trim().min(2).max(120),
  circuitId: z.number().int().positive().nullable().optional(),
  categoryId: z.number().int().positive().nullable().optional(),
  stageId: z.number().int().positive().nullable().optional(),
  isDefault: z.boolean(),
  placements: z.array(z.object({ from: z.number().int().min(1), to: z.number().int().min(1), points: z.number().min(0) })).min(1),
  participationPoints: z.number().min(0),
  pointsPerWin: z.number().min(0),
  rounding: z.enum(['NONE', 'ROUND', 'FLOOR', 'CEIL']),
  minMatchesPlayed: z.number().int().min(0),
});
const ruleSchema = ruleFields.extend({
  isDefault: ruleFields.shape.isDefault.default(false),
  participationPoints: ruleFields.shape.participationPoints.default(0),
  pointsPerWin: ruleFields.shape.pointsPerWin.default(0),
  rounding: ruleFields.shape.rounding.default('NONE'),
  minMatchesPlayed: ruleFields.shape.minMatchesPlayed.default(0),
});
const ruleUpdateSchema = ruleFields.partial();

scoringRouter.get('/', asyncHandler(async (req, res) => {
  res.json(await req.db.scoringRule.findMany({
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    include: { circuit: { select: { name: true } }, category: { select: { name: true } }, stage: { select: { name: true } } },
  }));
}));

async function saveRule(req, id) {
  await assertOwnedId(req.db.circuit, req.body.circuitId, 'Circuito');
  await assertOwnedId(req.db.category, req.body.categoryId, 'Categoria');
  await assertOwnedId(req.db.stage, req.body.stageId, 'Etapa');
  return req.db.$transaction(async (tx) => {
    const current = id ? await tx.scoringRule.findUnique({ where: { id } }) : null;
    if (id && !current) throw notFound('Tabela de pontuação');
    validateScoringRule({ ...(current || {}), ...req.body });
    if (req.body.isDefault) await tx.scoringRule.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    return id ? tx.scoringRule.update({ where: { id }, data: req.body }) : tx.scoringRule.create({ data: req.body });
  });
}

scoringRouter.post('/', requireRole(MANAGERS), validate(ruleSchema), asyncHandler(async (req, res) => {
  const rule = await saveRule(req);
  await audit(req, { action: 'CREATE', entity: 'ScoringRule', entityId: rule.id, summary: `Tabela ${rule.name} criada` });
  res.status(201).json(rule);
}));

// Alterar a tabela NÃO muda pontos já homologados: eles guardam a tabela usada.
scoringRouter.put('/:id', requireRole(MANAGERS), validate(ruleUpdateSchema), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const rule = await saveRule(req, id);
  await audit(req, { action: 'UPDATE', entity: 'ScoringRule', entityId: id, summary: `Tabela ${rule.name} atualizada`, details: req.body });
  res.json(rule);
}));

scoringRouter.delete('/:id', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const used = await req.db.stageCategory.count({ where: { scoringRuleId: id } });
  if (used) throw conflict('Esta tabela está vinculada a categorias de etapas.');
  const rule = await req.db.scoringRule.delete({ where: { id } });
  await audit(req, { action: 'DELETE', entity: 'ScoringRule', entityId: id, summary: `Tabela ${rule.name} excluída` });
  res.status(204).end();
}));

// ---------- Ranking ----------
export const rankingsRouter = Router();

export async function rankingTable(db, circuitId, categoryId) {
  const rows = await db.ranking.findMany({
    where: { circuitId, categoryId },
    orderBy: [{ position: { sort: 'asc', nulls: 'last' } }, { totalPoints: 'desc' }],
    include: { athlete: { select: { id: true, fullName: true, nickname: true, photoUrl: true } } },
  });
  const points = await db.athleteStagePoints.findMany({
    where: { circuitId, categoryId },
    include: { stageCategory: { include: { stage: { select: { id: true, name: true, date: true } } } } },
    orderBy: { homologatedAt: 'asc' },
  });
  const byAthlete = new Map();
  points.forEach((p) => {
    if (!byAthlete.has(p.athleteId)) byAthlete.set(p.athleteId, []);
    byAthlete.get(p.athleteId).push({ stage: p.stageCategory.stage, placement: p.placement, points: p.totalPoints });
  });
  return rows.map((r) => ({ ...r, stages: byAthlete.get(r.athleteId) || [] }));
}

rankingsRouter.get('/', validate(z.object({
  circuitId: z.coerce.number().int().positive(),
  categoryId: z.coerce.number().int().positive(),
}), 'query'), asyncHandler(async (req, res) => {
  const { circuitId, categoryId } = req.validatedQuery;
  res.json(await rankingTable(req.db, circuitId, categoryId));
}));

rankingsRouter.post('/recompute', requireRole(MANAGERS), validate(z.object({
  circuitId: z.number().int().positive(),
  categoryId: z.number().int().positive(),
})), asyncHandler(async (req, res) => {
  const { circuitId, categoryId } = req.body;
  await assertOwnedId(req.db.circuit, circuitId, 'Circuito');
  await assertOwnedId(req.db.category, categoryId, 'Categoria');
  const ranking = await req.db.$transaction((tx) => recomputeRanking(tx, circuitId, categoryId));
  await audit(req, { action: 'RECOMPUTE_RANKING', entity: 'Ranking', summary: 'Ranking recalculado', details: req.body });
  res.json({ athletes: ranking.length });
}));
