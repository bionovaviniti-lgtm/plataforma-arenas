// Plataforma multi-arena: isolamento entre arenas, painel master, módulos,
// agendamento de quadras, cardápio com pedidos e placar por esporte.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { integrationEnabled, setupApp } from './helpers.js';
import { utcToZoned, addDays } from '../src/domain/time.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a9a10000000049454e44ae426082', 'hex');
const dayAhead = (n) => addDays(utcToZoned(new Date(), 'America/Sao_Paulo').date, n);

describe.skipIf(!integrationEnabled)('Plataforma: isolamento entre arenas', () => {
  let ctx;
  const A = {};
  beforeAll(async () => {
    ctx = await setupApp();
    const { h, call } = ctx;
    const cat = await h.category();
    A.cat = cat;
    A.circuit = await h.circuit([cat.id]);
    A.athletes = await h.athletes(8);
    A.stage = await h.stage(A.circuit.id, [cat.id]);
    A.sc = A.stage.categories[0].id;
    await h.pairs(A.sc, A.athletes);
    await h.confirmGroups(A.sc);
    A.match = await ctx.prisma.match.findFirst({ where: { stageCategoryId: A.sc } });
    A.court = (await call('post', '/api/admin/courts', {
      name: 'Quadra A', sports: ['BEACH_TENNIS'],
      hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, openTime: '07:00', closeTime: '23:00', slotMinutes: 60, priceCents: 9000 })),
    })).body;
    const mc = (await call('post', '/api/admin/menu/categories', { name: 'Bebidas' })).body;
    A.item = (await call('post', '/api/admin/menu/items', { categoryId: mc.id, name: 'Água', priceCents: 500 })).body;
    A.order = (await call('post', '/api/public/menu/orders', { customerName: 'Cliente A', location: 'Mesa 1', items: [{ menuItemId: A.item.id, quantity: 1 }] })).body;
  });
  afterAll(async () => ctx?.prisma.$disconnect());

  const asOther = (method, url, body) => ctx.call(method, url, body, ctx.tokens.otherAdmin, 'outra-arena');

  it('a outra arena não enxerga nem altera nada da arena A, mesmo sabendo os ids', async () => {
    expect((await asOther('get', `/api/admin/athletes/${A.athletes[0]}`)).status).toBe(404);
    expect((await asOther('get', `/api/admin/circuits/${A.circuit.id}`)).status).toBe(404);
    expect((await asOther('get', `/api/admin/stage-categories/${A.sc}/board`)).status).toBe(404);
    expect((await asOther('put', `/api/admin/athletes/${A.athletes[0]}`, { nickname: 'invasor' })).status).toBe(404);
    expect((await asOther('delete', `/api/admin/athletes/${A.athletes[1]}`)).status).toBe(404);
    expect((await asOther('post', `/api/admin/matches/${A.match.id}/result`, { sets: [{ a: 6, b: 0 }] })).status).toBe(404);
    expect((await asOther('put', `/api/admin/courts/${A.court.id}`, { name: 'Roubada' })).status).toBe(404);
    expect((await asOther('put', `/api/admin/menu/items/${A.item.id}`, { priceCents: 1 })).status).toBe(404);
    expect((await asOther('put', `/api/admin/menu/orders/${A.order.code}/status`, { status: 'READY' })).status).toBe(400);
    const order = await ctx.prisma.order.findFirst({ where: { code: A.order.code } });
    expect((await asOther('put', `/api/admin/menu/orders/${order.id}/status`, { status: 'READY' })).status).toBe(404);
    expect((await asOther('post', `/api/admin/stage-categories/${A.sc}/groups/preview`, { mode: 'RANDOM' })).status).toBe(404);
    const list = await asOther('get', '/api/admin/athletes');
    expect(list.body.total).toBe(0);
    expect((await asOther('get', '/api/admin/users')).body.map((u) => u.email)).toEqual(['admin@outra.local']);
    // nada foi alterado
    expect((await ctx.prisma.athlete.findUnique({ where: { id: A.athletes[0] } })).nickname).toBeNull();
    expect(await ctx.prisma.matchResult.count({ where: { matchId: A.match.id } })).toBe(0);
  });

  it('não liga categoria, temporada ou tabela de outra arena', async () => {
    expect((await asOther('post', '/api/admin/circuits', { name: 'C', categoryIds: [A.cat.id] })).status).toBe(400);
    expect((await asOther('post', '/api/admin/athletes', { fullName: 'Fulano', categoryIds: [A.cat.id] })).status).toBe(400);
    expect((await asOther('post', '/api/admin/scoring-rules', { name: 'Regra', circuitId: A.circuit.id, placements: [{ from: 1, to: 1, points: 1 }] })).status).toBe(404);
    expect((await asOther('post', '/api/admin/stages', { circuitId: A.circuit.id, name: 'Etapa' })).status).toBe(404);
  });

  it('o mesmo nome de categoria pode existir em arenas diferentes', async () => {
    expect((await asOther('post', '/api/admin/categories', { name: A.cat.name })).status).toBe(201);
    expect((await ctx.call('post', '/api/admin/categories', { name: A.cat.name })).status).toBe(409);
  });

  it('o token de uma arena não vale no endereço de outra, e o login respeita o subdomínio', async () => {
    const r = await ctx.call('get', '/api/admin/athletes', undefined, ctx.tokens.admin, 'outra-arena');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('WRONG_ARENA');
    const login = await ctx.request(ctx.app).post('/api/auth/login').set('X-Arena', 'outra-arena').send({ email: 'admin@test.local', password: 'senha-segura-1' });
    expect(login.status).toBe(401);
  });

  it('portal público de cada arena mostra só os próprios dados', async () => {
    const { request, app } = ctx;
    const pubB = (url) => request(app).get(url).set('X-Arena', 'outra-arena');
    expect((await pubB(`/api/public/athletes/${A.athletes[0]}`)).status).toBe(404);
    expect((await pubB(`/api/public/stage-categories/${A.sc}`)).status).toBe(404);
    expect((await pubB('/api/public/bookings/courts')).body).toEqual([]);
    expect((await pubB(`/api/public/menu/orders/${A.order.code}`)).status).toBe(404);
    const steal = await request(app).post('/api/public/menu/orders').set('X-Arena', 'outra-arena')
      .send({ customerName: 'Fulano', location: 'Mesa', items: [{ menuItemId: A.item.id, quantity: 1 }] });
    expect(steal.status).toBe(400);
    const book = await request(app).post('/api/public/bookings').set('X-Arena', 'outra-arena')
      .send({ courtId: A.court.id, date: dayAhead(2), start: '10:00', customerName: 'Fulano', customerPhone: '45999990000' });
    expect(book.status).toBe(404);
    expect((await request(app).get('/api/public/arena').set('X-Arena', 'nao-existe')).status).toBe(404);
  });
});

describe.skipIf(!integrationEnabled)('Plataforma: painel master', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(async () => ctx?.prisma.$disconnect());
  const asSuper = (method, url, body) => ctx.call(method, url, body, ctx.tokens.super, null);

  it('só o dono da plataforma acessa o painel master, e ele só entra na arena pelo botão de suporte', async () => {
    expect((await ctx.call('get', '/api/platform/arenas')).status).toBe(403);
    expect((await ctx.call('get', '/api/admin/athletes', undefined, ctx.tokens.super)).status).toBe(403);
    expect((await asSuper('get', '/api/platform/arenas')).body).toHaveLength(2);
  });

  it('cria arena com administrador; subdomínio único, válido e não reservado', async () => {
    const body = {
      slug: 'nova-arena', name: 'Nova Arena', status: 'ACTIVE', plan: 'Completo', monthlyPriceCents: 7990,
      admin: { name: 'Dona', email: 'dona@nova.local', password: 'senha-forte-1' },
    };
    const created = await asSuper('post', '/api/platform/arenas', body);
    expect(created.status).toBe(201);
    expect((await asSuper('post', '/api/platform/arenas', { ...body, admin: { ...body.admin, email: 'x@y.local' } })).status).toBe(409);
    expect((await asSuper('post', '/api/platform/arenas', { ...body, slug: 'www' })).status).toBe(400);
    expect((await asSuper('post', '/api/platform/arenas', { ...body, slug: 'Com Espaço' })).status).toBe(400);
    const login = await ctx.request(ctx.app).post('/api/auth/login').set('X-Arena', 'nova-arena').send({ email: 'dona@nova.local', password: 'senha-forte-1' });
    expect(login.status).toBe(200);
    expect(login.body.arena.slug).toBe('nova-arena');
  });

  it('entrar para dar suporte: age como admin da arena e fica registrado', async () => {
    const enter = await asSuper('post', `/api/platform/arenas/${ctx.arena.id}/enter`);
    expect(enter.status).toBe(200);
    const me = await ctx.call('get', '/api/auth/me', undefined, enter.body.token);
    expect(me.body.user.role).toBe('ADMIN');
    expect(me.body.user.impersonatedBy).toBeTruthy();
    expect((await ctx.call('post', '/api/admin/categories', { name: 'Pelo suporte' }, enter.body.token)).status).toBe(201);
    const logs = await ctx.call('get', '/api/admin/audit-logs?pageSize=50');
    expect(logs.body.items.some((l) => l.action === 'SUPPORT_ENTER')).toBe(true);
    expect(logs.body.items.some((l) => l.summary?.startsWith('[suporte]'))).toBe(true);
    // token de suporte não troca senha de ninguém
    expect((await ctx.call('put', '/api/auth/me/password', { currentPassword: 'senha-segura-1', newPassword: 'outra-senha-1' }, enter.body.token)).status).toBe(401);
  });

  it('suspender a arena bloqueia painel e portal; registrar pagamento reativa', async () => {
    const { request, app, arena } = ctx;
    await asSuper('put', `/api/platform/arenas/${arena.id}`, { status: 'SUSPENDED' });
    expect((await ctx.call('get', '/api/admin/athletes')).status).toBe(403);
    expect((await request(app).get('/api/public/arena')).status).toBe(403);
    const login = await request(app).post('/api/auth/login').set('X-Arena', 'arena-teste').send({ email: 'admin@test.local', password: 'senha-segura-1' });
    expect(login.status).toBe(403);
    const enter = await asSuper('post', `/api/platform/arenas/${arena.id}/enter`);
    expect((await ctx.call('get', '/api/admin/athletes', undefined, enter.body.token)).status).toBe(200);
    const paid = await asSuper('post', `/api/platform/arenas/${arena.id}/payments`, { months: 1 });
    expect(paid.body.status).toBe('ACTIVE');
    expect(new Date(paid.body.nextDueDate) > new Date()).toBe(true);
    expect((await ctx.call('get', '/api/admin/athletes')).status).toBe(200);
    const dash = await asSuper('get', '/api/platform/dashboard');
    expect(dash.body.total).toBe(3);
  });

  it('módulos não contratados ficam bloqueados', async () => {
    const { request, app, arena } = ctx;
    await asSuper('put', `/api/platform/arenas/${arena.id}`, { modules: { tournaments: false, bookings: false, menu: true } });
    const r = await ctx.call('get', '/api/admin/courts');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('MODULE_DISABLED');
    expect((await ctx.call('get', '/api/admin/circuits')).status).toBe(403);
    expect((await request(app).get('/api/public/bookings/courts')).status).toBe(403);
    expect((await request(app).get('/api/public/home')).status).toBe(403);
    expect((await ctx.call('get', '/api/admin/menu/categories')).status).toBe(200);
    expect((await request(app).get('/api/public/arena')).body.modules.bookings).toBe(false);
    await asSuper('put', `/api/platform/arenas/${arena.id}`, { modules: { tournaments: true, bookings: true, menu: true } });
  });

  it('logo: aceita PNG, recusa SVG e arquivos grandes, e a imagem fica acessível', async () => {
    const { request, app, arena } = ctx;
    const ok = await request(app).post(`/api/platform/arenas/${arena.id}/logo`).set('Authorization', `Bearer ${ctx.tokens.super}`).attach('file', PNG, 'logo.png');
    expect(ok.status).toBe(200);
    expect(ok.body.logoUrl).toMatch(/^\/uploads\/arena-\d+\/[0-9a-f-]+\.png$/);
    const file = await request(app).get(ok.body.logoUrl);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/image\/png/);
    const svg = await request(app).post(`/api/platform/arenas/${arena.id}/logo`).set('Authorization', `Bearer ${ctx.tokens.super}`)
      .attach('file', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'logo.png');
    expect(svg.status).toBe(400);
    const big = await request(app).post('/api/admin/uploads').set('Authorization', `Bearer ${ctx.tokens.admin}`)
      .attach('file', Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]), 'grande.png');
    expect(big.status).toBe(400);
    expect(big.body.error.message).toMatch(/3 MB/);
    expect((await request(app).get('/uploads/../package.json')).status).toBe(404);
    expect((await request(app).get('/api/public/arena')).body.logoUrl).toBe(ok.body.logoUrl);
  });

  it('a arena edita a própria identidade, mas não o plano, o status ou os módulos', async () => {
    const r = await ctx.call('put', '/api/admin/settings', { primaryColor: '#123456', status: 'ACTIVE', plan: 'Grátis', modules: { menu: false } });
    expect(r.status).toBe(200);
    expect(r.body.primaryColor).toBe('#123456');
    const arena = await ctx.prisma.arena.findUnique({ where: { id: ctx.arena.id } });
    expect(arena.plan).toBeNull();
    expect(arena.modules.menu).toBe(true);
    expect((await ctx.call('put', '/api/admin/settings', { primaryColor: '#123' })).status).toBe(400);
    expect((await ctx.call('put', '/api/admin/settings', { name: 'X' }, ctx.tokens.organizer)).status).toBe(403);
  });

  it('usuários da arena: o admin cria atendente, mas nunca um dono da plataforma', async () => {
    expect((await ctx.call('post', '/api/admin/users', { name: 'Bar', email: 'bar@test.local', password: 'senha-forte-1', role: 'ATTENDANT' })).status).toBe(201);
    expect((await ctx.call('post', '/api/admin/users', { name: 'Mal', email: 'mal@test.local', password: 'senha-forte-1', role: 'SUPERADMIN' })).status).toBe(400);
    const otherUser = await ctx.prisma.adminUser.findFirst({ where: { email: 'admin@outra.local' } });
    expect((await ctx.call('put', `/api/admin/users/${otherUser.id}`, { active: false })).status).toBe(404);
  });
});

describe.skipIf(!integrationEnabled)('Agendamento de quadras', () => {
  let ctx;
  let court;
  let court2;
  const date = dayAhead(3);
  beforeAll(async () => {
    ctx = await setupApp();
    const all = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, openTime: '08:00', closeTime: '22:00', slotMinutes: 60, priceCents: 9000 }));
    court = (await ctx.call('post', '/api/admin/courts', { name: 'Quadra 1', sports: ['BEACH_TENNIS', 'FOOTVOLLEY'], hours: all })).body;
    court2 = (await ctx.call('post', '/api/admin/courts', { name: 'Quadra 2', sports: ['BEACH_VOLLEYBALL'], hours: all })).body;
  });
  afterAll(async () => ctx?.prisma.$disconnect());
  const pub = (method, url, body) => ctx.request(ctx.app)[method](url).send(body);

  it('valida o cadastro da quadra e de quem pode gerenciar', async () => {
    const bad = await ctx.call('post', '/api/admin/courts', { name: 'Ruim', sports: ['BEACH_TENNIS'], hours: [{ weekday: 1, openTime: '10:00', closeTime: '08:00' }] });
    expect(bad.status).toBe(422);
    expect((await ctx.call('post', '/api/admin/courts', { name: 'Sem esporte', sports: [] })).status).toBe(400);
    expect((await ctx.call('post', '/api/admin/courts', { name: 'X', sports: ['BEACH_TENNIS'] }, ctx.tokens.attendant)).status).toBe(403);
    expect((await ctx.call('get', '/api/admin/agenda?date=' + date, undefined, ctx.tokens.attendant)).status).toBe(200);
    expect((await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date, start: '08:00', end: '09:00', customerName: 'X' }, ctx.tokens.operator)).status).toBe(403);
  });

  it('cliente vê horários livres sem dados de outros clientes e filtra por esporte', async () => {
    await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date, start: '08:00', end: '09:00', customerName: 'Cliente Secreto', customerPhone: '45999990001' });
    const av = await pub('get', `/api/public/bookings/availability?date=${date}`);
    expect(av.status).toBe(200);
    expect(av.body.courts).toHaveLength(2);
    const c1 = av.body.courts.find((c) => c.court.id === court.id);
    expect(c1.slots).toHaveLength(14);
    expect(c1.slots[0]).toMatchObject({ start: '08:00', status: 'BUSY', priceCents: 9000 });
    expect(JSON.stringify(av.body)).not.toMatch(/Cliente Secreto|45999990001/);
    const volley = await pub('get', `/api/public/bookings/availability?date=${date}&sport=BEACH_VOLLEYBALL`);
    expect(volley.body.courts.map((c) => c.court.id)).toEqual([court2.id]);
    expect((await pub('get', '/api/public/bookings/availability?date=03/01/2027')).status).toBe(400);
  });

  it('reserva online: pendente, com código, preço calculado e telefone mascarado', async () => {
    const r = await pub('post', '/api/public/bookings', {
      courtId: court.id, date, start: '18:00', slots: 2, customerName: 'Maria', customerPhone: '(45) 99808-2917', sport: 'BEACH_TENNIS',
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'PENDING', start: '18:00', end: '20:00', priceCents: 18000 });
    expect(r.body.code).toMatch(/^[A-Z2-9]{10}$/);
    expect(r.body.customerPhone).toBe('(45) *****-2917');
    const lookup = await pub('get', `/api/public/bookings/${r.body.code.toLowerCase()}`);
    expect(lookup.body.court).toBe('Quadra 1');
    // o mesmo horário não pode ser reservado de novo
    const again = await pub('post', '/api/public/bookings', { courtId: court.id, date, start: '19:00', customerName: 'João', customerPhone: '45988887777' });
    expect(again.status).toBe(409);
  });

  it('cinco clientes ao mesmo tempo no mesmo horário: só um consegue', async () => {
    const tries = await Promise.all(Array.from({ length: 5 }, (_, i) => pub('post', '/api/public/bookings', {
      courtId: court.id, date, start: '12:00', customerName: `Cliente ${i}`, customerPhone: `4599990${String(i).padStart(4, '0')}`,
    })));
    expect(tries.map((t) => t.status).sort()).toEqual([201, 409, 409, 409, 409]);
    const startsAt = new Date(`${date}T15:00:00.000Z`);
    expect(await ctx.prisma.booking.count({ where: { courtId: court.id, startsAt, status: { in: ['PENDING', 'CONFIRMED'] } } })).toBe(1);
  });

  it('regras da reserva online', async () => {
    expect((await pub('post', '/api/public/bookings', { courtId: court.id, date, start: '10:30', customerName: 'Ana', customerPhone: '45911112222' })).status).toBe(422);
    expect((await pub('post', '/api/public/bookings', { courtId: court.id, date, start: '21:00', slots: 2, customerName: 'Ana', customerPhone: '45911112222' })).status).toBe(422);
    expect((await pub('post', '/api/public/bookings', { courtId: court2.id, date, start: '10:00', customerName: 'Ana', customerPhone: '45911112222', sport: 'FOOTVOLLEY' })).status).toBe(422);
    expect((await pub('post', '/api/public/bookings', { courtId: court.id, date, start: '10:00', customerName: 'Ana', customerPhone: '123' })).status).toBe(400);
    expect((await pub('post', '/api/public/bookings', { courtId: court.id, date, start: '10:00', customerName: 'Ana', customerPhone: '12345678' })).status).toBe(422);
    const far = dayAhead(60);
    const tooFar = await pub('post', '/api/public/bookings', { courtId: court.id, date: far, start: '10:00', customerName: 'Ana', customerPhone: '45911112222' });
    expect(tooFar.status).toBe(409);
    expect(tooFar.body.error.message).toMatch(/30 dias/);
    // limite de reservas em aberto por telefone (padrão 3)
    for (const start of ['14:00', '15:00', '16:00']) {
      expect((await pub('post', '/api/public/bookings', { courtId: court2.id, date, start, customerName: 'Bia', customerPhone: '45922223333' })).status).toBe(201);
    }
    const fourth = await pub('post', '/api/public/bookings', { courtId: court2.id, date, start: '17:00', customerName: 'Bia', customerPhone: '45922223333' });
    expect(fourth.status).toBe(409);
    expect(fourth.body.error.message).toMatch(/reservas em aberto/);
  });

  it('cliente cancela pelo código dentro do prazo', async () => {
    const r = await pub('post', '/api/public/bookings', { courtId: court2.id, date, start: '20:00', customerName: 'Caio', customerPhone: '45933334444' });
    const c = await pub('post', `/api/public/bookings/${r.body.code}/cancel`);
    expect(c.body.status).toBe('CANCELLED');
    expect((await pub('post', `/api/public/bookings/${r.body.code}/cancel`)).status).toBe(409);
    // o horário volta a ficar livre
    expect((await pub('post', '/api/public/bookings', { courtId: court2.id, date, start: '20:00', customerName: 'Davi', customerPhone: '45944445555' })).status).toBe(201);
  });

  it('arena confirma, conclui e marca falta; transições inválidas são recusadas', async () => {
    const r = await pub('post', '/api/public/bookings', { courtId: court2.id, date, start: '09:00', customerName: 'Edu', customerPhone: '45955556666' });
    const b = await ctx.prisma.booking.findFirst({ where: { code: r.body.code } });
    expect((await ctx.call('put', `/api/admin/bookings/${b.id}/status`, { status: 'COMPLETED' })).status).toBe(409);
    expect((await ctx.call('put', `/api/admin/bookings/${b.id}/status`, { status: 'CONFIRMED' }, ctx.tokens.attendant)).body.status).toBe('CONFIRMED');
    expect((await ctx.call('put', `/api/admin/bookings/${b.id}/status`, { status: 'NO_SHOW' })).body.status).toBe('NO_SHOW');
    expect((await ctx.call('put', `/api/admin/bookings/${b.id}`, { paid: true })).body.paid).toBe(true);
  });

  it('mensalista: reserva fixa semanal, conflito avisado e cancelamento da série', async () => {
    const d = dayAhead(4);
    await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date: addDays(d, 14), start: '20:00', end: '21:00', customerName: 'Ocupante' });
    const clash = await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date: d, start: '20:00', end: '21:00', customerName: 'Mensalista', repeatWeeks: 3 });
    expect(clash.status).toBe(409);
    expect(clash.body.error.details.conflicts).toHaveLength(1);
    expect(await ctx.prisma.booking.count({ where: { customerName: 'Mensalista' } })).toBe(0);
    const ok = await ctx.call('post', '/api/admin/bookings', { courtId: court.id, date: d, start: '20:00', end: '21:00', customerName: 'Mensalista', repeatWeeks: 3, skipConflicts: true, priceCents: 8000 });
    expect(ok.status).toBe(201);
    expect(ok.body.created).toHaveLength(3);
    expect(ok.body.skipped).toHaveLength(1);
    const second = ok.body.created[1];
    const cancel = await ctx.call('post', `/api/admin/bookings/${second.id}/cancel-series`, { reason: 'Encerrou o plano' });
    expect(cancel.body.cancelled).toBe(2);
    expect((await ctx.prisma.booking.findUnique({ where: { id: ok.body.created[0].id } })).status).toBe('CONFIRMED');
  });

  it('bloqueio de quadra ocupa os horários e avisa reservas afetadas', async () => {
    const d = dayAhead(5);
    await ctx.call('post', '/api/admin/bookings', { courtId: court2.id, date: d, start: '10:00', end: '11:00', customerName: 'Afetado' });
    const block = await ctx.call('post', '/api/admin/blocks', { date: d, start: '08:00', end: '12:00', reason: 'Torneio', courtIds: [court2.id] });
    expect(block.status).toBe(201);
    expect(block.body.conflictingBookings.map((b) => b.customerName)).toEqual(['Afetado']);
    const tryBook = await pub('post', '/api/public/bookings', { courtId: court2.id, date: d, start: '09:00', customerName: 'Fulano', customerPhone: '45966667777' });
    expect(tryBook.status).toBe(409);
    const agenda = await ctx.call('get', `/api/admin/agenda?date=${d}`);
    const slot = agenda.body.courts.find((c) => c.court.id === court2.id).slots.find((s) => s.start === '09:00');
    expect(slot.block.reason).toBe('Torneio');
    const admin10 = agenda.body.courts.find((c) => c.court.id === court2.id).slots.find((s) => s.start === '10:00');
    expect(admin10.booking.customerName).toBe('Afetado');
  });

  it('lista de reservas com busca e quadra com histórico não é excluída', async () => {
    const list = await ctx.call('get', `/api/admin/bookings?from=${date}&to=${date}&search=maria`);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ date, start: '18:00', end: '20:00' });
    expect((await ctx.call('delete', `/api/admin/courts/${court.id}`)).status).toBe(409);
  });
});

describe.skipIf(!integrationEnabled)('Cardápio e pedidos', () => {
  let ctx;
  let agua;
  let acai;
  beforeAll(async () => {
    ctx = await setupApp();
    const bebidas = (await ctx.call('post', '/api/admin/menu/categories', { name: 'Bebidas' })).body;
    const lanches = (await ctx.call('post', '/api/admin/menu/categories', { name: 'Lanches', order: 1 })).body;
    agua = (await ctx.call('post', '/api/admin/menu/items', { categoryId: bebidas.id, name: 'Água', priceCents: 500 })).body;
    acai = (await ctx.call('post', '/api/admin/menu/items', { categoryId: lanches.id, name: 'Açaí', priceCents: 2200 })).body;
    await ctx.call('post', '/api/admin/menu/items', { categoryId: lanches.id, name: 'Esgotado', priceCents: 100, available: false });
  });
  afterAll(async () => ctx?.prisma.$disconnect());
  const pub = (method, url, body) => ctx.request(ctx.app)[method](url).send(body);

  it('cardápio público mostra só itens disponíveis', async () => {
    const menu = await pub('get', '/api/public/menu');
    expect(menu.body.ordersEnabled).toBe(true);
    expect(menu.body.categories.map((c) => c.name)).toEqual(['Bebidas', 'Lanches']);
    expect(menu.body.categories[1].items.map((i) => i.name)).toEqual(['Açaí']);
  });

  it('pedido: total calculado no servidor, número sequencial e itens com preço do momento', async () => {
    const o1 = await pub('post', '/api/public/menu/orders', {
      customerName: 'Rafa', location: 'Quadra 2', items: [{ menuItemId: agua.id, quantity: 2 }, { menuItemId: acai.id, quantity: 1, notes: 'sem banana' }],
      totalCents: 1, // ignorado
    });
    expect(o1.status).toBe(201);
    expect(o1.body.totalCents).toBe(3200);
    const o2 = await pub('post', '/api/public/menu/orders', { customerName: 'Lia', location: 'Mesa 3', items: [{ menuItemId: agua.id, quantity: 1 }] });
    expect(o2.body.number).toBe(o1.body.number + 1);
    await ctx.call('put', `/api/admin/menu/items/${agua.id}`, { priceCents: 700 });
    const again = await pub('get', `/api/public/menu/orders/${o1.body.code}`);
    expect(again.body.items[0].unitPriceCents).toBe(500);
    expect(again.body.totalCents).toBe(3200);
  });

  it('vinte pedidos simultâneos recebem números diferentes', async () => {
    const res = await Promise.all(Array.from({ length: 20 }, (_, i) => pub('post', '/api/public/menu/orders', {
      customerName: `C${i}`, location: 'Mesa', items: [{ menuItemId: acai.id, quantity: 1 }],
    })));
    expect(res.every((r) => r.status === 201)).toBe(true);
    expect(new Set(res.map((r) => r.body.number)).size).toBe(20);
  });

  it('item esgotado, pedido vazio e pedidos desligados são recusados', async () => {
    await ctx.call('put', `/api/admin/menu/items/${acai.id}`, { available: false }, ctx.tokens.attendant);
    const r = await pub('post', '/api/public/menu/orders', { customerName: 'Rafa', location: 'Mesa', items: [{ menuItemId: acai.id, quantity: 1 }] });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toMatch(/indisponível/);
    expect((await pub('post', '/api/public/menu/orders', { customerName: 'Rafa', location: 'Mesa', items: [] })).status).toBe(400);
    expect((await pub('post', '/api/public/menu/orders', { customerName: 'Rafa', location: 'Mesa', items: [{ menuItemId: agua.id, quantity: 0 }] })).status).toBe(400);
    // atendente só troca disponibilidade
    expect((await ctx.call('put', `/api/admin/menu/items/${agua.id}`, { priceCents: 1 }, ctx.tokens.attendant)).status).toBe(409);
    await ctx.call('put', '/api/admin/settings', { menuSettings: { ordersEnabled: false } });
    expect((await pub('post', '/api/public/menu/orders', { customerName: 'Rafa', location: 'Mesa', items: [{ menuItemId: agua.id, quantity: 1 }] })).status).toBe(409);
    await ctx.call('put', '/api/admin/settings', { menuSettings: { ordersEnabled: true } });
  });

  it('painel do bar: fluxo de status, pagamento e totais do dia', async () => {
    const o = await pub('post', '/api/public/menu/orders', { customerName: 'Gui', location: 'Mesa 9', items: [{ menuItemId: agua.id, quantity: 3 }] });
    const order = await ctx.prisma.order.findFirst({ where: { code: o.body.code } });
    const st = (status, token) => ctx.call('put', `/api/admin/menu/orders/${order.id}/status`, { status }, token);
    expect((await st('DELIVERED')).status).toBe(409);
    expect((await st('PREPARING', ctx.tokens.attendant)).body.status).toBe('PREPARING');
    expect((await st('READY')).body.status).toBe('READY');
    expect((await pub('get', `/api/public/menu/orders/${o.body.code}`)).body.status).toBe('READY');
    expect((await st('DELIVERED')).body.status).toBe('DELIVERED');
    expect((await st('CANCELLED')).status).toBe(409);
    const pay = await ctx.call('put', `/api/admin/menu/orders/${order.id}/payment`, { paid: true, paymentMethod: 'PIX' });
    expect(pay.body).toMatchObject({ paid: true, paymentMethod: 'PIX' });
    const day = await ctx.call('get', '/api/admin/menu/orders');
    expect(day.body.totals.count).toBeGreaterThanOrEqual(23);
    expect(day.body.totals.paidCents).toBe(2100);
    const active = await ctx.call('get', '/api/admin/menu/orders?active=true');
    expect(active.body.orders.every((x) => ['RECEIVED', 'PREPARING', 'READY'].includes(x.status))).toBe(true);
    expect((await ctx.call('get', '/api/admin/menu/orders', undefined, ctx.tokens.operator)).status).toBe(200);
    expect((await ctx.call('put', `/api/admin/menu/orders/${order.id}/payment`, { paid: false }, ctx.tokens.operator)).status).toBe(403);
  });

  it('pedido lançado no balcão e exclusão de item preservam o histórico', async () => {
    const o = await ctx.call('post', '/api/admin/menu/orders', { customerName: 'Balcão', location: 'Balcão', items: [{ menuItemId: agua.id, quantity: 1 }] }, ctx.tokens.attendant);
    expect(o.status).toBe(201);
    expect(o.body.source).toBe('ADMIN');
    expect((await ctx.call('delete', `/api/admin/menu/items/${agua.id}`)).status).toBe(204);
    const old = await pub('get', `/api/public/menu/orders/${o.body.code}`);
    expect(old.body.items[0].name).toBe('Água');
    const cat = await ctx.prisma.menuCategory.findFirst({ where: { name: 'Lanches' } });
    expect((await ctx.call('delete', `/api/admin/menu/categories/${cat.id}`)).status).toBe(409);
  });
});

describe.skipIf(!integrationEnabled)('Torneios de vôlei de areia e futevôlei', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(async () => ctx?.prisma.$disconnect());

  it('categoria de vôlei recebe o formato padrão do esporte e valida o placar por pontos', async () => {
    const { call, h, prisma } = ctx;
    const volley = (await call('post', '/api/admin/categories', { name: 'Vôlei Misto', sport: 'BEACH_VOLLEYBALL' })).body;
    expect(volley.scoreFormat).toMatchObject({ unit: 'POINTS', setsToWin: 2, target: 21, lastSetTarget: 15, winBy: 2 });
    const circuit = await h.circuit([volley.id]);
    const stage = await h.stage(circuit.id, [volley.id], { format: 'GROUPS' });
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(6));
    await h.confirmGroups(sc);
    const m = await prisma.match.findFirst({ where: { stageCategoryId: sc } });
    const bad = await call('post', `/api/admin/matches/${m.id}/result`, { sets: [{ a: 6, b: 3 }] });
    expect(bad.status).toBe(422);
    expect(bad.body.error.message).toMatch(/21 pontos/);
    const ok = await call('post', `/api/admin/matches/${m.id}/result`, { sets: [{ a: 21, b: 17 }, { a: 18, b: 21 }, { a: 15, b: 13 }] });
    expect(ok.status).toBe(201);
    const st = await prisma.groupStanding.findUnique({ where: { registrationId: m.sideA1Id } });
    expect(st).toMatchObject({ wins: 1, setsWon: 2, setsLost: 1, gamesWon: 54, gamesLost: 51 });
  });

  it('futevôlei com formato próprio e esporte habilitado na arena', async () => {
    const { call, prisma, arena } = ctx;
    const f = await call('post', '/api/admin/categories', { name: 'Futevôlei', sport: 'FOOTVOLLEY' });
    expect(f.body.scoreFormat).toMatchObject({ unit: 'POINTS', target: 18 });
    const custom = await call('post', '/api/admin/categories', { name: 'Futevôlei 15', sport: 'FOOTVOLLEY', scoreFormat: { unit: 'POINTS', setsToWin: 1, target: 15, winBy: 2 } });
    expect(custom.body.scoreFormat.target).toBe(15);
    await prisma.arena.update({ where: { id: arena.id }, data: { sports: ['BEACH_TENNIS'] } });
    const blocked = await call('post', '/api/admin/categories', { name: 'Vôlei proibido', sport: 'BEACH_VOLLEYBALL' });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.message).toMatch(/não está habilitado/);
  });
});
