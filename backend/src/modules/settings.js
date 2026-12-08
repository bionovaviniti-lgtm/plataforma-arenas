import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler, parseId } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, MANAGERS, ROLES } from '../middleware/auth.js';
import { hexColor, optionalDate, optionalText } from './common.js';

// ---------- Dados e identidade visual da arena (a própria arena edita) ----------
export const settingsRouter = Router();

// O que a arena pode ver/editar de si mesma. Plano, status, módulos e subdomínio são da plataforma.
export function presentArena(arena) {
  const { orderSeq, billingNotes, ...rest } = arena;
  return rest;
}

export const bookingSettingsSchema = z.object({
  minAdvanceMinutes: z.number().int().min(0).max(7 * 24 * 60),
  maxDaysAhead: z.number().int().min(1).max(365),
  cancelUntilHours: z.number().int().min(0).max(168),
  requireConfirmation: z.boolean(),
  maxActivePerPhone: z.number().int().min(1).max(50),
});

const settingsSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  logoUrl: optionalText,
  primaryColor: hexColor.optional(),
  secondaryColor: hexColor.optional(),
  accentColor: hexColor.optional(),
  instagram: optionalText,
  whatsapp: optionalText,
  city: optionalText,
  address: optionalText,
  bookingSettings: bookingSettingsSchema.partial().optional(),
  menuSettings: z.object({ ordersEnabled: z.boolean() }).partial().optional(),
});

settingsRouter.get('/', asyncHandler(async (req, res) => res.json(presentArena(req.arena))));

settingsRouter.put('/', requireRole(ROLES.ADMIN), validate(settingsSchema), asyncHandler(async (req, res) => {
  const data = { ...req.body };
  if (data.bookingSettings) data.bookingSettings = { ...(req.arena.bookingSettings || {}), ...data.bookingSettings };
  if (data.menuSettings) data.menuSettings = { ...(req.arena.menuSettings || {}), ...data.menuSettings };
  const arena = await prisma.arena.update({ where: { id: req.arenaId }, data });
  await audit(req, { action: 'UPDATE', entity: 'Arena', entityId: arena.id, summary: 'Dados da arena atualizados', details: { fields: Object.keys(req.body) } });
  res.json(presentArena(arena));
}));

// ---------- Temporadas ----------
export const seasonsRouter = Router();

const seasonSchema = z.object({
  name: z.string().trim().min(1).max(60),
  year: z.coerce.number().int().min(2000).max(2100),
  startDate: optionalDate,
  endDate: optionalDate,
});

seasonsRouter.get('/', asyncHandler(async (req, res) => {
  res.json(await req.db.season.findMany({ orderBy: [{ year: 'desc' }, { name: 'desc' }], include: { _count: { select: { circuits: true } } } }));
}));

seasonsRouter.post('/', requireRole(MANAGERS), validate(seasonSchema), asyncHandler(async (req, res) => {
  const season = await req.db.season.create({ data: req.body });
  await audit(req, { action: 'CREATE', entity: 'Season', entityId: season.id, summary: `Temporada ${season.name} criada` });
  res.status(201).json(season);
}));

seasonsRouter.put('/:id', requireRole(MANAGERS), validate(seasonSchema.partial()), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const season = await req.db.season.update({ where: { id }, data: req.body });
  await audit(req, { action: 'UPDATE', entity: 'Season', entityId: id, summary: `Temporada ${season.name} atualizada` });
  res.json(season);
}));
