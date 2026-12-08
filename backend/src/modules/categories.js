import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, parseId, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, MANAGERS } from '../middleware/auth.js';
import { optionalText, tiebreakersSchema, standingPointsSchema } from './common.js';

const router = Router();

const scoreFormatSchema = z
  .object({
    unit: z.enum(['GAMES', 'POINTS']),
    setsToWin: z.number().int().min(1).max(3),
    target: z.number().int().min(1).max(99),
    lastSetTarget: z.number().int().min(1).max(99).nullable().optional(),
    winBy: z.number().int().min(1).max(2),
  });

// Formatos de placar mais comuns de cada esporte (podem ser alterados por categoria)
export const DEFAULT_SCORE_FORMATS = {
  BEACH_TENNIS: { unit: 'GAMES', setsToWin: 1, target: 6, winBy: 1 },
  BEACH_VOLLEYBALL: { unit: 'POINTS', setsToWin: 2, target: 21, lastSetTarget: 15, winBy: 2 },
  FOOTVOLLEY: { unit: 'POINTS', setsToWin: 1, target: 18, winBy: 2 },
};

const categoryFields = z.object({
  name: z.string().trim().min(1).max(80),
  description: optionalText,
  sport: z.enum(['BEACH_TENNIS', 'BEACH_VOLLEYBALL', 'FOOTVOLLEY']),
  scoreFormat: scoreFormatSchema,
  modality: z.enum(['MALE', 'FEMALE', 'MIXED', 'OPEN']),
  participantType: z.enum(['FIXED_PAIR', 'ROTATING']),
  rules: optionalText,
  minParticipants: z.number().int().min(2),
  maxParticipants: z.number().int().min(2).nullable().optional(),
  groupSize: z.number().int().min(2).max(12),
  minGroupSize: z.number().int().min(2).max(12),
  maxGroupSize: z.number().int().min(2).max(12),
  qualifiersPerGroup: z.number().int().min(1).max(8),
  tiebreakers: tiebreakersSchema,
  standingPoints: standingPointsSchema,
  active: z.boolean(),
});

const categorySchema = categoryFields.extend({
  sport: categoryFields.shape.sport.default('BEACH_TENNIS'),
  scoreFormat: scoreFormatSchema.optional(),
  modality: categoryFields.shape.modality.default('OPEN'),
  participantType: categoryFields.shape.participantType.default('FIXED_PAIR'),
  minParticipants: categoryFields.shape.minParticipants.default(3),
  groupSize: categoryFields.shape.groupSize.default(4),
  minGroupSize: categoryFields.shape.minGroupSize.default(3),
  maxGroupSize: categoryFields.shape.maxGroupSize.default(5),
  qualifiersPerGroup: categoryFields.shape.qualifiersPerGroup.default(2),
  tiebreakers: tiebreakersSchema.default(['WINS', 'SET_DIFF', 'GAME_DIFF', 'HEAD_TO_HEAD']),
  standingPoints: standingPointsSchema.default({ win: 1, loss: 0 }),
  active: categoryFields.shape.active.default(true),
});
const categoryUpdateSchema = categoryFields.partial();

// Regras que dependem de mais de um campo, checadas sobre o resultado final (criação ou edição)
function assertCategoryConsistency(c, arena) {
  const sports = Array.isArray(arena?.sports) ? arena.sports : [];
  if (c.sport && sports.length && !sports.includes(c.sport)) {
    throw badRequest('Este esporte não está habilitado para a arena.');
  }
  if (!(c.minGroupSize <= c.groupSize && c.groupSize <= c.maxGroupSize)) {
    throw badRequest('O tamanho alvo do grupo precisa ficar entre o mínimo e o máximo.');
  }
  if (c.maxParticipants && c.maxParticipants < c.minParticipants) {
    throw badRequest('O máximo de participantes precisa ser maior que o mínimo.');
  }
}

router.get('/', asyncHandler(async (req, res) => {
  const where = req.query.active === 'true' ? { active: true } : {};
  res.json(await req.db.category.findMany({ where, orderBy: { name: 'asc' }, include: { _count: { select: { athletes: true } } } }));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const category = await req.db.category.findUnique({ where: { id: parseId(req.params.id) } });
  if (!category) throw notFound('Categoria');
  res.json(category);
}));

router.post('/', requireRole(MANAGERS), validate(categorySchema), asyncHandler(async (req, res) => {
  assertCategoryConsistency(req.body, req.arena);
  const data = { ...req.body, scoreFormat: req.body.scoreFormat ?? DEFAULT_SCORE_FORMATS[req.body.sport] };
  const category = await req.db.category.create({ data });
  await audit(req, { action: 'CREATE', entity: 'Category', entityId: category.id, summary: `Categoria ${category.name} criada` });
  res.status(201).json(category);
}));

router.put('/:id', requireRole(MANAGERS), validate(categoryUpdateSchema), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const current = await req.db.category.findUnique({ where: { id } });
  if (!current) throw notFound('Categoria');
  assertCategoryConsistency({ ...current, ...req.body }, req.arena);
  const data = { ...req.body };
  if (data.sport && data.sport !== current.sport && !data.scoreFormat) data.scoreFormat = DEFAULT_SCORE_FORMATS[data.sport];
  const category = await req.db.category.update({ where: { id }, data });
  await audit(req, { action: 'UPDATE', entity: 'Category', entityId: id, summary: `Categoria ${category.name} atualizada` });
  res.json(category);
}));

router.delete('/:id', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const used = await req.db.stageCategory.count({ where: { categoryId: id } });
  if (used) throw conflict('Esta categoria já foi usada em etapas. Desative-a para preservar o histórico.');
  const category = await req.db.category.delete({ where: { id } });
  await audit(req, { action: 'DELETE', entity: 'Category', entityId: id, summary: `Categoria ${category.name} excluída` });
  res.status(204).end();
}));

export default router;
