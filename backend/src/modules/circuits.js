import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, parseId, notFound, conflict } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, MANAGERS } from '../middleware/auth.js';
import { optionalDate, optionalText } from './common.js';
import { assertOwnedIds, assertOwnedId } from '../lib/tenant.js';

const router = Router();

const rankingConfigSchema = z.object({
  countBestStages: z.number().int().min(1).nullable().optional(),
  minStagesForRanking: z.number().int().min(0).optional(),
});

// Campos sem valores padrão: a edição (parcial) só altera o que foi enviado.
// Atenção (Zod 4): .partial() mantém os .default(), por isso os padrões ficam só na criação.
const circuitFields = z.object({
  name: z.string().trim().min(2).max(120),
  description: optionalText,
  seasonId: z.number().int().positive().nullable().optional(),
  period: z.enum(['QUARTERLY', 'SEMIANNUAL', 'ANNUAL', 'CUSTOM']),
  startDate: optionalDate,
  endDate: optionalDate,
  status: z.enum(['PLANNING', 'ACTIVE', 'FINISHED', 'ARCHIVED']),
  rules: optionalText,
  rankingConfig: rankingConfigSchema,
  categoryIds: z.array(z.number().int().positive()),
});
const datesInOrder = (c) => !c.startDate || !c.endDate || c.startDate <= c.endDate;
const circuitSchema = circuitFields
  .extend({
    period: circuitFields.shape.period.default('ANNUAL'),
    status: circuitFields.shape.status.default('PLANNING'),
    rankingConfig: rankingConfigSchema.default({}),
    categoryIds: circuitFields.shape.categoryIds.default([]),
  })
  .refine(datesInOrder, { message: 'A data de encerramento é anterior ao início', path: ['endDate'] });
const circuitUpdateSchema = circuitFields
  .partial()
  .refine(datesInOrder, { message: 'A data de encerramento é anterior ao início', path: ['endDate'] });

const include = {
  season: true,
  categories: { include: { category: { select: { id: true, name: true, modality: true, participantType: true } } } },
  _count: { select: { stages: true } },
};

const present = (c) => ({ ...c, categories: c.categories.map((cc) => cc.category) });

router.get('/', asyncHandler(async (req, res) => {
  const where = {};
  if (req.query.status) where.status = String(req.query.status);
  if (req.query.seasonId) where.seasonId = Number(req.query.seasonId);
  const circuits = await req.db.circuit.findMany({ where, include, orderBy: [{ startDate: 'desc' }, { id: 'desc' }] });
  res.json(circuits.map(present));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const circuit = await req.db.circuit.findUnique({
    where: { id: parseId(req.params.id) },
    include: { ...include, stages: { orderBy: { date: 'asc' }, select: { id: true, name: true, date: true, status: true, location: true } } },
  });
  if (!circuit) throw notFound('Circuito');
  res.json(present(circuit));
}));

router.post('/', requireRole(MANAGERS), validate(circuitSchema), asyncHandler(async (req, res) => {
  const { categoryIds, ...data } = req.body;
  await assertOwnedIds(req.db.category, categoryIds, 'Categoria');
  await assertOwnedId(req.db.season, data.seasonId, 'Temporada');
  const circuit = await req.db.circuit.create({
    data: { ...data, categories: { create: categoryIds.map((categoryId) => ({ categoryId })) } },
    include,
  });
  await audit(req, { action: 'CREATE', entity: 'Circuit', entityId: circuit.id, summary: `Circuito ${circuit.name} criado` });
  res.status(201).json(present(circuit));
}));

router.put('/:id', requireRole(MANAGERS), validate(circuitUpdateSchema), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const { categoryIds, ...data } = req.body;
  await assertOwnedIds(req.db.category, categoryIds, 'Categoria');
  await assertOwnedId(req.db.season, data.seasonId, 'Temporada');
  const circuit = await req.db.$transaction(async (tx) => {
    if (!(await tx.circuit.count({ where: { id } }))) throw notFound('Circuito');
    if (categoryIds) {
      // categorias com etapas já cadastradas não podem sair do circuito
      const inUse = await tx.stageCategory.findMany({
        where: { stage: { circuitId: id }, categoryId: { notIn: categoryIds } },
        select: { category: { select: { name: true } } },
      });
      if (inUse.length) {
        throw conflict(`A categoria ${inUse[0].category.name} já tem etapas neste circuito e não pode ser removida.`);
      }
      await tx.circuitCategory.deleteMany({ where: { circuitId: id } });
      await tx.circuitCategory.createMany({ data: categoryIds.map((categoryId) => ({ circuitId: id, categoryId })) });
    }
    return tx.circuit.update({ where: { id }, data, include });
  });
  await audit(req, {
    action: 'UPDATE', entity: 'Circuit', entityId: id, summary: `Circuito ${circuit.name} atualizado`,
    details: { fields: Object.keys(req.body) },
  });
  res.json(present(circuit));
}));

// Arquivar nunca apaga histórico: apenas muda o status.
router.post('/:id/archive', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const circuit = await req.db.circuit.update({ where: { id }, data: { status: 'ARCHIVED' } });
  await audit(req, { action: 'ARCHIVE', entity: 'Circuit', entityId: id, summary: `Circuito ${circuit.name} arquivado` });
  res.json(circuit);
}));

// Exclusão só é permitida para circuitos sem etapas (sem histórico).
router.delete('/:id', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const stages = await req.db.stage.count({ where: { circuitId: id } });
  if (stages) throw conflict('Este circuito tem etapas. Arquive-o para preservar o histórico.');
  const circuit = await req.db.circuit.delete({ where: { id } });
  await audit(req, { action: 'DELETE', entity: 'Circuit', entityId: id, summary: `Circuito ${circuit.name} excluído` });
  res.status(204).end();
}));

export default router;
