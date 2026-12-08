// Regras de agenda: horários de funcionamento, horários livres e validação de reservas.
import { randomInt } from 'node:crypto';
import { DomainError } from './errors.js';
import { assertTime, minutesOf, timeOf, zonedToUtc, weekdayOf, overlaps } from './time.js';

/** Valida as faixas de funcionamento de uma quadra: [{ weekday, openTime, closeTime, slotMinutes, priceCents }] */
export function validateCourtHours(hours) {
  if (!Array.isArray(hours)) throw new DomainError('Informe os horários de funcionamento.');
  const byDay = new Map();
  for (const h of hours) {
    if (!Number.isInteger(h.weekday) || h.weekday < 0 || h.weekday > 6) throw new DomainError('Dia da semana inválido.');
    assertTime(h.openTime);
    assertTime(h.closeTime);
    const open = minutesOf(h.openTime);
    const close = h.closeTime === '24:00' ? 1440 : minutesOf(h.closeTime);
    if (close <= open) throw new DomainError(`O fechamento (${h.closeTime}) precisa ser depois da abertura (${h.openTime}).`);
    if (!Number.isInteger(h.slotMinutes) || h.slotMinutes < 15 || h.slotMinutes > 240) {
      throw new DomainError('A duração do horário deve ficar entre 15 e 240 minutos.');
    }
    if ((close - open) % h.slotMinutes !== 0) {
      throw new DomainError(`De ${h.openTime} a ${h.closeTime} não cabe um número inteiro de horários de ${h.slotMinutes} minutos.`);
    }
    if (!Number.isInteger(h.priceCents ?? 0) || (h.priceCents ?? 0) < 0) throw new DomainError('Preço inválido.');
    const list = byDay.get(h.weekday) || [];
    for (const other of list) {
      if (overlaps(open, close, other.open, other.close)) throw new DomainError('Há faixas de horário sobrepostas no mesmo dia.');
    }
    list.push({ open, close });
    byDay.set(h.weekday, list);
  }
  return true;
}

/**
 * Horários do dia de uma quadra, com situação de cada um.
 * hours: faixas da quadra; busy: [{ startsAt, endsAt }] (reservas ativas e bloqueios)
 * now: instante atual; settings: { minAdvanceMinutes, maxDaysAhead }
 */
export function daySlots({ date, timeZone, hours, busy = [], now = new Date(), settings = {}, today }) {
  const weekday = weekdayOf(date);
  const minAdvance = (settings.minAdvanceMinutes ?? 0) * 60000;
  const slots = [];
  for (const h of hours.filter((x) => x.weekday === weekday).sort((a, b) => minutesOf(a.openTime) - minutesOf(b.openTime))) {
    const open = minutesOf(h.openTime);
    const close = h.closeTime === '24:00' ? 1440 : minutesOf(h.closeTime);
    for (let t = open; t + h.slotMinutes <= close; t += h.slotMinutes) {
      const startsAt = zonedToUtc(date, timeOf(t), timeZone);
      const endsAt = zonedToUtc(date, timeOf(t + h.slotMinutes), timeZone);
      let status = 'FREE';
      if (busy.some((b) => overlaps(startsAt, endsAt, new Date(b.startsAt), new Date(b.endsAt)))) status = 'BUSY';
      else if (startsAt.getTime() < now.getTime() + minAdvance) status = 'PAST';
      slots.push({ start: timeOf(t), end: timeOf(t + h.slotMinutes), startsAt, endsAt, priceCents: h.priceCents ?? 0, status });
    }
  }
  if (today && settings.maxDaysAhead !== undefined) {
    const [ty, tm, td] = today.split('-').map(Number);
    const [y, m, d] = date.split('-').map(Number);
    const diffDays = (Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000;
    if (diffDays > settings.maxDaysAhead) slots.forEach((s) => s.status === 'FREE' && (s.status = 'TOO_FAR'));
  }
  return slots;
}

/** Telefone só com dígitos, com DDD (10 ou 11 dígitos, aceita +55) */
export function normalizePhone(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length > 11 && digits.startsWith('55')) digits = digits.slice(2);
  if (digits.length < 10 || digits.length > 11) throw new DomainError('Informe um telefone com DDD.');
  return digits;
}

// Código curto e imprevisível para o cliente consultar a reserva ou o pedido
// (sem letras ambíguas; 32^8 ≈ 1 trilhão de combinações)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function shortCode(length = 8) {
  let code = '';
  for (let i = 0; i < length; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}
