// Agendamento de quadras: rotas do painel e do portal.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { asyncHandler, parseId, notFound, conflict } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, ATTENDANTS, ROLES } from '../middleware/auth.js';
import { validateCourtHours } from '../domain/booking.js';
import { zonedToUtc, addDays, utcToZoned } from '../domain/time.js';
import { optionalText, paymentMethodSchema } from './common.js';
import { releaseSlot } from '../services/waitlist.js';
import * as W from '../services/waitlist.js';
import * as B from '../services/booking.js';

const sportEnum = z.enum(['BEACH_TENNIS', 'BEACH_VOLLEYBALL', 'FOOTVOLLEY']);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD');
const timeStr = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, 'Horário no formato HH:MM');

// ---------------------------------------------------------------------------
// Painel: quadras, bloqueios e agenda
// ---------------------------------------------------------------------------
export const adminBookingsRouter = Router();

const hoursSchema = z.array(z.object({
  weekday: z.number().int().min(0).max(6),
  openTime: timeStr,
  closeTime: timeStr,
  slotMinutes: z.number().int().min(15).max(240).default(60),
  priceCents: z.number().int().min(0).default(0),
}));

const courtSchema = z.object({
  name: z.string().trim().min(1).max(60),
  sports: z.array(sportEnum).min(1, 'Escolha pelo menos um esporte'),
  active: z.boolean().optional(),
  order: z.number().int().min(0).optional(),
  notes: optionalText,
  hours: hoursSchema.optional(),
});

const courtInclude = { hours: { orderBy: [{ weekday: 'asc' }, { openTime: 'asc' }] } };

adminBookingsRouter.get('/courts', asyncHandler(async (req, res) => {
  res.json(await req.db.court.findMany({ include: courtInclude, orderBy: [{ order: 'asc' }, { name: 'asc' }] }));
}));

async function saveCourt(req, id) {
  const { hours, ...data } = req.body;
  if (hours) validateCourtHours(hours);
  return req.db.$transaction(async (tx) => {
    let court;
    if (id) {
      if (!(await tx.court.count({ where: { id } }))) throw notFound('Quadra');
      court = await tx.court.update({ where: { id }, data });
    } else {
      court = await tx.court.create({ data });
    }
    if (hours) {
      await tx.courtHours.deleteMany({ where: { courtId: court.id } });
      await tx.courtHours.createMany({ data: hours.map((h) => ({ ...h, courtId: court.id })) });
    }
    return tx.court.findUnique({ where: { id: court.id }, include: courtInclude });
  });
}

adminBookingsRouter.post('/courts', requireRole(ROLES.ADMIN), validate(courtSchema), asyncHandler(async (req, res) => {
  const court = await saveCourt(req);
  await audit(req, { action: 'CREATE', entity: 'Court', entityId: court.id, summary: `Quadra ${court.name} criada` });
  res.status(201).json(court);
}));

adminBookingsRouter.put('/courts/:id', requireRole(ROLES.ADMIN), validate(courtSchema.partial()), asyncHandler(async (req, res) => {
  const court = await saveCourt(req, parseId(req.params.id));
  await audit(req, { action: 'UPDATE', entity: 'Court', entityId: court.id, summary: `Quadra ${court.name} atualizada` });
  res.json(court);
}));

adminBookingsRouter.delete('/courts/:id', requireRole(ROLES.ADMIN), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const used = await req.db.booking.count({ where: { courtId: id } });
  if (used) throw conflict('Esta quadra tem reservas no histórico. Desative-a em vez de excluir.');
  const court = await req.db.court.delete({ where: { id } });
  await audit(req, { action: 'DELETE', entity: 'Court', entityId: id, summary: `Quadra ${court.name} excluída` });
  res.status(204).end();
}));

const blockSchema = z.object({
  date: dateStr,
  start: timeStr,
  end: timeStr,
  reason: z.string().trim().min(2).max(120),
  courtIds: z.array(z.number().int().positive()).min(1),
});

// Bloqueio (manutenção, torneio, evento). Não remove reservas: avisa se houver conflito.
adminBookingsRouter.post('/blocks', requireRole(ATTENDANTS), validate(blockSchema), asyncHandler(async (req, res) => {
  const { date, start, end, reason, courtIds } = req.body;
  const startsAt = zonedToUtc(date, start, req.arena.timezone);
  const endsAt = zonedToUtc(date, end, req.arena.timezone);
  if (endsAt <= startsAt) throw conflict('O fim do bloqueio precisa ser depois do início.');
  const owned = await req.db.court.count({ where: { id: { in: courtIds } } });
  if (owned !== new Set(courtIds).size) throw notFound('Quadra');
  const clashes = await req.db.booking.findMany({
    where: { courtId: { in: courtIds }, status: { in: ['PENDING', 'CONFIRMED'] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
    select: { id: true, customerName: true, startsAt: true, courtId: true },
  });
  await req.db.courtBlock.createMany({ data: courtIds.map((courtId) => ({ courtId, startsAt, endsAt, reason })) });
  await audit(req, { action: 'CREATE', entity: 'CourtBlock', summary: `Bloqueio: ${reason} (${date} ${start}-${end})`, details: req.body });
  res.status(201).json({ created: courtIds.length, conflictingBookings: clashes });
}));

adminBookingsRouter.get('/blocks', validate(z.object({ from: dateStr, to: dateStr }), 'query'), asyncHandler(async (req, res) => {
  const { from, to } = req.validatedQuery;
  res.json(await req.db.courtBlock.findMany({
    where: {
      startsAt: { lt: zonedToUtc(addDays(to, 1), '00:00', req.arena.timezone) },
      endsAt: { gt: zonedToUtc(from, '00:00', req.arena.timezone) },
    },
    include: { court: { select: { name: true } } },
    orderBy: { startsAt: 'asc' },
  }));
}));

adminBookingsRouter.delete('/blocks/:id', requireRole(ATTENDANTS), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  await req.db.$transaction(async (tx) => {
    const block = await tx.courtBlock.findUnique({ where: { id } });
    if (!block) throw notFound('Bloqueio');
    await tx.courtBlock.delete({ where: { id } });
    await releaseSlot(tx, block.courtId, block.startsAt, block.endsAt);
  });
  await audit(req, { action: 'DELETE', entity: 'CourtBlock', entityId: id, summary: 'Bloqueio removido' });
  res.status(204).end();
}));

// Agenda do dia: todas as quadras com os horários, reservas e bloqueios
adminBookingsRouter.get('/agenda', validate(z.object({ date: dateStr }), 'query'), asyncHandler(async (req, res) => {
  const { date } = req.validatedQuery;
  const from = zonedToUtc(date, '00:00', req.arena.timezone);
  const to = zonedToUtc(addDays(date, 1), '00:00', req.arena.timezone);
  const [grid, bookings] = await Promise.all([
    B.availability(req.db, req.arena, date, { admin: true }),
    req.db.booking.findMany({
      where: { startsAt: { lt: to }, endsAt: { gt: from } },
      include: { court: { select: { id: true, name: true } } },
      orderBy: { startsAt: 'asc' },
    }),
  ]);
  const tz = req.arena.timezone;
  const waitlist = await W.adminList(req.db, req.arena, { date });
  res.json({
    date,
    waitlist,
    courts: grid,
    bookings: bookings.map((b) => ({ ...b, start: utcToZoned(b.startsAt, tz).time, end: utcToZoned(b.endsAt, tz).time })),
  });
}));

adminBookingsRouter.get('/bookings', validate(z.object({
  from: dateStr, to: dateStr,
  status: z.enum(['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']).optional(),
  search: z.string().trim().optional(),
}), 'query'), asyncHandler(async (req, res) => {
  const { from, to, status, search } = req.validatedQuery;
  const where = {
    startsAt: { gte: zonedToUtc(from, '00:00', req.arena.timezone), lt: zonedToUtc(addDays(to, 1), '00:00', req.arena.timezone) },
  };
  if (status) where.status = status;
  if (search) where.OR = [{ customerName: { contains: search, mode: 'insensitive' } }, { customerPhone: { contains: search.replace(/\D/g, '') || search } }, { code: search.toUpperCase() }];
  const tz = req.arena.timezone;
  const list = await req.db.booking.findMany({ where, include: { court: { select: { id: true, name: true } } }, orderBy: { startsAt: 'asc' }, take: 500 });
  res.json(list.map((b) => ({ ...b, date: utcToZoned(b.startsAt, tz).date, start: utcToZoned(b.startsAt, tz).time, end: utcToZoned(b.endsAt, tz).time })));
}));

const adminBookingSchema = z.object({
  courtId: z.number().int().positive(),
  date: dateStr,
  start: timeStr,
  end: timeStr,
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().optional(),
  sport: sportEnum.optional(),
  priceCents: z.number().int().min(0).optional(),
  paid: z.boolean().optional(),
  paymentMethod: paymentMethodSchema.optional(),
  notes: optionalText,
  repeatWeeks: z.number().int().min(0).max(52).optional(),
  skipConflicts: z.boolean().optional(),
});

adminBookingsRouter.post('/bookings', requireRole(ATTENDANTS), validate(adminBookingSchema), asyncHandler(async (req, res) => {
  const result = await B.createAdminBooking(req.db, req.arena, req.body);
  await audit(req, {
    action: 'CREATE', entity: 'Booking', entityId: result.created[0].id,
    summary: `Reserva de ${req.body.customerName}${result.created.length > 1 ? ` (${result.created.length} semanas)` : ''}`,
  });
  res.status(201).json(result);
}));

adminBookingsRouter.put('/bookings/:id/status', requireRole(ATTENDANTS), validate(z.object({
  status: z.enum(['CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']),
  reason: z.string().trim().max(200).optional(),
})), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const booking = await B.changeBookingStatus(req.db, id, req.body.status, req.body.reason);
  await audit(req, { action: 'UPDATE', entity: 'Booking', entityId: id, summary: `Reserva ${booking.code}: ${req.body.status}`, details: req.body });
  res.json(booking);
}));

adminBookingsRouter.put('/bookings/:id', requireRole(ATTENDANTS), validate(z.object({
  paid: z.boolean().optional(),
  paymentMethod: paymentMethodSchema.optional(),
  priceCents: z.number().int().min(0).optional(),
  notes: optionalText,
  customerName: z.string().trim().min(2).max(120).optional(),
})), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const current = await req.db.booking.findUnique({ where: { id } });
  if (!current) throw notFound('Reserva');
  const { paid, paymentMethod, ...rest } = req.body;
  const data = { ...rest };
  if (paid === true) {
    if (current.status === 'CANCELLED') throw conflict('Reserva cancelada não pode ser recebida.');
    data.paid = true;
    data.paymentMethod = paymentMethod || current.paymentMethod || 'OUTRO';
    // o dia do recebimento é o que conta no caixa; receber de novo não muda a data
    data.paidAt = current.paidAt || new Date();
  } else if (paid === false) {
    Object.assign(data, { paid: false, paymentMethod: null, paidAt: null });
  } else if (paymentMethod && current.paid) {
    data.paymentMethod = paymentMethod;
  }
  const booking = await req.db.booking.update({ where: { id }, data });
  await audit(req, { action: 'UPDATE', entity: 'Booking', entityId: id, summary: `Reserva ${booking.code} atualizada`, details: req.body });
  res.json(booking);
}));

// Cancela as próximas reservas de um mensalista (as passadas ficam no histórico)
adminBookingsRouter.post('/bookings/:id/cancel-series', requireRole(ATTENDANTS), validate(z.object({ reason: z.string().trim().max(200).optional() })), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const booking = await req.db.booking.findUnique({ where: { id } });
  if (!booking) throw notFound('Reserva');
  if (!booking.seriesId) throw conflict('Esta reserva não faz parte de um horário fixo.');
  const result = await req.db.$transaction(async (tx) => {
    const where = { seriesId: booking.seriesId, startsAt: { gte: booking.startsAt }, status: { in: ['PENDING', 'CONFIRMED'] } };
    const affected = await tx.booking.findMany({ where, select: { courtId: true, startsAt: true, endsAt: true } });
    const r = await tx.booking.updateMany({ where, data: { status: 'CANCELLED', cancelReason: req.body.reason || 'Horário fixo encerrado' } });
    for (const b of affected) await releaseSlot(tx, b.courtId, b.startsAt, b.endsAt);
    return r;
  });
  await audit(req, { action: 'UPDATE', entity: 'Booking', entityId: id, summary: `Horário fixo cancelado (${result.count} reservas)` });
  res.json({ cancelled: result.count });
}));

// ---------- Lista de espera (painel) ----------
adminBookingsRouter.get('/waitlist', validate(z.object({
  status: z.enum(['WAITING', 'NOTIFIED', 'BOOKED', 'CANCELLED', 'EXPIRED']).optional(),
  date: dateStr.optional(),
}), 'query'), asyncHandler(async (req, res) => {
  res.json(await W.adminList(req.db, req.arena, req.validatedQuery));
}));

// A arena avisou a pessoa pelo WhatsApp, ou a tirou da fila
adminBookingsRouter.put('/waitlist/:id', requireRole(ATTENDANTS), validate(z.object({
  contacted: z.boolean().optional(),
  status: z.enum(['CANCELLED']).optional(),
})), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const entry = await req.db.waitlistEntry.findUnique({ where: { id } });
  if (!entry) throw notFound('Lista de espera');
  const data = {};
  if (req.body.contacted !== undefined) data.contactedAt = req.body.contacted ? new Date() : null;
  if (req.body.status) {
    if (!W.OPEN.includes(entry.status)) throw conflict('Esta pessoa já saiu da lista.');
    data.status = req.body.status;
  }
  const updated = await req.db.waitlistEntry.update({ where: { id }, data });
  await audit(req, {
    action: 'UPDATE', entity: 'WaitlistEntry', entityId: id,
    summary: req.body.status ? `${entry.customerName} removido(a) da lista de espera` : `Lista de espera: ${entry.customerName} avisado(a)`,
  });
  res.json(updated);
}));

// ---------------------------------------------------------------------------
// Portal: cliente consulta horários, reserva e cancela pelo código
// ---------------------------------------------------------------------------
export const publicBookingsRouter = Router();

const bookingLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { message: 'Muitas tentativas. Aguarde alguns minutos.', code: 'TOO_MANY_ATTEMPTS' } },
  // nos testes automatizados o limite é desligado (há um teste específico que o liga)
  skip: () => process.env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

publicBookingsRouter.get('/courts', asyncHandler(async (req, res) => {
  res.json(await req.db.court.findMany({ where: { active: true }, select: { id: true, name: true, sports: true }, orderBy: [{ order: 'asc' }, { name: 'asc' }] }));
}));

publicBookingsRouter.get('/availability', validate(z.object({ date: dateStr, sport: sportEnum.optional() }), 'query'), asyncHandler(async (req, res) => {
  const { date, sport } = req.validatedQuery;
  res.json({ date, settings: publicSettings(req.arena), courts: await B.availability(req.db, req.arena, date, { sport }) });
}));

function publicSettings(arena) {
  const s = arena.bookingSettings || {};
  return { maxDaysAhead: s.maxDaysAhead, cancelUntilHours: s.cancelUntilHours, requireConfirmation: s.requireConfirmation };
}

publicBookingsRouter.post('/', bookingLimiter, validate(z.object({
  courtId: z.number().int().positive(),
  date: dateStr,
  start: timeStr,
  slots: z.number().int().min(1).max(4).default(1),
  customerName: z.string().trim().min(2, 'Informe seu nome').max(120),
  customerPhone: z.string().trim().min(8, 'Informe seu telefone com DDD').max(25),
  sport: sportEnum.optional(),
  notes: z.string().trim().max(300).optional(),
})), asyncHandler(async (req, res) => {
  const booking = await B.createPublicBooking(req.db, req.arena, req.body);
  res.status(201).json(presentPublicBooking(booking, req.arena));
}));

function presentPublicBooking(b, arena, court) {
  const tz = arena.timezone;
  return {
    code: b.code, status: b.status, court: court ? court.name : undefined, courtId: b.courtId,
    date: utcToZoned(b.startsAt, tz).date, start: utcToZoned(b.startsAt, tz).time, end: utcToZoned(b.endsAt, tz).time,
    customerName: b.customerName, priceCents: b.priceCents,
    // telefone mascarado: quem tem o código não precisa ver o número inteiro
    customerPhone: b.customerPhone ? `(${b.customerPhone.slice(0, 2)}) *****-${b.customerPhone.slice(-4)}` : null,
  };
}

// ---------- Lista de espera (portal) ----------
publicBookingsRouter.post('/waitlist', bookingLimiter, validate(z.object({
  courtId: z.number().int().positive(),
  date: dateStr,
  start: timeStr,
  slots: z.number().int().min(1).max(4).default(1),
  customerName: z.string().trim().min(2, 'Informe seu nome').max(120),
  customerPhone: z.string().trim().min(8, 'Informe seu telefone com DDD').max(25),
})), asyncHandler(async (req, res) => {
  const entry = await W.joinWaitlist(req.db, req.arena, req.body);
  const court = await req.db.court.findUnique({ where: { id: entry.courtId } });
  res.status(201).json(W.presentEntry({ ...entry, court }, req.arena.timezone, await W.positionOf(req.db, entry)));
}));

async function findEntry(req) {
  await W.expireOld(req.db);
  const entry = await req.db.waitlistEntry.findFirst({ where: { code: String(req.params.code).toUpperCase() }, include: { court: true } });
  if (!entry) throw notFound('Lista de espera');
  return entry;
}

publicBookingsRouter.get('/waitlist/:code', asyncHandler(async (req, res) => {
  const entry = await findEntry(req);
  res.json(W.presentEntry(entry, req.arena.timezone, await W.positionOf(req.db, entry)));
}));

publicBookingsRouter.post('/waitlist/:code/cancel', bookingLimiter, asyncHandler(async (req, res) => {
  const entry = await findEntry(req);
  if (!W.OPEN.includes(entry.status)) throw conflict('Você não está mais nesta lista de espera.');
  const updated = await req.db.waitlistEntry.update({ where: { id: entry.id }, data: { status: 'CANCELLED' }, include: { court: true } });
  res.json(W.presentEntry(updated, req.arena.timezone, null));
}));

publicBookingsRouter.get('/:code', asyncHandler(async (req, res) => {
  const booking = await req.db.booking.findFirst({ where: { code: String(req.params.code).toUpperCase() }, include: { court: true } });
  if (!booking) throw notFound('Reserva');
  res.json(presentPublicBooking(booking, req.arena, booking.court));
}));

publicBookingsRouter.post('/:code/cancel', bookingLimiter, asyncHandler(async (req, res) => {
  const booking = await B.cancelByCustomer(req.db, req.arena, String(req.params.code).toUpperCase());
  res.json(presentPublicBooking(booking, req.arena));
}));
