// Lista de espera: quem quer um horário ocupado entra na fila; se a reserva for cancelada
// (ou um bloqueio for removido), todos da fila daquele horário passam para "liberou".
// O primeiro que reservar leva (a fila mostra a ordem para a arena dar preferência).
import { DomainError } from '../domain/errors.js';
import { normalizePhone, shortCode } from '../domain/booking.js';
import { zonedToUtc, utcToZoned, addDays, assertDate, assertTime } from '../domain/time.js';
import { conflict, notFound, HttpError } from '../lib/http.js';
import { availability } from './booking.js';

export const OPEN = ['WAITING', 'NOTIFIED'];
const MAX_PER_PHONE = 3;

/** Marca como EXPIRED o que já passou (feito sob demanda, sem rotina agendada). */
export async function expireOld(db, now = new Date()) {
  await db.waitlistEntry.updateMany({ where: { status: { in: OPEN }, startsAt: { lte: now } }, data: { status: 'EXPIRED' } });
}

export async function joinWaitlist(db, arena, input, now = new Date()) {
  assertDate(input.date);
  assertTime(input.start);
  const phone = normalizePhone(input.customerPhone);
  const count = input.slots ?? 1;
  const grid = await availability(db, arena, input.date, { now });
  const court = grid.find((c) => c.court.id === input.courtId);
  if (!court) throw notFound('Quadra');
  const first = court.slots.findIndex((s) => s.start === input.start);
  if (first === -1) throw new DomainError('Horário fora do funcionamento da quadra.');
  const chosen = court.slots.slice(first, first + count);
  if (chosen.length !== count) throw new DomainError('Não há horários suficientes em sequência a partir desse início.');
  if (chosen.some((s) => s.status === 'PAST' || s.status === 'TOO_FAR')) throw conflict('Esse horário não aceita mais reservas online.');
  if (chosen.every((s) => s.status === 'FREE')) throw conflict('Esse horário está livre: é só reservar.');

  const startsAt = zonedToUtc(input.date, chosen[0].start, arena.timezone);
  const endsAt = zonedToUtc(input.date, chosen[chosen.length - 1].end, arena.timezone);
  await expireOld(db, now);
  const same = await db.waitlistEntry.findFirst({
    where: { courtId: input.courtId, customerPhone: phone, status: { in: OPEN }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
  });
  if (same) throw new HttpError(409, 'Este telefone já está na lista de espera desse horário.', { code: 'ALREADY_WAITING', details: { code: same.code } });
  const open = await db.waitlistEntry.count({ where: { customerPhone: phone, status: { in: OPEN } } });
  if (open >= MAX_PER_PHONE) throw conflict(`Este telefone já está em ${open} listas de espera. Saia de alguma para entrar em outra.`);

  for (let attempt = 0; ; attempt++) {
    try {
      return await db.waitlistEntry.create({
        data: { courtId: input.courtId, startsAt, endsAt, customerName: input.customerName, customerPhone: phone, code: shortCode(10) },
      });
    } catch (err) {
      if (err.code !== 'P2002' || attempt > 3) throw err;
    }
  }
}

/** Posição na fila (1 = primeiro), contando quem entrou antes no mesmo horário. */
export async function positionOf(db, entry) {
  if (!OPEN.includes(entry.status)) return null;
  const ahead = await db.waitlistEntry.count({
    where: {
      courtId: entry.courtId, status: { in: OPEN }, startsAt: { lt: entry.endsAt }, endsAt: { gt: entry.startsAt },
      OR: [{ createdAt: { lt: entry.createdAt } }, { createdAt: entry.createdAt, id: { lt: entry.id } }],
    },
  });
  return ahead + 1;
}

/** Um horário dessa quadra ficou livre: avisa a fila. Use dentro da mesma transação da liberação. */
export async function releaseSlot(tx, courtId, startsAt, endsAt, now = new Date()) {
  if (endsAt <= now) return 0;
  const res = await tx.waitlistEntry.updateMany({
    where: { courtId, status: 'WAITING', startsAt: { lt: endsAt, gt: now }, endsAt: { gt: startsAt } },
    data: { status: 'NOTIFIED', notifiedAt: now },
  });
  return res.count;
}

/** Quem estava na fila e conseguiu reservar sai dela. */
export async function markBooked(tx, booking) {
  await tx.waitlistEntry.updateMany({
    where: {
      courtId: booking.courtId, customerPhone: booking.customerPhone, status: { in: OPEN },
      startsAt: { lt: booking.endsAt }, endsAt: { gt: booking.startsAt },
    },
    data: { status: 'BOOKED' },
  });
}

export function presentEntry(e, tz, position) {
  return {
    code: e.code, status: e.status, courtId: e.courtId, court: e.court?.name,
    date: utcToZoned(e.startsAt, tz).date, start: utcToZoned(e.startsAt, tz).time, end: utcToZoned(e.endsAt, tz).time,
    customerName: e.customerName,
    customerPhone: `(${e.customerPhone.slice(0, 2)}) *****-${e.customerPhone.slice(-4)}`,
    position, notifiedAt: e.notifiedAt, createdAt: e.createdAt,
  };
}

/** Fila do painel: aberta (aguardando + liberou) de hoje em diante, em ordem de chegada. */
export async function adminList(db, arena, { status, date } = {}, now = new Date()) {
  await expireOld(db, now);
  const where = {};
  if (status) where.status = status;
  else where.status = { in: OPEN };
  if (date) {
    where.startsAt = { gte: zonedToUtc(date, '00:00', arena.timezone), lt: zonedToUtc(addDays(date, 1), '00:00', arena.timezone) };
  }
  const list = await db.waitlistEntry.findMany({ where, include: { court: { select: { id: true, name: true } } }, orderBy: [{ startsAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }], take: 500 });
  // posição dentro de cada horário
  const pos = new Map();
  return list.map((e) => {
    const key = `${e.courtId}|${e.startsAt.toISOString()}`;
    const n = OPEN.includes(e.status) ? (pos.get(key) || 0) + 1 : null;
    if (n) pos.set(key, n);
    const tz = arena.timezone;
    return {
      ...e, position: n,
      date: utcToZoned(e.startsAt, tz).date, start: utcToZoned(e.startsAt, tz).time, end: utcToZoned(e.endsAt, tz).time,
    };
  });
}
