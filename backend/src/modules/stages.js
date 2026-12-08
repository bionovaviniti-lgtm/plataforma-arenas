import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, parseId, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, MANAGERS } from '../middleware/auth.js';
import { optionalDate, optionalText, tiebreakersSchema, standingPointsSchema } from './common.js';
import { registrationInclude, presentRegistration, registrationAthleteIds } from '../lib/registrations.js';
import { recomputeAllStandings } from '../services/tournament.js';
import { assertOwnedId } from '../lib/tenant.js';

const router = Router();

// ---------------------------------------------------------------------------
// Etapas
// ---------------------------------------------------------------------------
const stageFields = z.object({
  name: z.string().trim().min(2).max(120),
  date: optionalDate,
  location: optionalText,
  registrationStart: optionalDate,
  registrationEnd: optionalDate,
  format: z.enum(['GROUPS', 'GROUPS_KNOCKOUT', 'KNOCKOUT']),
  status: z.enum(['PLANNING', 'REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'IN_PROGRESS', 'FINISHED']),
  notes: optionalText,
});
const registrationWindowOk = (s) => !s.registrationStart || !s.registrationEnd || s.registrationStart <= s.registrationEnd;
const windowMessage = { message: 'O fim das inscrições é anterior ao início', path: ['registrationEnd'] };
const stageSchema = stageFields
  .extend({
    circuitId: z.number().int().positive(),
    format: stageFields.shape.format.default('GROUPS_KNOCKOUT'),
    status: stageFields.shape.status.default('PLANNING'),
    categoryIds: z.array(z.number().int().positive()).optional(),
  })
  .refine(registrationWindowOk, windowMessage);
// edição parcial, sem padrões (Zod 4 mantém .default() dentro de .partial())
const stageUpdateSchema = stageFields.partial().refine(registrationWindowOk, windowMessage);

const stageInclude = {
  circuit: { select: { id: true, name: true, status: true } },
  categories: {
    include: { category: { select: { id: true, name: true, sport: true } }, _count: { select: { registrations: true, matches: true } } },
    orderBy: { category: { name: 'asc' } },
  },
};

router.get('/', asyncHandler(async (req, res) => {
  const where = {};
  if (req.query.circuitId) where.circuitId = Number(req.query.circuitId);
  if (req.query.status) where.status = String(req.query.status);
  res.json(await req.db.stage.findMany({ where, include: stageInclude, orderBy: [{ date: 'desc' }, { id: 'desc' }] }));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const stage = await req.db.stage.findUnique({ where: { id: parseId(req.params.id) }, include: stageInclude });
  if (!stage) throw notFound('Etapa');
  res.json(stage);
}));

async function createStageCategory(tx, stageId, circuitId, categoryId) {
  const category = await tx.category.findUnique({ where: { id: categoryId } });
  if (!category) throw notFound('Categoria');
  const linked = await tx.circuitCategory.findUnique({ where: { circuitId_categoryId: { circuitId, categoryId } } });
  if (!linked) throw badRequest(`A categoria ${category.name} não faz parte deste circuito. Adicione-a ao circuito primeiro.`);
  return tx.stageCategory.create({
    data: {
      stageId,
      categoryId,
      participantType: category.participantType,
      groupSize: category.groupSize,
      minGroupSize: category.minGroupSize,
      maxGroupSize: category.maxGroupSize,
      qualifiersPerGroup: category.qualifiersPerGroup,
      tiebreakers: category.tiebreakers,
      standingPoints: category.standingPoints,
      scoreFormat: category.scoreFormat,
    },
  });
}

router.post('/', requireRole(MANAGERS), validate(stageSchema), asyncHandler(async (req, res) => {
  const { categoryIds = [], ...data } = req.body;
  const stage = await req.db.$transaction(async (tx) => {
    const circuit = await tx.circuit.findUnique({ where: { id: data.circuitId } });
    if (!circuit) throw notFound('Circuito');
    if (circuit.status === 'ARCHIVED') throw conflict('Circuito arquivado não recebe novas etapas.');
    const created = await tx.stage.create({ data });
    for (const categoryId of categoryIds) await createStageCategory(tx, created.id, data.circuitId, categoryId);
    return tx.stage.findUnique({ where: { id: created.id }, include: stageInclude });
  });
  await audit(req, { action: 'CREATE', entity: 'Stage', entityId: stage.id, summary: `Etapa ${stage.name} criada` });
  res.status(201).json(stage);
}));

router.put('/:id', requireRole(MANAGERS), validate(stageUpdateSchema), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (req.body.format) {
    const current = await req.db.stage.findUnique({ where: { id } });
    if (!current) throw notFound('Etapa');
    if (req.body.format !== current.format) {
      const started = await req.db.stageCategory.count({ where: { stageId: id, status: { not: 'REGISTRATION' } } });
      if (started) throw conflict('Já existem grupos ou chaves gerados nesta etapa. O formato não pode mudar.');
    }
  }
  const stage = await req.db.stage.update({ where: { id }, data: req.body, include: stageInclude });
  await audit(req, {
    action: 'UPDATE', entity: 'Stage', entityId: id, summary: `Etapa ${stage.name} atualizada`,
    details: { fields: Object.keys(req.body) },
  });
  res.json(stage);
}));

router.delete('/:id', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const regs = await req.db.registration.count({ where: { stageCategory: { stageId: id } } });
  if (regs) throw conflict('A etapa já tem participantes. Remova os inscritos antes de excluir.');
  const stage = await req.db.stage.delete({ where: { id } });
  await audit(req, { action: 'DELETE', entity: 'Stage', entityId: id, summary: `Etapa ${stage.name} excluída` });
  res.status(204).end();
}));

// ---------------------------------------------------------------------------
// Categorias da etapa (regras efetivas)
// ---------------------------------------------------------------------------
router.post('/:id/categories', requireRole(MANAGERS), validate(z.object({ categoryId: z.number().int().positive() })), asyncHandler(async (req, res) => {
  const stageId = parseId(req.params.id);
  const stage = await req.db.stage.findUnique({ where: { id: stageId } });
  if (!stage) throw notFound('Etapa');
  const sc = await req.db.$transaction((tx) => createStageCategory(tx, stageId, stage.circuitId, req.body.categoryId));
  await audit(req, { action: 'CREATE', entity: 'StageCategory', entityId: sc.id, summary: `Categoria adicionada à etapa ${stage.name}` });
  res.status(201).json(sc);
}));

const stageCategoryRulesSchema = z.object({
  participantType: z.enum(['FIXED_PAIR', 'ROTATING']).optional(),
  groupSize: z.number().int().min(2).max(12).optional(),
  minGroupSize: z.number().int().min(2).max(12).optional(),
  maxGroupSize: z.number().int().min(2).max(12).optional(),
  qualifiersPerGroup: z.number().int().min(1).max(8).optional(),
  tiebreakers: tiebreakersSchema.optional(),
  standingPoints: standingPointsSchema.optional(),
  scoringRuleId: z.number().int().positive().nullable().optional(),
  scoreFormat: z.object({
    unit: z.enum(['GAMES', 'POINTS']),
    setsToWin: z.number().int().min(1).max(3),
    target: z.number().int().min(1).max(99),
    lastSetTarget: z.number().int().min(1).max(99).nullable().optional(),
    winBy: z.number().int().min(1).max(2),
  }).optional(),
});

router.get('/categories/:scId', asyncHandler(async (req, res) => {
  const sc = await req.db.stageCategory.findUnique({
    where: { id: parseId(req.params.scId) },
    include: {
      stage: { include: { circuit: { select: { id: true, name: true } } } },
      category: true,
      scoringRule: true,
      _count: { select: { registrations: true, groups: true, matches: true } },
    },
  });
  if (!sc) throw notFound('Categoria da etapa');
  res.json(sc);
}));

router.put('/categories/:scId', requireRole(MANAGERS), validate(stageCategoryRulesSchema), asyncHandler(async (req, res) => {
  const id = parseId(req.params.scId);
  const current = await req.db.stageCategory.findUnique({ where: { id } });
  if (!current) throw notFound('Categoria da etapa');
  await assertOwnedId(req.db.scoringRule, req.body.scoringRuleId, 'Tabela de pontuação');
  const structural = ['participantType', 'groupSize', 'minGroupSize', 'maxGroupSize'];
  if (current.status !== 'REGISTRATION' && structural.some((k) => req.body[k] !== undefined)) {
    throw conflict('Os grupos já foram criados. Desfaça os grupos para mudar o formato ou o tamanho.');
  }
  if (req.body.participantType && req.body.participantType !== current.participantType) {
    const regs = await req.db.registration.count({ where: { stageCategoryId: id } });
    if (regs) throw conflict('Remova os inscritos antes de trocar entre duplas fixas e rotativas.');
  }
  if (req.body.qualifiersPerGroup !== undefined && req.body.qualifiersPerGroup !== current.qualifiersPerGroup
      && ['KNOCKOUT_CONFIRMED', 'HOMOLOGATED'].includes(current.status)) {
    throw conflict('A chave do mata-mata já foi criada. Desfaça a chave para mudar o número de classificados.');
  }
  const merged = { ...current, ...req.body };
  if (!(merged.minGroupSize <= merged.groupSize && merged.groupSize <= merged.maxGroupSize)) {
    throw badRequest('O tamanho alvo do grupo precisa ficar entre o mínimo e o máximo.');
  }
  const sc = await req.db.$transaction(async (tx) => {
    const updated = await tx.stageCategory.update({ where: { id }, data: req.body });
    if ((req.body.tiebreakers || req.body.standingPoints) && current.status !== 'REGISTRATION') {
      await recomputeAllStandings(tx, id);
    }
    return updated;
  }, { timeout: 30000 });
  await audit(req, { action: 'UPDATE', entity: 'StageCategory', entityId: id, summary: 'Regras da categoria na etapa atualizadas', details: req.body });
  res.json(sc);
}));

router.delete('/categories/:scId', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  const id = parseId(req.params.scId);
  const regs = await req.db.registration.count({ where: { stageCategoryId: id } });
  if (regs) throw conflict('Remova os inscritos antes de retirar a categoria da etapa.');
  await req.db.stageCategory.delete({ where: { id } });
  await audit(req, { action: 'DELETE', entity: 'StageCategory', entityId: id, summary: 'Categoria removida da etapa' });
  res.status(204).end();
}));

// ---------------------------------------------------------------------------
// Inscrições (lançadas pela arena; as inscrições em si são feitas fora do sistema)
// ---------------------------------------------------------------------------
router.get('/categories/:scId/registrations', asyncHandler(async (req, res) => {
  const regs = await req.db.registration.findMany({
    where: { stageCategoryId: parseId(req.params.scId) },
    include: registrationInclude,
    orderBy: [{ seed: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
  });
  res.json(regs.map(presentRegistration));
}));

async function assertEditable(tx, stageCategoryId) {
  const sc = await tx.stageCategory.findUnique({ where: { id: stageCategoryId }, include: { category: true } });
  if (!sc) throw notFound('Categoria da etapa');
  if (sc.status !== 'REGISTRATION') {
    throw conflict('Os grupos já foram gerados. Desfaça os grupos para alterar os inscritos.');
  }
  return sc;
}

async function busyAthletes(tx, stageCategoryId) {
  const regs = await tx.registration.findMany({
    where: { stageCategoryId, status: 'ACTIVE' },
    include: { pair: true },
  });
  return new Set(regs.flatMap(registrationAthleteIds));
}

async function findOrCreatePair(tx, a, b) {
  if (a === b) throw badRequest('Uma dupla precisa de dois atletas diferentes.');
  const [athlete1Id, athlete2Id] = a < b ? [a, b] : [b, a];
  const found = await tx.athlete.findMany({ where: { id: { in: [athlete1Id, athlete2Id] } }, select: { id: true, active: true, fullName: true } });
  if (found.length !== 2) throw notFound('Atleta');
  const inactive = found.find((x) => !x.active);
  if (inactive) throw conflict(`${inactive.fullName} está inativo.`);
  return tx.pair.upsert({
    where: { athlete1Id_athlete2Id: { athlete1Id, athlete2Id } },
    update: {},
    create: { athlete1Id, athlete2Id },
  });
}

// Garante que o atleta inscrito fique ligado à categoria (aparece no filtro de atletas)
async function linkCategory(tx, athleteIds, categoryId) {
  await tx.athleteCategory.createMany({ data: athleteIds.map((athleteId) => ({ athleteId, categoryId })), skipDuplicates: true });
}

async function assertCapacity(tx, sc) {
  if (!sc.category.maxParticipants) return;
  const total = await tx.registration.count({ where: { stageCategoryId: sc.id, status: 'ACTIVE' } });
  if (total > sc.category.maxParticipants) {
    throw conflict(`A categoria aceita no máximo ${sc.category.maxParticipants} participantes.`);
  }
}

async function addRegistration(tx, sc, entry, busy) {
  if (sc.participantType === 'FIXED_PAIR') {
    if (!entry.athlete2Id) throw badRequest('Nesta categoria cada inscrição é uma dupla: informe os dois atletas.');
    for (const id of [entry.athlete1Id, entry.athlete2Id]) {
      if (busy.has(id)) throw conflict('Um dos atletas já está inscrito nesta categoria da etapa.');
    }
    const pair = await findOrCreatePair(tx, entry.athlete1Id, entry.athlete2Id);
    busy.add(entry.athlete1Id);
    busy.add(entry.athlete2Id);
    await linkCategory(tx, [entry.athlete1Id, entry.athlete2Id], sc.categoryId);
    return tx.registration.create({ data: { stageCategoryId: sc.id, pairId: pair.id, seed: entry.seed ?? null }, include: registrationInclude });
  }
  if (entry.athlete2Id) throw badRequest('Nesta categoria as duplas são rotativas: inscreva um atleta por vez.');
  if (busy.has(entry.athlete1Id)) throw conflict('Este atleta já está inscrito nesta categoria da etapa.');
  const athlete = await tx.athlete.findUnique({ where: { id: entry.athlete1Id } });
  if (!athlete) throw notFound('Atleta');
  if (!athlete.active) throw conflict(`${athlete.fullName} está inativo.`);
  busy.add(entry.athlete1Id);
  await linkCategory(tx, [athlete.id], sc.categoryId);
  return tx.registration.create({ data: { stageCategoryId: sc.id, athleteId: athlete.id, seed: entry.seed ?? null }, include: registrationInclude });
}

const entrySchema = z.object({
  athlete1Id: z.number().int().positive(),
  athlete2Id: z.number().int().positive().nullable().optional(),
  seed: z.number().int().positive().nullable().optional(),
});

router.post('/categories/:scId/registrations', requireRole(MANAGERS), validate(entrySchema), asyncHandler(async (req, res) => {
  const scId = parseId(req.params.scId);
  const reg = await req.db.$transaction(async (tx) => {
    const sc = await assertEditable(tx, scId);
    const created = await addRegistration(tx, sc, req.body, await busyAthletes(tx, scId));
    await assertCapacity(tx, sc);
    return created;
  });
  const presented = presentRegistration(reg);
  await audit(req, { action: 'CREATE', entity: 'Registration', entityId: reg.id, summary: `Inscrito: ${presented.label}` });
  res.status(201).json(presented);
}));

// Lote: por ids ou por nomes ("Fulano / Ciclano" em duplas, um nome por linha em rotativas).
// Nomes não encontrados viram atletas novos, ligados à categoria.
const bulkSchema = z.object({
  entries: z.array(entrySchema).optional(),
  lines: z.array(z.string().trim().min(2)).optional(),
});

router.post('/categories/:scId/registrations/bulk', requireRole(MANAGERS), validate(bulkSchema), asyncHandler(async (req, res) => {
  const scId = parseId(req.params.scId);
  const created = await req.db.$transaction(async (tx) => {
    const sc = await assertEditable(tx, scId);
    const busy = await busyAthletes(tx, scId);
    const entries = [...(req.body.entries || [])];
    const resolveName = async (raw) => {
      const name = raw.trim();
      const found = await tx.athlete.findFirst({ where: { fullName: { equals: name, mode: 'insensitive' } } });
      if (found) return found.id;
      const athlete = await tx.athlete.create({ data: { fullName: name, categories: { create: [{ categoryId: sc.categoryId }] } } });
      return athlete.id;
    };
    for (const [index, line] of (req.body.lines || []).entries()) {
      const parts = line.split(/\s*[/;|]\s*/).filter(Boolean);
      if (sc.participantType === 'FIXED_PAIR' && parts.length !== 2) {
        throw badRequest(`Linha ${index + 1}: informe a dupla no formato "Atleta 1 / Atleta 2".`);
      }
      if (sc.participantType === 'ROTATING' && parts.length !== 1) {
        throw badRequest(`Linha ${index + 1}: em duplas rotativas informe um atleta por linha.`);
      }
      const ids = [];
      for (const p of parts) ids.push(await resolveName(p));
      entries.push({ athlete1Id: ids[0], athlete2Id: ids[1] ?? null });
    }
    const out = [];
    for (const entry of entries) out.push(await addRegistration(tx, sc, entry, busy));
    await assertCapacity(tx, sc);
    return out;
  });
  await audit(req, { action: 'CREATE', entity: 'Registration', summary: `${created.length} inscrições lançadas em lote`, details: { stageCategoryId: scId } });
  res.status(201).json(created.map(presentRegistration));
}));

router.put('/registrations/:regId', requireRole(MANAGERS), validate(z.object({ seed: z.number().int().positive().nullable() })), asyncHandler(async (req, res) => {
  const id = parseId(req.params.regId);
  const reg = await req.db.registration.update({ where: { id }, data: { seed: req.body.seed }, include: registrationInclude });
  await audit(req, { action: 'UPDATE', entity: 'Registration', entityId: id, summary: `Cabeça de chave de ${presentRegistration(reg).label}: ${req.body.seed ?? 'nenhum'}` });
  res.json(presentRegistration(reg));
}));

router.delete('/registrations/:regId', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  const id = parseId(req.params.regId);
  const label = await req.db.$transaction(async (tx) => {
    const reg = await tx.registration.findUnique({ where: { id }, include: registrationInclude });
    if (!reg) throw notFound('Inscrição');
    await assertEditable(tx, reg.stageCategoryId);
    await tx.registration.delete({ where: { id } });
    return presentRegistration(reg).label;
  });
  await audit(req, { action: 'DELETE', entity: 'Registration', entityId: id, summary: `Inscrição removida: ${label}` });
  res.status(204).end();
}));

export default router;
