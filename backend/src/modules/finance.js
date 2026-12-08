// Caixa e relatório financeiro: reservas pagas, pedidos pagos e lançamentos avulsos
// (mensalidades, aulas, day use, despesas) num só lugar, por forma de pagamento.
// Tudo entra no caixa pela DATA DO RECEBIMENTO, não pela data do jogo ou do pedido.
import { Router } from 'express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { asyncHandler, parseId, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, ROLES } from '../middleware/auth.js';
import { zonedToUtc, utcToZoned, addDays } from '../domain/time.js';
import { PAYMENT_METHODS, paymentMethodSchema } from './common.js';

const router = Router();
// Quem cuida do caixa: administrador e atendimento
const CASHIERS = [ROLES.ADMIN, ROLES.ATTENDANT];
router.use(requireRole(...CASHIERS));

export const IN_CATEGORIES = { MENSALIDADE: 'Mensalidade', AULA: 'Aula avulsa', DAY_USE: 'Day use', EVENTO: 'Evento / torneio', OUTRA_ENTRADA: 'Outra entrada' };
export const OUT_CATEGORIES = { DESPESA: 'Despesa', FORNECEDOR: 'Fornecedor', SALARIO: 'Salário / diária', RETIRADA: 'Retirada do caixa' };
const METHOD_LABEL = { PIX: 'Pix', DINHEIRO: 'Dinheiro', CARTAO_CREDITO: 'Cartão de crédito', CARTAO_DEBITO: 'Cartão de débito', OUTRO: 'Outro' };

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD');
const MAX_DAYS = 400;

export const todayIn = (arena, now = new Date()) => utcToZoned(now, arena.timezone).date;

function dayCount(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
}

function rangeQuery(arena, q) {
  const today = todayIn(arena);
  const from = q.from || today;
  const to = q.to || from;
  if (to < from) throw badRequest('A data final precisa ser igual ou depois da inicial.');
  if (dayCount(from, to) > MAX_DAYS) throw badRequest(`Escolha um período de até ${MAX_DAYS} dias.`);
  return { from, to, start: zonedToUtc(from, '00:00', arena.timezone), end: zonedToUtc(addDays(to, 1), '00:00', arena.timezone) };
}

/** Relatório do período. Exportado para os testes e para a planilha. */
export async function financeSummary(db, arena, { from, to, start, end }, now = new Date()) {
  const tz = arena.timezone;
  const [bookings, orders, entries, unpaidBookings, unpaidOrders, closings] = await Promise.all([
    db.booking.findMany({ where: { paid: true, status: { not: 'CANCELLED' }, paidAt: { gte: start, lt: end } }, include: { court: { select: { name: true } } } }),
    db.order.findMany({ where: { paid: true, status: { not: 'CANCELLED' }, paidAt: { gte: start, lt: end } } }),
    db.cashEntry.findMany({ where: { occurredAt: { gte: start, lt: end } } }),
    // a receber: reservas que aconteceram (ou vão acontecer) no período e ainda não foram pagas
    db.booking.findMany({
      where: { paid: false, status: { in: ['CONFIRMED', 'COMPLETED'] }, priceCents: { gt: 0 }, startsAt: { gte: start, lt: end } },
      include: { court: { select: { name: true } } }, orderBy: { startsAt: 'asc' },
    }),
    db.order.findMany({ where: { paid: false, status: { not: 'CANCELLED' }, createdAt: { gte: start, lt: end } }, orderBy: { createdAt: 'asc' } }),
    db.cashClosing.findMany({ where: { date: { gte: from, lte: to } }, orderBy: { date: 'asc' } }),
  ]);
  const userIds = [...new Set(entries.map((e) => e.userId).filter(Boolean))];
  const users = userIds.length ? await db.adminUser.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const userName = new Map(users.map((u) => [u.id, u.name]));

  const when = (d) => utcToZoned(d, tz);
  const movements = [
    ...bookings.map((b) => ({
      type: 'BOOKING', id: b.id, at: b.paidAt, kind: 'IN', origin: 'Reservas', category: 'RESERVA',
      description: `Reserva ${b.court.name} · ${when(b.startsAt).date.split('-').reverse().join('/')} ${when(b.startsAt).time} · ${b.customerName}`,
      method: b.paymentMethod || 'OUTRO', amountCents: b.priceCents,
    })),
    ...orders.map((o) => ({
      type: 'ORDER', id: o.id, at: o.paidAt, kind: 'IN', origin: 'Bar', category: 'BAR',
      description: `Pedido #${o.number} · ${o.location} · ${o.customerName}`, method: o.paymentMethod || 'OUTRO', amountCents: o.totalCents,
    })),
    ...entries.map((e) => ({
      type: 'ENTRY', id: e.id, at: e.occurredAt, kind: e.kind, origin: e.kind === 'IN' ? 'Lançamentos' : 'Saídas', category: e.category,
      description: e.description, method: e.paymentMethod, amountCents: e.amountCents, user: e.userId ? userName.get(e.userId) || null : null,
    })),
  ].sort((a, b) => b.at - a.at);

  const byMethod = Object.fromEntries(PAYMENT_METHODS.map((m) => [m, { method: m, inCents: 0, outCents: 0, netCents: 0 }]));
  const byOrigin = { bookings: 0, bar: 0, entries: {}, expenses: {} };
  const daily = new Map();
  for (const m of movements) {
    const bucket = byMethod[m.method] || byMethod.OUTRO;
    const day = when(m.at).date;
    if (!daily.has(day)) daily.set(day, { date: day, inCents: 0, outCents: 0 });
    if (m.kind === 'IN') {
      bucket.inCents += m.amountCents;
      daily.get(day).inCents += m.amountCents;
      if (m.type === 'BOOKING') byOrigin.bookings += m.amountCents;
      else if (m.type === 'ORDER') byOrigin.bar += m.amountCents;
      else byOrigin.entries[m.category] = (byOrigin.entries[m.category] || 0) + m.amountCents;
    } else {
      bucket.outCents += m.amountCents;
      daily.get(day).outCents += m.amountCents;
      byOrigin.expenses[m.category] = (byOrigin.expenses[m.category] || 0) + m.amountCents;
    }
  }
  Object.values(byMethod).forEach((b) => (b.netCents = b.inCents - b.outCents));
  const inCents = movements.filter((m) => m.kind === 'IN').reduce((s, m) => s + m.amountCents, 0);
  const outCents = movements.filter((m) => m.kind === 'OUT').reduce((s, m) => s + m.amountCents, 0);

  const receivables = [
    ...unpaidBookings.map((b) => ({
      type: 'BOOKING', id: b.id, date: when(b.startsAt).date, time: when(b.startsAt).time,
      description: `Reserva ${b.court.name} · ${b.customerName}`, phone: b.customerPhone, amountCents: b.priceCents,
      overdue: b.endsAt < now,
    })),
    ...unpaidOrders.map((o) => ({
      type: 'ORDER', id: o.id, date: when(o.createdAt).date, time: when(o.createdAt).time,
      description: `Pedido #${o.number} · ${o.location} · ${o.customerName}`, phone: o.customerPhone, amountCents: o.totalCents,
      overdue: o.status === 'DELIVERED',
    })),
  ];

  // todos os dias do período (dias sem movimento aparecem zerados no gráfico)
  const days = [];
  for (let d = from; d <= to && days.length < MAX_DAYS; d = addDays(d, 1)) days.push(daily.get(d) || { date: d, inCents: 0, outCents: 0 });

  return {
    from, to,
    totals: {
      inCents, outCents, netCents: inCents - outCents, count: movements.length,
      cashExpectedCents: byMethod.DINHEIRO.netCents,
      receivableCents: receivables.reduce((s, r) => s + r.amountCents, 0),
    },
    byMethod: Object.values(byMethod),
    byOrigin,
    daily: days,
    movements,
    receivables,
    closings,
  };
}

router.get('/summary', validate(z.object({ from: dateStr.optional(), to: dateStr.optional() }), 'query'), asyncHandler(async (req, res) => {
  res.json(await financeSummary(req.db, req.arena, rangeQuery(req.arena, req.validatedQuery)));
}));

router.get('/categories', (_req, res) => res.json({ in: IN_CATEGORIES, out: OUT_CATEGORIES }));

// ---------- Lançamentos avulsos ----------
const entrySchema = z.object({
  kind: z.enum(['IN', 'OUT']),
  category: z.string(),
  description: z.string().trim().min(2, 'Descreva o lançamento').max(160),
  amountCents: z.number().int().positive('Informe um valor maior que zero').max(100_000_000),
  paymentMethod: paymentMethodSchema,
  date: dateStr.optional(),
}).refine((e) => (e.kind === 'IN' ? IN_CATEGORIES : OUT_CATEGORIES)[e.category], { message: 'Categoria inválida para esse tipo de lançamento', path: ['category'] });

async function assertDayOpen(db, date) {
  const closed = await db.cashClosing.findFirst({ where: { date } });
  if (closed) throw conflict(`O caixa de ${date.split('-').reverse().join('/')} já foi fechado. Reabra o caixa para mudar lançamentos desse dia.`);
}

router.post('/entries', validate(entrySchema), asyncHandler(async (req, res) => {
  const today = todayIn(req.arena);
  const date = req.body.date || today;
  if (date > today) throw badRequest('Não é possível lançar em uma data futura.');
  await assertDayOpen(req.db, date);
  const entry = await req.db.cashEntry.create({
    data: {
      kind: req.body.kind, category: req.body.category, description: req.body.description, amountCents: req.body.amountCents,
      paymentMethod: req.body.paymentMethod, userId: req.user.impersonatedBy ? null : req.user.id,
      occurredAt: date === today ? new Date() : zonedToUtc(date, '12:00', req.arena.timezone),
    },
  });
  await audit(req, {
    action: 'CREATE', entity: 'CashEntry', entityId: entry.id,
    summary: `${entry.kind === 'IN' ? 'Entrada' : 'Saída'} no caixa: ${entry.description} (R$ ${(entry.amountCents / 100).toFixed(2).replace('.', ',')})`,
  });
  res.status(201).json(entry);
}));

router.delete('/entries/:id', requireRole(ROLES.ADMIN), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const entry = await req.db.cashEntry.findUnique({ where: { id } });
  if (!entry) throw notFound('Lançamento');
  await assertDayOpen(req.db, utcToZoned(entry.occurredAt, req.arena.timezone).date);
  await req.db.cashEntry.delete({ where: { id } });
  await audit(req, { action: 'DELETE', entity: 'CashEntry', entityId: id, summary: `Lançamento excluído: ${entry.description}`, details: entry });
  res.status(204).end();
}));

// ---------- Fechamento do dia ----------
router.post('/closings', validate(z.object({
  date: dateStr.optional(),
  countedCashCents: z.number().int().min(0).max(100_000_000),
  notes: z.string().trim().max(500).optional(),
})), asyncHandler(async (req, res) => {
  const date = req.body.date || todayIn(req.arena);
  if (date > todayIn(req.arena)) throw badRequest('Não é possível fechar um dia que ainda não chegou.');
  const s = await financeSummary(req.db, req.arena, rangeQuery(req.arena, { from: date, to: date }));
  let closing;
  try {
    closing = await req.db.cashClosing.create({
      data: {
        date, expectedCashCents: s.totals.cashExpectedCents, countedCashCents: req.body.countedCashCents,
        totalInCents: s.totals.inCents, totalOutCents: s.totals.outCents, notes: req.body.notes || null,
        userId: req.user.impersonatedBy ? null : req.user.id, userName: req.user.name,
      },
    });
  } catch (err) {
    if (err.code === 'P2002') throw conflict('O caixa deste dia já foi fechado.');
    throw err;
  }
  const diff = closing.countedCashCents - closing.expectedCashCents;
  await audit(req, {
    action: 'CREATE', entity: 'CashClosing', entityId: closing.id,
    summary: `Caixa de ${date.split('-').reverse().join('/')} fechado${diff ? ` com diferença de R$ ${(diff / 100).toFixed(2).replace('.', ',')}` : ''}`,
  });
  res.status(201).json(closing);
}));

router.delete('/closings/:id', requireRole(ROLES.ADMIN), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const closing = await req.db.cashClosing.findUnique({ where: { id } });
  if (!closing) throw notFound('Fechamento');
  await req.db.cashClosing.delete({ where: { id } });
  await audit(req, { action: 'DELETE', entity: 'CashClosing', entityId: id, summary: `Caixa de ${closing.date.split('-').reverse().join('/')} reaberto`, details: closing });
  res.status(204).end();
}));

// ---------- Planilha ----------
router.get('/export', validate(z.object({ from: dateStr.optional(), to: dateStr.optional() }), 'query'), asyncHandler(async (req, res) => {
  const range = rangeQuery(req.arena, req.validatedQuery);
  const s = await financeSummary(req.db, req.arena, range);
  const tz = req.arena.timezone;
  const br = (d) => d.split('-').reverse().join('/');
  const label = { ...IN_CATEGORIES, ...OUT_CATEGORIES, RESERVA: 'Reserva de quadra', BAR: 'Bar / cardápio' };
  const money = '"R$" #,##0.00;[Red]-"R$" #,##0.00';

  const wb = new ExcelJS.Workbook();
  wb.creator = req.arena.name;
  const header = (ws) => {
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE3EFEC' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };

  const r = wb.addWorksheet('Resumo');
  r.columns = [{ width: 34 }, { width: 18 }, { width: 18 }, { width: 18 }];
  r.addRow([`${req.arena.name} · Caixa de ${br(s.from)}${s.to !== s.from ? ` a ${br(s.to)}` : ''}`]).font = { bold: true, size: 14 };
  r.addRow([]);
  const tot = [['Entradas', s.totals.inCents], ['Saídas', -s.totals.outCents], ['Saldo do período', s.totals.netCents], ['Dinheiro esperado na gaveta', s.totals.cashExpectedCents], ['A receber', s.totals.receivableCents]];
  tot.forEach(([k, v]) => { const row = r.addRow([k, v / 100]); row.getCell(2).numFmt = money; });
  r.addRow([]);
  const hm = r.addRow(['Forma de pagamento', 'Entradas', 'Saídas', 'Saldo']);
  hm.font = { bold: true };
  s.byMethod.forEach((m) => { const row = r.addRow([METHOD_LABEL[m.method], m.inCents / 100, -m.outCents / 100, m.netCents / 100]); [2, 3, 4].forEach((c) => (row.getCell(c).numFmt = money)); });
  r.addRow([]);
  const ho = r.addRow(['Origem', 'Valor']);
  ho.font = { bold: true };
  const origins = [['Reservas de quadra', s.byOrigin.bookings], ['Bar / cardápio', s.byOrigin.bar],
    ...Object.entries(s.byOrigin.entries).map(([k, v]) => [label[k] || k, v]),
    ...Object.entries(s.byOrigin.expenses).map(([k, v]) => [label[k] || k, -v])];
  origins.forEach(([k, v]) => { const row = r.addRow([k, v / 100]); row.getCell(2).numFmt = money; });

  const mv = wb.addWorksheet('Movimentos');
  mv.columns = [
    { header: 'Data', key: 'date', width: 12 }, { header: 'Hora', key: 'time', width: 8 }, { header: 'Origem', key: 'origin', width: 14 },
    { header: 'Categoria', key: 'category', width: 20 }, { header: 'Descrição', key: 'description', width: 56 },
    { header: 'Forma de pagamento', key: 'method', width: 20 }, { header: 'Valor', key: 'value', width: 14 }, { header: 'Lançado por', key: 'user', width: 18 },
  ];
  header(mv);
  [...s.movements].reverse().forEach((m) => {
    const z = utcToZoned(m.at, tz);
    const row = mv.addRow({ date: br(z.date), time: z.time, origin: m.origin, category: label[m.category] || m.category, description: m.description,
      method: METHOD_LABEL[m.method] || m.method, value: (m.kind === 'IN' ? 1 : -1) * m.amountCents / 100, user: m.user || '' });
    row.getCell('value').numFmt = money;
  });

  const ar = wb.addWorksheet('A receber');
  ar.columns = [{ header: 'Data', key: 'date', width: 12 }, { header: 'Hora', key: 'time', width: 8 }, { header: 'Descrição', key: 'description', width: 50 },
    { header: 'Telefone', key: 'phone', width: 16 }, { header: 'Valor', key: 'value', width: 14 }];
  header(ar);
  s.receivables.forEach((x) => { const row = ar.addRow({ date: br(x.date), time: x.time, description: x.description, phone: x.phone || '', value: x.amountCents / 100 }); row.getCell('value').numFmt = money; });

  const fc = wb.addWorksheet('Fechamentos');
  fc.columns = [{ header: 'Dia', key: 'date', width: 12 }, { header: 'Entradas', key: 'in', width: 14 }, { header: 'Saídas', key: 'out', width: 14 },
    { header: 'Dinheiro esperado', key: 'exp', width: 18 }, { header: 'Dinheiro contado', key: 'cnt', width: 18 }, { header: 'Diferença', key: 'diff', width: 14 },
    { header: 'Fechado por', key: 'user', width: 18 }, { header: 'Observação', key: 'notes', width: 40 }];
  header(fc);
  s.closings.forEach((c) => {
    const row = fc.addRow({ date: br(c.date), in: c.totalInCents / 100, out: -c.totalOutCents / 100, exp: c.expectedCashCents / 100, cnt: c.countedCashCents / 100,
      diff: (c.countedCashCents - c.expectedCashCents) / 100, user: c.userName || '', notes: c.notes || '' });
    ['in', 'out', 'exp', 'cnt', 'diff'].forEach((k) => (row.getCell(k).numFmt = money));
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="caixa-${s.from}${s.to !== s.from ? `-a-${s.to}` : ''}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));

export default router;
