// Painel da plataforma (dono do sistema): arenas, logos, planos, vencimentos e suporte.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler, parseId, notFound, conflict } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { authenticatePlatform, signToken } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { hexColor, optionalDate, optionalText } from './common.js';
import { bookingSettingsSchema } from './settings.js';
import { handleUpload, saveImage } from '../lib/uploads.js';

const router = Router();
router.use(authenticatePlatform);

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, 'Subdomínio com letras minúsculas, números e hífen (2 a 40 caracteres)')
  .refine((s) => !env.reservedSubdomains.includes(s), 'Este subdomínio é reservado pela plataforma');

const sportsSchema = z.array(z.enum(['BEACH_TENNIS', 'BEACH_VOLLEYBALL', 'FOOTVOLLEY'])).min(1, 'Escolha pelo menos um esporte');
const modulesSchema = z.object({ tournaments: z.boolean(), bookings: z.boolean(), menu: z.boolean() });

const arenaFields = z.object({
  slug: slugSchema,
  customDomain: z.union([z.null(), z.literal(''), z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Domínio inválido')])
    .transform((v) => v || null).optional(),
  name: z.string().trim().min(2).max(120),
  logoUrl: optionalText,
  primaryColor: hexColor,
  secondaryColor: hexColor,
  accentColor: hexColor,
  instagram: optionalText,
  whatsapp: optionalText,
  city: optionalText,
  address: optionalText,
  timezone: z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat('pt-BR', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Fuso horário inválido'),
  sports: sportsSchema,
  modules: modulesSchema,
  bookingSettings: bookingSettingsSchema,
  status: z.enum(['TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED']),
  plan: optionalText,
  monthlyPriceCents: z.number().int().min(0).nullable().optional(),
  nextDueDate: optionalDate,
  billingNotes: optionalText,
});

const createSchema = arenaFields
  .partial()
  .extend({
    slug: slugSchema,
    name: z.string().trim().min(2).max(120),
    admin: z.object({
      name: z.string().trim().min(2),
      email: z.string().trim().toLowerCase().email('E-mail do administrador inválido'),
      password: z.string().min(8, 'A senha do administrador precisa ter pelo menos 8 caracteres'),
    }),
  });

const withCounts = { _count: { select: { users: true } } };

router.get('/dashboard', asyncHandler(async (_req, res) => {
  const arenas = await prisma.arena.findMany({ select: { status: true, monthlyPriceCents: true, nextDueDate: true } });
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const byStatus = arenas.reduce((acc, a) => ({ ...acc, [a.status]: (acc[a.status] || 0) + 1 }), {});
  const billable = arenas.filter((a) => a.status === 'ACTIVE');
  res.json({
    total: arenas.length,
    byStatus,
    monthlyRevenueCents: billable.reduce((s, a) => s + (a.monthlyPriceCents || 0), 0),
    overdue: billable.filter((a) => a.nextDueDate && a.nextDueDate < today).length,
    recentActivity: await prisma.auditLog.findMany({
      where: { arenaId: null }, orderBy: { createdAt: 'desc' }, take: 15, include: { user: { select: { name: true } } },
    }),
  });
}));

router.get('/arenas', asyncHandler(async (req, res) => {
  const where = {};
  if (req.query.status) where.status = String(req.query.status);
  if (req.query.search) {
    const q = String(req.query.search);
    where.OR = [{ name: { contains: q, mode: 'insensitive' } }, { slug: { contains: q.toLowerCase() } }];
  }
  const arenas = await prisma.arena.findMany({ where, include: withCounts, orderBy: { name: 'asc' } });
  const today = new Date();
  res.json(arenas.map((a) => ({ ...a, overdue: a.status === 'ACTIVE' && !!a.nextDueDate && a.nextDueDate < today, url: arenaUrl(a) })));
}));

function arenaUrl(arena) {
  if (arena.customDomain) return `https://${arena.customDomain}`;
  return env.platformDomain ? `https://${arena.slug}.${env.platformDomain}` : null;
}

router.get('/arenas/:id', asyncHandler(async (req, res) => {
  const arena = await prisma.arena.findUnique({
    where: { id: parseId(req.params.id) },
    include: { users: { select: { id: true, name: true, email: true, role: true, active: true, lastLoginAt: true }, orderBy: { name: 'asc' } } },
  });
  if (!arena) throw notFound('Arena');
  res.json({ ...arena, url: arenaUrl(arena) });
}));

router.post('/arenas', validate(createSchema), asyncHandler(async (req, res) => {
  const { admin, ...data } = req.body;
  if (await prisma.arena.findUnique({ where: { slug: data.slug } })) throw conflict('Este subdomínio já está em uso.');
  if (await prisma.adminUser.findUnique({ where: { email: admin.email } })) throw conflict('Já existe um usuário com o e-mail do administrador.');
  const arena = await prisma.$transaction(async (tx) => {
    const created = await tx.arena.create({ data });
    await tx.adminUser.create({
      data: { arenaId: created.id, name: admin.name, email: admin.email, role: 'ADMIN', passwordHash: await bcrypt.hash(admin.password, 12) },
    });
    return created;
  });
  await audit(req, { action: 'CREATE', entity: 'Arena', entityId: arena.id, arenaId: null, summary: `Arena ${arena.name} (${arena.slug}) criada` });
  res.status(201).json({ ...arena, url: arenaUrl(arena) });
}));

router.put('/arenas/:id', validate(arenaFields.partial()), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const current = await prisma.arena.findUnique({ where: { id } });
  if (!current) throw notFound('Arena');
  if (req.body.slug && req.body.slug !== current.slug && (await prisma.arena.findUnique({ where: { slug: req.body.slug } }))) {
    throw conflict('Este subdomínio já está em uso.');
  }
  const data = { ...req.body };
  if (data.bookingSettings) data.bookingSettings = { ...(current.bookingSettings || {}), ...data.bookingSettings };
  const arena = await prisma.arena.update({ where: { id }, data });
  const statusChanged = data.status && data.status !== current.status;
  await audit(req, {
    action: statusChanged ? 'STATUS' : 'UPDATE', entity: 'Arena', entityId: id, arenaId: null,
    summary: statusChanged ? `Arena ${arena.name}: ${current.status} → ${arena.status}` : `Arena ${arena.name} atualizada`,
    details: { fields: Object.keys(req.body) },
  });
  res.json({ ...arena, url: arenaUrl(arena) });
}));

// Registra o pagamento da mensalidade: ativa a arena e avança o vencimento
router.post('/arenas/:id/payments', validate(z.object({
  paidUntil: optionalDate,
  months: z.number().int().min(1).max(24).default(1),
  note: z.string().trim().max(200).optional(),
})), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const current = await prisma.arena.findUnique({ where: { id } });
  if (!current) throw notFound('Arena');
  let next = req.body.paidUntil;
  if (!next) {
    const base = current.nextDueDate && current.nextDueDate > new Date() ? new Date(current.nextDueDate) : new Date();
    base.setMonth(base.getMonth() + req.body.months);
    next = base;
  }
  const arena = await prisma.arena.update({ where: { id }, data: { nextDueDate: next, status: 'ACTIVE' } });
  await audit(req, {
    action: 'PAYMENT', entity: 'Arena', entityId: id, arenaId: null,
    summary: `Pagamento registrado: ${arena.name} até ${next.toISOString().slice(0, 10)}`, details: { note: req.body.note },
  });
  res.json(arena);
}));

router.post('/arenas/:id/users', validate(z.object({
  name: z.string().trim().min(2),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8),
  role: z.enum(['ADMIN', 'ORGANIZER', 'RESULTS_OPERATOR', 'ATTENDANT']).default('ADMIN'),
})), asyncHandler(async (req, res) => {
  const arenaId = parseId(req.params.id);
  if (!(await prisma.arena.findUnique({ where: { id: arenaId } }))) throw notFound('Arena');
  const { password, ...data } = req.body;
  const user = await prisma.adminUser.create({
    data: { ...data, arenaId, passwordHash: await bcrypt.hash(password, 12) },
    select: { id: true, name: true, email: true, role: true, active: true },
  });
  await audit(req, { action: 'CREATE', entity: 'AdminUser', entityId: user.id, arenaId: null, summary: `Usuário ${user.email} criado para a arena ${arenaId}` });
  res.status(201).json(user);
}));

// Entrar no painel da arena para dar suporte: token curto, marcado como suporte e auditado na arena
router.post('/arenas/:id/enter', asyncHandler(async (req, res) => {
  const arena = await prisma.arena.findUnique({ where: { id: parseId(req.params.id) } });
  if (!arena) throw notFound('Arena');
  const token = signToken(req.user, { arenaId: arena.id, impersonatedBy: req.user.id, expiresIn: '2h' });
  await audit(req, { action: 'SUPPORT_ENTER', entity: 'Arena', entityId: arena.id, arenaId: arena.id, summary: `${req.user.name} entrou no painel para suporte` });
  await audit(req, { action: 'SUPPORT_ENTER', entity: 'Arena', entityId: arena.id, arenaId: null, summary: `Entrou no painel da arena ${arena.name}` });
  res.json({ token, arena: { id: arena.id, slug: arena.slug, name: arena.name }, url: arenaUrl(arena) });
}));

// Logo da arena
router.post('/arenas/:id/logo', handleUpload, asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (!(await prisma.arena.findUnique({ where: { id } }))) throw notFound('Arena');
  const url = await saveImage(req.file, `arena-${id}`);
  const arena = await prisma.arena.update({ where: { id }, data: { logoUrl: url } });
  await audit(req, { action: 'UPDATE', entity: 'Arena', entityId: id, arenaId: null, summary: `Logo da arena ${arena.name} atualizada` });
  res.json({ logoUrl: url });
}));

router.get('/audit-logs', asyncHandler(async (req, res) => {
  const where = {};
  if (req.query.arenaId) where.arenaId = Number(req.query.arenaId);
  if (!req.query.arenaId && req.query.platform === 'true') where.arenaId = null;
  res.json(await prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200, include: { user: { select: { name: true } } } }));
}));

export default router;
