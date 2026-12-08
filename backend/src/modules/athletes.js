import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, parseId, notFound, conflict } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, MANAGERS } from '../middleware/auth.js';
import { optionalDate, optionalText, paginationQuery } from './common.js';
import { assertOwnedIds } from '../lib/tenant.js';

const router = Router();

const athleteFields = z.object({
  fullName: z.string().trim().min(2, 'Informe o nome completo').max(120),
  nickname: optionalText,
  photoUrl: optionalText,
  birthDate: optionalDate.refine((d) => !d || d <= new Date(), 'A data de nascimento está no futuro'),
  phone: z
    .union([z.null(), z.literal(''), z.string().trim().regex(/^[0-9()+\-\s]{8,20}$/, 'Telefone inválido')])
    .transform((v) => v || null)
    .optional(),
  email: z.union([z.null(), z.literal(''), z.string().trim().email('E-mail inválido')]).transform((v) => v || null).optional(),
  active: z.boolean(),
  categoryIds: z.array(z.number().int().positive()),
});
const athleteSchema = athleteFields.extend({
  active: athleteFields.shape.active.default(true),
  categoryIds: athleteFields.shape.categoryIds.default([]),
});
const athleteUpdateSchema = athleteFields.partial();

const include = { categories: { include: { category: { select: { id: true, name: true } } } } };
const present = (a) => ({ ...a, categories: a.categories.map((c) => c.category) });

router.get('/', validate(paginationQuery.extend({
  categoryId: z.coerce.number().int().optional(),
  active: z.enum(['true', 'false']).optional(),
}), 'query'), asyncHandler(async (req, res) => {
  const { page, pageSize, search, categoryId, active } = req.validatedQuery;
  const where = {};
  if (search) {
    where.OR = [
      { fullName: { contains: search, mode: 'insensitive' } },
      { nickname: { contains: search, mode: 'insensitive' } },
    ];
  }
  if (categoryId) where.categories = { some: { categoryId } };
  if (active) where.active = active === 'true';
  const [total, items] = await req.db.$transaction([
    req.db.athlete.count({ where }),
    req.db.athlete.findMany({ where, include, orderBy: { fullName: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  res.json({ total, page, pageSize, items: items.map(present) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const athlete = await req.db.athlete.findUnique({ where: { id: parseId(req.params.id) }, include });
  if (!athlete) throw notFound('Atleta');
  res.json(present(athlete));
}));

router.post('/', requireRole(MANAGERS), validate(athleteSchema), asyncHandler(async (req, res) => {
  const { categoryIds, ...data } = req.body;
  await assertOwnedIds(req.db.category, categoryIds, 'Categoria');
  const athlete = await req.db.athlete.create({
    data: { ...data, categories: { create: categoryIds.map((categoryId) => ({ categoryId })) } },
    include,
  });
  await audit(req, { action: 'CREATE', entity: 'Athlete', entityId: athlete.id, summary: `Atleta ${athlete.fullName} cadastrado` });
  res.status(201).json(present(athlete));
}));

// Cadastro em lote: uma lista de nomes (um por linha no painel)
const bulkSchema = z.object({
  names: z.array(z.string().trim().min(2)).min(1).max(500),
  categoryIds: z.array(z.number().int().positive()).default([]),
});

router.post('/bulk', requireRole(MANAGERS), validate(bulkSchema), asyncHandler(async (req, res) => {
  await assertOwnedIds(req.db.category, req.body.categoryIds, 'Categoria');
  // mantém a primeira grafia de cada nome repetido na lista
  const unique = [];
  const seenNames = new Set();
  for (const n of req.body.names) {
    if (!seenNames.has(n.toLowerCase())) {
      seenNames.add(n.toLowerCase());
      unique.push(n);
    }
  }
  const existing = await req.db.athlete.findMany({
    where: { OR: unique.map((n) => ({ fullName: { equals: n, mode: 'insensitive' } })) },
    select: { fullName: true },
  });
  const existingNames = new Set(existing.map((e) => e.fullName.toLowerCase()));
  const toCreate = unique.filter((n) => !existingNames.has(n.toLowerCase()));
  const created = await req.db.$transaction(
    toCreate.map((fullName) =>
      req.db.athlete.create({
        data: { fullName, categories: { create: req.body.categoryIds.map((categoryId) => ({ categoryId })) } },
        include,
      })
    )
  );
  await audit(req, {
    action: 'CREATE', entity: 'Athlete', summary: `${created.length} atletas cadastrados em lote`,
    details: { created: created.map((a) => a.id), skipped: existing.map((e) => e.fullName) },
  });
  res.status(201).json({ created: created.map(present), skipped: existing.map((e) => e.fullName) });
}));

router.put('/:id', requireRole(MANAGERS), validate(athleteUpdateSchema), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const { categoryIds, ...data } = req.body;
  await assertOwnedIds(req.db.category, categoryIds, 'Categoria');
  const athlete = await req.db.$transaction(async (tx) => {
    if (!(await tx.athlete.count({ where: { id } }))) throw notFound('Atleta');
    if (categoryIds) {
      await tx.athleteCategory.deleteMany({ where: { athleteId: id } });
      data.categories = { create: categoryIds.map((categoryId) => ({ categoryId })) };
    }
    return tx.athlete.update({ where: { id }, data, include });
  });
  await audit(req, { action: 'UPDATE', entity: 'Athlete', entityId: id, summary: `Atleta ${athlete.fullName} atualizado` });
  res.json(present(athlete));
}));

// Atletas com histórico não são apagados: devem ser desativados.
router.delete('/:id', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const [regs, pairs] = await Promise.all([
    req.db.registration.count({ where: { athleteId: id } }),
    req.db.pair.count({ where: { OR: [{ athlete1Id: id }, { athlete2Id: id }] } }),
  ]);
  if (regs || pairs) throw conflict('Este atleta tem histórico de participações. Desative-o em vez de excluir.');
  const athlete = await req.db.athlete.delete({ where: { id } });
  await audit(req, { action: 'DELETE', entity: 'Athlete', entityId: id, summary: `Atleta ${athlete.fullName} excluído` });
  res.status(204).end();
}));

export default router;
