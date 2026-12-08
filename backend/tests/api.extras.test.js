// Caixa e relatório financeiro, lista de espera e mural "encontrar parceiro"
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import ExcelJS from 'exceljs';
import { integrationEnabled, setupApp } from './helpers.js';
import { addDays, utcToZoned } from '../src/domain/time.js';

const TZ = 'America/Sao_Paulo';
const today = () => utcToZoned(new Date(), TZ).date;
const dayAhead = (n) => addDays(today(), n);
const allDays = (price = 9000) => [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, openTime: '08:00', closeTime: '22:00', slotMinutes: 60, priceCents: price }));

// ---------------------------------------------------------------------------
describe.skipIf(!integrationEnabled)('Caixa e relatório financeiro', () => {
  let ctx;
  let court;
  let agua;
  beforeAll(async () => {
    ctx = await setupApp();
    court = (await ctx.call('post', '/api/admin/courts', { name: 'Quadra 1', sports: ['BEACH_TENNIS'], hours: allDays() })).body;
    const cat = (await ctx.call('post', '/api/admin/menu/categories', { name: 'Bebidas' })).body;
    agua = (await ctx.call('post', '/api/admin/menu/items', { categoryId: cat.id, name: 'Água', priceCents: 500 })).body;
  });
  afterAll(async () => ctx?.prisma.$disconnect());
  const pub = (method, url, body) => ctx.request(ctx.app)[method](url).send(body);
  const summary = async (q = '', token) => (await ctx.call('get', `/api/admin/finance/summary${q}`, undefined, token)).body;

  it('só administrador e atendimento acessam o caixa; exclusões só o administrador', async () => {
    expect((await ctx.call('get', '/api/admin/finance/summary', undefined, ctx.tokens.attendant)).status).toBe(200);
    expect((await ctx.call('get', '/api/admin/finance/summary', undefined, ctx.tokens.organizer)).status).toBe(403);
    expect((await ctx.call('get', '/api/admin/finance/summary', undefined, ctx.tokens.operator)).status).toBe(403);
    expect((await ctx.request(ctx.app).get('/api/admin/finance/summary')).status).toBe(401);
    const e = await ctx.call('post', '/api/admin/finance/entries', { kind: 'OUT', category: 'DESPESA', description: 'Gelo', amountCents: 3000, paymentMethod: 'DINHEIRO' }, ctx.tokens.attendant);
    expect(e.status).toBe(201);
    expect((await ctx.call('delete', `/api/admin/finance/entries/${e.body.id}`, undefined, ctx.tokens.attendant)).status).toBe(403);
    expect((await ctx.call('delete', `/api/admin/finance/entries/${e.body.id}`)).status).toBe(204);
  });

  it('reserva e pedido pagos entram no caixa do dia do recebimento, por forma de pagamento', async () => {
    // reserva para daqui a 5 dias, paga hoje no Pix
    const b = (await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date: dayAhead(5), start: '10:00', end: '11:00', customerName: 'Mensalista Ana', priceCents: 9000 })).body.created[0];
    const paid = await ctx.call('put', `/api/admin/bookings/${b.id}`, { paid: true, paymentMethod: 'PIX' }, ctx.tokens.attendant);
    expect(paid.body).toMatchObject({ paid: true, paymentMethod: 'PIX' });
    expect(paid.body.paidAt).toBeTruthy();
    // marcar de novo não muda a data do recebimento
    const again = await ctx.call('put', `/api/admin/bookings/${b.id}`, { paid: true, paymentMethod: 'CARTAO_DEBITO' });
    expect(again.body.paidAt).toBe(paid.body.paidAt);
    expect(again.body.paymentMethod).toBe('CARTAO_DEBITO');
    // reserva já lançada como paga em dinheiro
    await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date: dayAhead(1), start: '12:00', end: '13:00', customerName: 'Avulso', priceCents: 8000, paid: true, paymentMethod: 'DINHEIRO' });
    // pedido do balcão já recebido + pedido online pago depois
    await ctx.call('post', '/api/admin/menu/orders', { customerName: 'Balcão', location: 'Balcão', items: [{ menuItemId: agua.id, quantity: 2 }], paid: true, paymentMethod: 'DINHEIRO' });
    const o = await pub('post', '/api/public/menu/orders', { customerName: 'Rafa', location: 'Mesa 2', items: [{ menuItemId: agua.id, quantity: 3 }] });
    const order = await ctx.prisma.order.findFirst({ where: { code: o.body.code } });
    expect((await ctx.call('put', `/api/admin/menu/orders/${order.id}/payment`, { paid: true, paymentMethod: 'CARTAO_CREDITO' })).body.paidAt).toBeTruthy();

    const s = await summary();
    expect(s.from).toBe(today());
    expect(s.byOrigin.bookings).toBe(17000);
    expect(s.byOrigin.bar).toBe(2500);
    const m = Object.fromEntries(s.byMethod.map((x) => [x.method, x.inCents]));
    expect(m).toMatchObject({ CARTAO_DEBITO: 9000, DINHEIRO: 9000, CARTAO_CREDITO: 1500 });
    expect(s.totals.inCents).toBe(19500);
    expect(s.movements).toHaveLength(4);
    // nada disso aparece amanhã
    expect((await summary(`?from=${dayAhead(1)}&to=${dayAhead(1)}`)).totals.inCents).toBe(0);
  });

  it('lançamentos avulsos: mensalidade, aula e despesa; validação de categoria, valor e data', async () => {
    const add = (body, token) => ctx.call('post', '/api/admin/finance/entries', body, token);
    expect((await add({ kind: 'IN', category: 'MENSALIDADE', description: 'Mensalidade turma terça - João', amountCents: 25000, paymentMethod: 'PIX' })).status).toBe(201);
    expect((await add({ kind: 'IN', category: 'AULA', description: 'Aula avulsa', amountCents: 8000, paymentMethod: 'DINHEIRO' }, ctx.tokens.attendant)).status).toBe(201);
    expect((await add({ kind: 'OUT', category: 'FORNECEDOR', description: 'Distribuidora de bebidas', amountCents: 12000, paymentMethod: 'DINHEIRO' })).status).toBe(201);
    // categoria de saída num lançamento de entrada, valor zerado, forma inválida, data futura
    expect((await add({ kind: 'IN', category: 'DESPESA', description: 'Errado', amountCents: 100, paymentMethod: 'PIX' })).status).toBe(400);
    expect((await add({ kind: 'IN', category: 'AULA', description: 'Zero', amountCents: 0, paymentMethod: 'PIX' })).status).toBe(400);
    expect((await add({ kind: 'IN', category: 'AULA', description: 'Cheque', amountCents: 100, paymentMethod: 'CHEQUE' })).status).toBe(400);
    expect((await add({ kind: 'IN', category: 'AULA', description: 'Futuro', amountCents: 100, paymentMethod: 'PIX', date: dayAhead(1) })).status).toBe(400);
    // lançamento retroativo vai para o dia certo
    expect((await add({ kind: 'IN', category: 'DAY_USE', description: 'Day use de ontem', amountCents: 4000, paymentMethod: 'PIX', date: dayAhead(-1) })).status).toBe(201);

    const s = await summary();
    expect(s.byOrigin.entries).toEqual({ MENSALIDADE: 25000, AULA: 8000 });
    expect(s.byOrigin.expenses).toEqual({ FORNECEDOR: 12000 });
    expect(s.totals).toMatchObject({ inCents: 19500 + 33000, outCents: 12000, netCents: 19500 + 33000 - 12000 });
    // dinheiro na gaveta: 8000 (reserva) + 1000 (balcão) + 8000 (aula) - 12000 (fornecedor)
    expect(s.totals.cashExpectedCents).toBe(5000);
    const yesterday = await summary(`?from=${dayAhead(-1)}&to=${dayAhead(-1)}`);
    expect(yesterday.totals.inCents).toBe(4000);
    const two = await summary(`?from=${dayAhead(-1)}&to=${today()}`);
    expect(two.daily.map((d) => d.inCents)).toEqual([4000, 52500]);
    expect(two.movements.find((m) => m.type === 'ENTRY' && m.category === 'MENSALIDADE').user).toBe('Admin');
    // período inválido ou longo demais
    expect((await ctx.call('get', `/api/admin/finance/summary?from=${today()}&to=${dayAhead(-3)}`)).status).toBe(400);
    expect((await ctx.call('get', `/api/admin/finance/summary?from=2020-01-01&to=${today()}`)).status).toBe(400);
  });

  it('cancelado não conta no caixa, e reserva confirmada sem pagamento aparece em "a receber"', async () => {
    const b = (await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date: today(), start: '08:00', end: '09:00', customerName: 'Sem pagar', customerPhone: '45999998888', priceCents: 9000 })).body.created[0];
    let s = await summary();
    expect(s.receivables.find((r) => r.type === 'BOOKING' && r.id === b.id)).toMatchObject({ amountCents: 9000, phone: '45999998888' });
    expect(s.totals.receivableCents).toBeGreaterThanOrEqual(9000);
    await ctx.call('put', `/api/admin/bookings/${b.id}`, { paid: true, paymentMethod: 'PIX' });
    s = await summary();
    expect(s.receivables.find((r) => r.id === b.id && r.type === 'BOOKING')).toBeUndefined();
    const before = s.totals.inCents;
    await ctx.call('put', `/api/admin/bookings/${b.id}/status`, { status: 'CANCELLED', reason: 'Chuva' });
    expect((await summary()).totals.inCents).toBe(before - 9000);
    // reserva cancelada não pode ser recebida; pedido cancelado também não
    expect((await ctx.call('put', `/api/admin/bookings/${b.id}`, { paid: false })).status).toBe(200);
    expect((await ctx.call('put', `/api/admin/bookings/${b.id}`, { paid: true })).status).toBe(409);
    const o = await pub('post', '/api/public/menu/orders', { customerName: 'Desistiu', location: 'Mesa 1', items: [{ menuItemId: agua.id, quantity: 1 }] });
    const order = await ctx.prisma.order.findFirst({ where: { code: o.body.code } });
    expect((await summary()).receivables.some((r) => r.type === 'ORDER' && r.id === order.id)).toBe(true);
    await ctx.call('put', `/api/admin/menu/orders/${order.id}/status`, { status: 'CANCELLED' });
    expect((await ctx.call('put', `/api/admin/menu/orders/${order.id}/payment`, { paid: true, paymentMethod: 'PIX' })).status).toBe(409);
    expect((await summary()).receivables.some((r) => r.type === 'ORDER' && r.id === order.id)).toBe(false);
  });

  it('fechamento do dia: compara o dinheiro contado com o esperado e trava os lançamentos do dia', async () => {
    const expected = (await summary()).totals.cashExpectedCents;
    const close = await ctx.call('post', '/api/admin/finance/closings', { countedCashCents: expected - 500, notes: 'Faltou troco' }, ctx.tokens.attendant);
    expect(close.status).toBe(201);
    expect(close.body).toMatchObject({ date: today(), expectedCashCents: expected, countedCashCents: expected - 500, userName: 'Atendente' });
    expect((await ctx.call('post', '/api/admin/finance/closings', { countedCashCents: 0 })).status).toBe(409);
    const blocked = await ctx.call('post', '/api/admin/finance/entries', { kind: 'IN', category: 'AULA', description: 'Depois do fechamento', amountCents: 100, paymentMethod: 'PIX' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toMatch(/já foi fechado/);
    expect((await summary()).closings).toHaveLength(1);
    expect((await ctx.call('post', '/api/admin/finance/closings', { date: dayAhead(1), countedCashCents: 0 })).status).toBe(400);
    // reabrir: só o administrador
    expect((await ctx.call('delete', `/api/admin/finance/closings/${close.body.id}`, undefined, ctx.tokens.attendant)).status).toBe(403);
    expect((await ctx.call('delete', `/api/admin/finance/closings/${close.body.id}`)).status).toBe(204);
    expect((await ctx.call('post', '/api/admin/finance/entries', { kind: 'IN', category: 'AULA', description: 'Depois de reabrir', amountCents: 100, paymentMethod: 'PIX' })).status).toBe(201);
    const log = await ctx.call('get', '/api/admin/audit-logs');
    expect(log.body.items.some((l) => /Caixa de .* fechado com diferença de R\$ -5,00/.test(l.summary))).toBe(true);
  });

  it('planilha do caixa com resumo, movimentos, a receber e fechamentos', async () => {
    const r = await ctx.call('get', `/api/admin/finance/export?from=${dayAhead(-1)}&to=${today()}`).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toContain(`caixa-${dayAhead(-1)}-a-${today()}.xlsx`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Resumo', 'Movimentos', 'A receber', 'Fechamentos']);
    const resumo = wb.getWorksheet('Resumo');
    expect(resumo.getCell('A1').value).toContain('Arena Teste');
    const mov = wb.getWorksheet('Movimentos');
    const descriptions = [];
    mov.eachRow((row, n) => n > 1 && descriptions.push(row.getCell(5).value));
    expect(descriptions).toContain('Distribuidora de bebidas');
    expect(descriptions).toContain('Day use de ontem');
  });

  it('o caixa de uma arena não aparece em outra', async () => {
    const other = await ctx.call('get', '/api/admin/finance/summary', undefined, ctx.tokens.otherAdmin, 'outra-arena');
    expect(other.status).toBe(200);
    expect(other.body.totals.inCents).toBe(0);
    const mine = await ctx.prisma.cashEntry.findFirst({ where: { arenaId: ctx.arena.id } });
    expect((await ctx.call('delete', `/api/admin/finance/entries/${mine.id}`, undefined, ctx.tokens.otherAdmin, 'outra-arena')).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
describe.skipIf(!integrationEnabled)('Lista de espera', () => {
  let ctx;
  let court;
  const date = dayAhead(4);
  beforeAll(async () => {
    ctx = await setupApp();
    court = (await ctx.call('post', '/api/admin/courts', { name: 'Quadra Central', sports: ['BEACH_TENNIS'], hours: allDays() })).body;
  });
  afterAll(async () => ctx?.prisma.$disconnect());
  const pub = (method, url, body, slug) => {
    let r = ctx.request(ctx.app)[method](url);
    if (slug) r = r.set('X-Arena', slug);
    return r.send(body);
  };
  const join = (data) => pub('post', '/api/public/bookings/waitlist', { courtId: court.id, date, start: '19:00', ...data });

  it('só entra na fila de horário ocupado; posição por ordem de chegada; sem duplicar', async () => {
    expect((await join({ customerName: 'Livre', customerPhone: '45911110000' })).status).toBe(409);
    const owner = await pub('post', '/api/public/bookings', { courtId: court.id, date, start: '19:00', customerName: 'Dono do horário', customerPhone: '45900000001' });
    expect(owner.status).toBe(201);
    const a = await join({ customerName: 'Ana', customerPhone: '(45) 91111-0001' });
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ status: 'WAITING', position: 1, start: '19:00', end: '20:00', court: 'Quadra Central', customerPhone: '(45) *****-0001' });
    expect(a.body.code).toMatch(/^[A-Z2-9]{10}$/);
    const b = await join({ customerName: 'Bruno', customerPhone: '45911110002' });
    expect(b.body.position).toBe(2);
    const dup = await join({ customerName: 'Ana de novo', customerPhone: '45911110001' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('ALREADY_WAITING');
    // horário fora da grade ou passado
    expect((await join({ start: '19:30', customerName: 'Xu', customerPhone: '45911110003' })).status).toBe(422);
    expect((await pub('post', '/api/public/bookings/waitlist', { courtId: court.id, date: dayAhead(-1), start: '19:00', customerName: 'Xu', customerPhone: '45911110003' })).status).toBe(409);
    // a lista pública não mostra quem está na fila
    expect(JSON.stringify((await pub('get', `/api/public/bookings/availability?date=${date}`)).body)).not.toMatch(/Ana|Bruno/);
    ctx.codes = { owner: owner.body.code, a: a.body.code, b: b.body.code };
  });

  it('quando a reserva é cancelada, toda a fila daquele horário é avisada', async () => {
    await pub('post', `/api/public/bookings/${ctx.codes.owner}/cancel`);
    const a = await pub('get', `/api/public/bookings/waitlist/${ctx.codes.a.toLowerCase()}`);
    expect(a.body).toMatchObject({ status: 'NOTIFIED', position: 1 });
    expect(a.body.notifiedAt).toBeTruthy();
    expect((await pub('get', `/api/public/bookings/waitlist/${ctx.codes.b}`)).body.status).toBe('NOTIFIED');
    const panel = await ctx.call('get', '/api/admin/waitlist', undefined, ctx.tokens.attendant);
    expect(panel.body.map((e) => [e.customerName, e.status, e.position])).toEqual([['Ana', 'NOTIFIED', 1], ['Bruno', 'NOTIFIED', 2]]);
    expect(panel.body[0].customerPhone).toBe('45911110001');
    // a agenda do dia mostra a fila
    expect((await ctx.call('get', `/api/admin/agenda?date=${date}`)).body.waitlist).toHaveLength(2);
  });

  it('quem estava na fila e reserva sai dela; quem desiste sai pelo código', async () => {
    const r = await pub('post', '/api/public/bookings', { courtId: court.id, date, start: '19:00', customerName: 'Ana', customerPhone: '45911110001' });
    expect(r.status).toBe(201);
    expect((await pub('get', `/api/public/bookings/waitlist/${ctx.codes.a}`)).body).toMatchObject({ status: 'BOOKED', position: null });
    const leave = await pub('post', `/api/public/bookings/waitlist/${ctx.codes.b}/cancel`);
    expect(leave.body.status).toBe('CANCELLED');
    expect((await pub('post', `/api/public/bookings/waitlist/${ctx.codes.b}/cancel`)).status).toBe(409);
    expect((await ctx.call('get', '/api/admin/waitlist')).body).toHaveLength(0);
    expect((await ctx.call('get', '/api/admin/waitlist?status=BOOKED')).body).toHaveLength(1);
  });

  it('cancelamento pela arena, horário fixo e bloqueio removido também avisam a fila', async () => {
    const admin = (await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date, start: '10:00', end: '11:00', customerName: 'Evento' })).body.created[0];
    const w1 = (await pub('post', '/api/public/bookings/waitlist', { courtId: court.id, date, start: '10:00', customerName: 'Caio', customerPhone: '45922220001' })).body;
    await ctx.call('put', `/api/admin/bookings/${admin.id}/status`, { status: 'CANCELLED' }, ctx.tokens.attendant);
    expect((await pub('get', `/api/public/bookings/waitlist/${w1.code}`)).body.status).toBe('NOTIFIED');

    const series = (await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date, start: '15:00', end: '16:00', customerName: 'Fixo', repeatWeeks: 2 })).body.created;
    const w2 = (await pub('post', '/api/public/bookings/waitlist', { courtId: court.id, date, start: '15:00', customerName: 'Duda', customerPhone: '45922220002' })).body;
    await ctx.call('post', `/api/admin/bookings/${series[0].id}/cancel-series`, {});
    expect((await pub('get', `/api/public/bookings/waitlist/${w2.code}`)).body.status).toBe('NOTIFIED');

    await ctx.call('post', '/api/admin/blocks', { date, start: '13:00', end: '14:00', reason: 'Manutenção', courtIds: [court.id] });
    const w3 = (await pub('post', '/api/public/bookings/waitlist', { courtId: court.id, date, start: '13:00', customerName: 'Edu', customerPhone: '45922220003' })).body;
    expect(w3.status).toBe('WAITING');
    const block = await ctx.prisma.courtBlock.findFirst({ where: { courtId: court.id } });
    await ctx.call('delete', `/api/admin/blocks/${block.id}`, undefined, ctx.tokens.attendant);
    expect((await pub('get', `/api/public/bookings/waitlist/${w3.code}`)).body.status).toBe('NOTIFIED');
  });

  it('a arena marca que avisou ou tira da fila; limite por telefone; horários passados expiram', async () => {
    const list = (await ctx.call('get', '/api/admin/waitlist')).body;
    const caio = list.find((e) => e.customerName === 'Caio');
    expect((await ctx.call('put', `/api/admin/waitlist/${caio.id}`, { contacted: true }, ctx.tokens.attendant)).body.contactedAt).toBeTruthy();
    expect((await ctx.call('put', `/api/admin/waitlist/${caio.id}`, { status: 'CANCELLED' })).body.status).toBe('CANCELLED');
    expect((await ctx.call('put', `/api/admin/waitlist/${caio.id}`, { status: 'CANCELLED' })).status).toBe(409);
    expect((await ctx.call('put', `/api/admin/waitlist/${caio.id}`, { contacted: true }, ctx.tokens.operator)).status).toBe(403);

    // até 3 filas abertas por telefone
    for (const start of ['08:00', '09:00', '11:00']) {
      await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date, start, end: addHour(start), customerName: 'Ocupado' });
    }
    for (const start of ['08:00', '09:00', '11:00']) {
      expect((await pub('post', '/api/public/bookings/waitlist', { courtId: court.id, date, start, customerName: 'Fê', customerPhone: '45933330000' })).status).toBe(201);
    }
    await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date, start: '12:00', end: '13:00', customerName: 'Ocupado' });
    const fourth = await pub('post', '/api/public/bookings/waitlist', { courtId: court.id, date, start: '12:00', customerName: 'Fê', customerPhone: '45933330000' });
    expect(fourth.status).toBe(409);
    expect(fourth.body.error.message).toMatch(/3 listas de espera/);

    // horário que já passou vira "expirado" na consulta
    const fe = await ctx.prisma.waitlistEntry.findFirst({ where: { customerPhone: '45933330000' } });
    await ctx.prisma.waitlistEntry.update({ where: { id: fe.id }, data: { startsAt: new Date(Date.now() - 3600000), endsAt: new Date(Date.now() - 60000) } });
    expect((await pub('get', `/api/public/bookings/waitlist/${fe.code}`)).body.status).toBe('EXPIRED');
  });

  it('a fila é isolada por arena', async () => {
    const other = await ctx.call('get', '/api/admin/waitlist', undefined, ctx.tokens.otherAdmin, 'outra-arena');
    expect(other.body).toEqual([]);
    const any = await ctx.prisma.waitlistEntry.findFirst({ where: { arenaId: ctx.arena.id } });
    expect((await pub('get', `/api/public/bookings/waitlist/${any.code}`, undefined, 'outra-arena')).status).toBe(404);
    expect((await ctx.call('put', `/api/admin/waitlist/${any.id}`, { status: 'CANCELLED' }, ctx.tokens.otherAdmin, 'outra-arena')).status).toBe(404);
  });
});

function addHour(t) {
  const h = Number(t.slice(0, 2)) + 1;
  return `${String(h).padStart(2, '0')}:00`;
}

// ---------------------------------------------------------------------------
describe.skipIf(!integrationEnabled)('Mural encontrar parceiro', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await setupApp();
    await ctx.call('post', '/api/admin/categories', { name: 'Masculino C' });
  });
  afterAll(async () => ctx?.prisma.$disconnect());
  const pub = (method, url, body, slug) => {
    let r = ctx.request(ctx.app)[method](url);
    if (slug) r = r.set('X-Arena', slug);
    return r.send(body);
  };
  const base = { name: 'Lucas', phone: '(45) 99876-5432', sport: 'BEACH_TENNIS', level: 'INTERMEDIARIO', lookingFor: 'DUPLA', date: dayAhead(2), time: '19:00', consent: true };

  it('publica com consentimento e aparece no mural com o WhatsApp', async () => {
    const meta = await pub('get', '/api/public/partners/meta');
    expect(meta.body.categories.map((c) => c.name)).toContain('Masculino C');
    expect(Object.keys(meta.body.levels)).toEqual(['INICIANTE', 'INTERMEDIARIO', 'AVANCADO']);
    const r = await pub('post', '/api/public/partners', { ...base, category: 'Masculino C', message: 'Jogo de esquerda' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ name: 'Lucas', time: '19:00', date: dayAhead(2), whatsapp: '45998765432', category: 'Masculino C' });
    expect(r.body.code).toMatch(/^[A-Z2-9]{10}$/);
    const list = await pub('get', '/api/public/partners');
    expect(list.body).toHaveLength(1);
    expect(list.body[0].code).toBeUndefined();
    expect((await pub('get', '/api/public/partners?sport=FOOTVOLLEY')).body).toHaveLength(0);
    expect((await pub('get', '/api/public/partners?level=INTERMEDIARIO')).body).toHaveLength(1);
    expect((await pub('get', `/api/public/partners?date=${dayAhead(3)}`)).body).toHaveLength(0);
    ctx.code = r.body.code;
  });

  it('validações: sem consentimento, horário passado, longe demais, limite por telefone', async () => {
    expect((await pub('post', '/api/public/partners', { ...base, consent: false })).status).toBe(400);
    expect((await pub('post', '/api/public/partners', { ...base, date: dayAhead(-1) })).status).toBe(400);
    expect((await pub('post', '/api/public/partners', { ...base, date: dayAhead(40) })).status).toBe(400);
    expect((await pub('post', '/api/public/partners', { ...base, level: 'PRO' })).status).toBe(400);
    expect((await pub('post', '/api/public/partners', { ...base, phone: '123' })).status).toBe(400);
    for (const time of ['08:00', '09:00']) expect((await pub('post', '/api/public/partners', { ...base, time })).status).toBe(201);
    const fourth = await pub('post', '/api/public/partners', { ...base, time: '10:00' });
    expect(fourth.status).toBe(409);
    expect(fourth.body.error.message).toMatch(/3 anúncios/);
  });

  it('quem publicou encerra pelo código; a arena remove anúncios', async () => {
    const closed = await pub('post', `/api/public/partners/mine/${ctx.code.toLowerCase()}/close`);
    expect(closed.body.status).toBe('CLOSED');
    expect((await pub('post', `/api/public/partners/mine/${ctx.code}/close`)).status).toBe(409);
    expect((await pub('get', '/api/public/partners')).body.map((p) => p.time)).toEqual(['08:00', '09:00']);
    const panel = await ctx.call('get', '/api/admin/partners', undefined, ctx.tokens.attendant);
    expect(panel.body).toHaveLength(3);
    const first = panel.body.find((p) => p.time === '08:00');
    expect((await ctx.call('delete', `/api/admin/partners/${first.id}`, undefined, ctx.tokens.operator)).status).toBe(403);
    expect((await ctx.call('delete', `/api/admin/partners/${first.id}`, undefined, ctx.tokens.attendant)).status).toBe(204);
    expect((await pub('get', '/api/public/partners')).body).toHaveLength(1);
    // com um anúncio encerrado e outro removido, o mesmo telefone já pode publicar de novo
    expect((await pub('post', '/api/public/partners', { ...base, time: '10:00' })).status).toBe(201);
  });

  it('cada arena tem o próprio mural; arena sem reservas nem torneios não tem mural', async () => {
    expect((await pub('get', '/api/public/partners', undefined, 'outra-arena')).body).toEqual([]);
    expect((await pub('post', `/api/public/partners/mine/${ctx.code}/close`, undefined, 'outra-arena')).status).toBe(404);
    await ctx.prisma.arena.update({ where: { id: ctx.arena.id }, data: { modules: { tournaments: false, bookings: false, menu: true } } });
    const r = await pub('get', '/api/public/partners');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('MODULE_DISABLED');
    await ctx.prisma.arena.update({ where: { id: ctx.arena.id }, data: { modules: { tournaments: true, bookings: true, menu: true } } });
  });
});
