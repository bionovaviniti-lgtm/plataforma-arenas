// Agenda de quadras: disponibilidade e criação de reservas sem conflito de horário.
import { randomUUID } from 'node:crypto';
import { DomainError } from '../domain/errors.js';
import { daySlots, normalizePhone, shortCode } from '../domain/booking.js';
import { zonedToUtc, utcToZoned, addDays, assertDate, assertTime, minutesOf } from '../domain/time.js';
import { conflict, notFound } from '../lib/http.js';
import { releaseSlot, markBooked } from './waitlist.js';

const ACTIVE = ['PENDING', 'CONFIRMED'];
const TX = { timeout: 20000, maxWait: 10000 };

export function arenaToday(arena, now = new Date()) {
  return utcToZoned(now, arena.timezone).date;
}

async function busyFor(db, courtIds, from, to) {
  const [bookings, blocks] = await Promise.all([
    db.booking.findMany({
      where: { courtId: { in: courtIds }, status: { in: ACTIVE }, startsAt: { lt: to }, endsAt: { gt: from } },
      select: { id: true, courtId: true, startsAt: true, endsAt: true, status: true, customerName: true, source: true, code: true },
    }),
    db.courtBlock.findMany({
      where: { courtId: { in: courtIds }, startsAt: { lt: to }, endsAt: { gt: from } },
      select: { id: true, courtId: true, startsAt: true, endsAt: true, reason: true },
    }),
  ]);
  return { bookings, blocks };
}

/** Horários de todas as quadras ativas num dia (público: sem dados de quem reservou). */
// admin=true: visão do painel (mostra quem reservou e ignora antecedência e janela máxima)
export async function availability(db, arena, date, { sport, now = new Date(), admin = false } = {}) {
  const includeDetails = admin;
  assertDate(date);
  const courts = await db.court.findMany({ where: { active: true }, orderBy: [{ order: 'asc' }, { name: 'asc' }], include: { hours: true } });
  const filtered = sport ? courts.filter((c) => (c.sports || []).includes(sport)) : courts;
  const from = zonedToUtc(date, '00:00', arena.timezone);
  const to = zonedToUtc(addDays(date, 1), '00:00', arena.timezone);
  const { bookings, blocks } = await busyFor(db, filtered.map((c) => c.id), from, to);
  const settings = admin ? {} : arena.bookingSettings || {};
  const today = admin ? undefined : arenaToday(arena, now);
  return filtered.map((court) => {
    const busy = [...bookings, ...blocks].filter((b) => b.courtId === court.id);
    const slots = daySlots({ date, timeZone: arena.timezone, hours: court.hours, busy, now: admin ? new Date(0) : now, settings, today });
    return {
      court: { id: court.id, name: court.name, sports: court.sports },
      slots: slots.map((s) => {
        const slot = { start: s.start, end: s.end, priceCents: s.priceCents, status: s.status };
        if (includeDetails && s.status === 'BUSY') {
          const b = bookings.find((x) => x.courtId === court.id && x.startsAt < s.endsAt && x.endsAt > s.startsAt);
          const k = blocks.find((x) => x.courtId === court.id && x.startsAt < s.endsAt && x.endsAt > s.startsAt);
          slot.booking = b ? { id: b.id, customerName: b.customerName, status: b.status, source: b.source } : null;
          slot.block = k ? { id: k.id, reason: k.reason } : null;
        }
        return slot;
      }),
    };
  });
}

async function lockCourt(tx, courtId) {
  await tx.$queryRaw`SELECT id FROM courts WHERE id = ${courtId} FOR UPDATE`;
  const court = await tx.court.findUnique({ where: { id: courtId }, include: { hours: true } });
  if (!court) throw notFound('Quadra');
  return court;
}

async function assertFree(tx, courtId, startsAt, endsAt, ignoreId = null) {
  const clash = await tx.booking.findFirst({
    where: { courtId, status: { in: ACTIVE }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, ...(ignoreId ? { id: { not: ignoreId } } : {}) },
  });
  if (clash) return 'reservado';
  const block = await tx.courtBlock.findFirst({ where: { courtId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
  if (block) return `bloqueado (${block.reason})`;
  return null;
}

// Código de 10 caracteres (32^10 combinações): colisão é desprezível, e o índice único
// do banco garante que nunca haverá dois iguais.
function createWithCode(tx, data) {
  return tx.booking.create({ data: { ...data, code: shortCode(10) } });
}

/**
 * Reserva feita pelo cliente no portal. Precisa cair em horários livres e contíguos da agenda.
 * input: { courtId, date, start, slots, customerName, customerPhone, sport, notes }
 */
export async function createPublicBooking(db, arena, input, now = new Date()) {
  const settings = arena.bookingSettings || {};
  const phone = normalizePhone(input.customerPhone);
  const count = input.slots ?? 1;
  return db.$transaction(async (tx) => {
    const court = await lockCourt(tx, input.courtId);
    if (!court.active) throw new DomainError('Esta quadra não está disponível para reservas.');
    if (input.sport && !(court.sports || []).includes(input.sport)) throw new DomainError('Esta quadra não atende esse esporte.');
    const from = zonedToUtc(input.date, '00:00', arena.timezone);
    const to = zonedToUtc(addDays(input.date, 1), '00:00', arena.timezone);
    const { bookings, blocks } = await busyFor(tx, [court.id], from, to);
    const slots = daySlots({
      date: input.date, timeZone: arena.timezone, hours: court.hours, busy: [...bookings, ...blocks], now, settings, today: arenaToday(arena, now),
    });
    const first = slots.findIndex((s) => s.start === input.start);
    if (first === -1) throw new DomainError('Horário fora do funcionamento da quadra.');
    const chosen = slots.slice(first, first + count);
    if (chosen.length !== count) throw new DomainError('Não há horários suficientes em sequência a partir desse início.');
    for (let i = 1; i < chosen.length; i++) {
      if (chosen[i].start !== chosen[i - 1].end) throw new DomainError('Os horários escolhidos não são contínuos.');
    }
    const problem = chosen.find((s) => s.status !== 'FREE');
    if (problem) {
      const msg = {
        BUSY: `O horário das ${problem.start} acabou de ser reservado. Escolha outro.`,
        PAST: `O horário das ${problem.start} não aceita mais reservas online (antecedência mínima).`,
        TOO_FAR: `Reservas online só até ${settings.maxDaysAhead} dias à frente.`,
      }[problem.status];
      throw conflict(msg);
    }
    const active = await tx.booking.count({
      where: { customerPhone: phone, status: { in: ACTIVE }, endsAt: { gt: now } },
    });
    if (active >= (settings.maxActivePerPhone ?? 3)) {
      throw conflict(`Este telefone já tem ${active} reservas em aberto. Fale com a arena para reservar mais.`);
    }
    const created = await createWithCode(tx, {
      courtId: court.id,
      startsAt: chosen[0].startsAt,
      endsAt: chosen[chosen.length - 1].endsAt,
      customerName: input.customerName,
      customerPhone: phone,
      sport: input.sport ?? null,
      notes: input.notes ?? null,
      priceCents: chosen.reduce((sum, s) => sum + s.priceCents, 0),
      status: settings.requireConfirmation === false ? 'CONFIRMED' : 'PENDING',
      source: 'ONLINE',
    });
    await markBooked(tx, created);
    return created;
  }, TX);
}

/**
 * Reserva lançada pela arena (pode ser fora da grade, ex.: evento). Com repeatWeeks cria
 * reservas fixas semanais (mensalistas). Conflitos abortam tudo, a menos que skipConflicts.
 */
export async function createAdminBooking(db, arena, input) {
  assertDate(input.date);
  assertTime(input.start);
  assertTime(input.end);
  const endMinutes = input.end === '24:00' ? 1440 : minutesOf(input.end);
  if (endMinutes <= minutesOf(input.start)) throw new DomainError('O fim precisa ser depois do início.');
  const phone = input.customerPhone ? normalizePhone(input.customerPhone) : '';
  const weeks = input.repeatWeeks ?? 0;
  const seriesId = weeks > 0 ? randomUUID() : null;
  return db.$transaction(async (tx) => {
    const court = await lockCourt(tx, input.courtId);
    const created = [];
    const conflicts = [];
    for (let w = 0; w <= weeks; w++) {
      const date = addDays(input.date, w * 7);
      const startsAt = zonedToUtc(date, input.start, arena.timezone);
      const endsAt = zonedToUtc(date, input.end, arena.timezone);
      const problem = await assertFree(tx, court.id, startsAt, endsAt);
      if (problem) {
        conflicts.push({ date, reason: problem });
        continue;
      }
      created.push(
        await createWithCode(tx, {
          courtId: court.id, startsAt, endsAt, customerName: input.customerName, customerPhone: phone,
          sport: input.sport ?? null, notes: input.notes ?? null, priceCents: input.priceCents ?? 0,
          status: 'CONFIRMED', source: 'ADMIN', seriesId, paid: input.paid ?? false,
          paymentMethod: input.paid ? input.paymentMethod || 'OUTRO' : null, paidAt: input.paid ? new Date() : null,
        })
      );
    }
    if (conflicts.length && !input.skipConflicts) {
      throw new DomainError(
        `Horário ocupado em ${conflicts.map((c) => c.date.split('-').reverse().join('/')).join(', ')}. ` +
          'Escolha outro horário ou confirme para criar só as datas livres.',
        { code: 'BOOKING_CONFLICT', status: 409, details: { conflicts } }
      );
    }
    if (!created.length) throw conflict('Nenhuma data livre para criar a reserva.');
    return { created, skipped: conflicts };
  }, TX);
}

const TRANSITIONS = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['CANCELLED', 'COMPLETED', 'NO_SHOW'],
  COMPLETED: ['CONFIRMED'],
  NO_SHOW: ['CONFIRMED'],
  CANCELLED: [],
};

export async function changeBookingStatus(db, bookingId, status, reason) {
  return db.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!booking) throw notFound('Reserva');
    if (!TRANSITIONS[booking.status].includes(status)) {
      throw conflict(`Uma reserva ${label(booking.status)} não pode passar para ${label(status)}.`);
    }
    if (status === 'CONFIRMED' && booking.status === 'PENDING') {
      await lockCourt(tx, booking.courtId);
      const problem = await assertFree(tx, booking.courtId, booking.startsAt, booking.endsAt, booking.id);
      if (problem) throw conflict(`Não é possível confirmar: o horário está ${problem}.`);
    }
    const updated = await tx.booking.update({
      where: { id: bookingId },
      data: { status, cancelReason: status === 'CANCELLED' ? reason || null : booking.cancelReason },
    });
    if (status === 'CANCELLED') await releaseSlot(tx, booking.courtId, booking.startsAt, booking.endsAt);
    return updated;
  }, TX);
}

/** Cancelamento pelo próprio cliente, com o código da reserva. */
export async function cancelByCustomer(db, arena, code, now = new Date()) {
  const booking = await db.booking.findFirst({ where: { code } });
  if (!booking) throw notFound('Reserva');
  if (!ACTIVE.includes(booking.status)) throw conflict('Esta reserva não pode mais ser cancelada.');
  const limitHours = arena.bookingSettings?.cancelUntilHours ?? 0;
  if (booking.startsAt.getTime() - now.getTime() < limitHours * 3600000) {
    throw conflict(`O cancelamento online só é possível até ${limitHours}h antes. Fale com a arena.`);
  }
  return db.$transaction(async (tx) => {
    const res = await tx.booking.updateMany({ where: { id: booking.id, status: { in: ACTIVE } }, data: { status: 'CANCELLED', cancelReason: 'Cancelada pelo cliente' } });
    if (!res.count) throw conflict('Esta reserva não pode mais ser cancelada.');
    await releaseSlot(tx, booking.courtId, booking.startsAt, booking.endsAt, now);
    return tx.booking.findUnique({ where: { id: booking.id } });
  }, TX);
}

function label(status) {
  return { PENDING: 'pendente', CONFIRMED: 'confirmada', CANCELLED: 'cancelada', COMPLETED: 'concluída', NO_SHOW: 'com falta' }[status] || status;
}
