// Datas no fuso da arena. O banco guarda tudo em UTC; a agenda é pensada no horário local.
import { DomainError } from './errors.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function assertDate(date) {
  if (!DATE_RE.test(date || '')) throw new DomainError('Data inválida (use AAAA-MM-DD).');
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) throw new DomainError('Data inválida.');
}

export function assertTime(time) {
  if (!TIME_RE.test(time || '') && time !== '24:00') throw new DomainError('Horário inválido (use HH:MM).');
}

export const minutesOf = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

export const timeOf = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

// Diferença (ms) entre o horário local do fuso e o UTC num instante
function offsetMs(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(instant);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - instant.getTime();
}

/** "2027-03-01" + "19:00" no fuso da arena -> instante UTC */
export function zonedToUtc(date, time, timeZone) {
  assertDate(date);
  const [y, m, d] = date.split('-').map(Number);
  const minutes = time === '24:00' ? 24 * 60 : minutesOf(time);
  const naive = Date.UTC(y, m - 1, d, 0, minutes);
  let result = naive - offsetMs(new Date(naive), timeZone);
  // ajuste para horário de verão (o offset pode mudar entre o palpite e o resultado)
  result = naive - offsetMs(new Date(result), timeZone);
  return new Date(result);
}

/** instante UTC -> { date: "AAAA-MM-DD", time: "HH:MM", weekday } no fuso da arena */
export function utcToZoned(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short',
  }).formatToParts(instant);
  const get = (t) => parts.find((p) => p.type === t).value;
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  return { date, time: `${get('hour')}:${get('minute')}`, weekday: weekdayOf(date) };
}

/** 0 = domingo ... 6 = sábado, para uma data AAAA-MM-DD */
export function weekdayOf(date) {
  assertDate(date);
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;
