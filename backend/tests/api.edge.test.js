// Casos-limite, segurança, validações e cenários completos de cada formato.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import ExcelJS from 'exceljs';
import { integrationEnabled, setupApp } from './helpers.js';

const binary = (res, cb) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe.skipIf(!integrationEnabled)('API: segurança e validações', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(async () => ctx?.prisma.$disconnect());

  it('rejeita JSON malformado, rota inexistente e id inválido com mensagens claras', async () => {
    const { request, app, call } = ctx;
    const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_JSON');
    expect((await call('get', '/api/admin/nao-existe')).status).toBe(404);
    const invalidId = await call('get', '/api/admin/athletes/abc');
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.message).toMatch(/inválido/);
  });

  it('valida o login e recusa token adulterado', async () => {
    const { request, app, call } = ctx;
    expect((await request(app).post('/api/auth/login').send({ email: 'nao-e-email', password: 'x' })).status).toBe(400);
    expect((await call('get', '/api/admin/athletes', undefined, 'token-falso')).status).toBe(401);
    const [h, p] = ctx.tokens.operator.split('.');
    const forged = `${h}.${Buffer.from(JSON.stringify({ sub: 1, role: 'ADMIN' })).toString('base64url')}.assinatura`;
    expect((await call('get', '/api/admin/users', undefined, forged)).status).toBe(401);
    expect(p).toBeTruthy();
  });

  it('o papel vem do banco: usuário desativado perde o acesso na hora', async () => {
    const { call, prisma, request, app } = ctx;
    const created = await call('post', '/api/admin/users', { name: 'Temp', email: 'temp@test.local', password: 'senha-forte-123', role: 'ORGANIZER' });
    expect(created.status).toBe(201);
    const token = (await request(app).post('/api/auth/login').send({ email: 'temp@test.local', password: 'senha-forte-123' })).body.token;
    expect((await call('get', '/api/admin/athletes', undefined, token)).status).toBe(200);
    await call('put', `/api/admin/users/${created.body.id}`, { active: false });
    expect((await call('get', '/api/admin/athletes', undefined, token)).status).toBe(401);
    // senha nunca volta na resposta
    const list = await call('get', '/api/admin/users');
    expect(JSON.stringify(list.body)).not.toMatch(/passwordHash/);
    expect(await prisma.adminUser.count({ where: { arenaId: ctx.arena.id } })).toBe(5);
  });

  it('permissões por perfil', async () => {
    const { call, tokens } = ctx;
    expect((await call('get', '/api/admin/users', undefined, tokens.organizer)).status).toBe(403);
    expect((await call('post', '/api/admin/categories', { name: 'X' }, tokens.operator)).status).toBe(403);
    expect((await call('get', '/api/admin/athletes', undefined, tokens.operator)).status).toBe(200);
    const dup = await call('post', '/api/admin/users', { name: 'Dup', email: 'admin@test.local', password: 'senha-forte-123', role: 'ADMIN' });
    expect(dup.status).toBe(409);
    const me = await call('get', '/api/auth/me');
    const self = await call('put', `/api/admin/users/${me.body.user.id}`, { active: false });
    expect(self.status).toBe(400);
  });

  it('limita tentativas de login (força bruta)', async () => {
    const { request, app } = ctx;
    process.env.TEST_RATE_LIMIT = '1';
    try {
      let last;
      for (let i = 0; i < 21; i++) {
        last = await request(app).post('/api/auth/login').send({ email: 'admin@test.local', password: `errada-${i}` });
      }
      expect(last.status).toBe(429);
      expect(last.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    } finally {
      delete process.env.TEST_RATE_LIMIT;
    }
  });

  it('troca de senha exige a senha atual', async () => {
    const { call, tokens } = ctx;
    const wrong = await call('put', '/api/auth/me/password', { currentPassword: 'errada', newPassword: 'nova-senha-123' }, tokens.organizer);
    expect(wrong.status).toBe(400);
    const short = await call('put', '/api/auth/me/password', { currentPassword: 'senha-segura-1', newPassword: '123' }, tokens.organizer);
    expect(short.status).toBe(400);
  });
});

describe.skipIf(!integrationEnabled)('API: cadastros', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(async () => ctx?.prisma.$disconnect());

  it('editar só o nome do circuito não mexe no status nem nas categorias', async () => {
    const { call, h } = ctx;
    const cat = await h.category();
    const circuit = await h.circuit([cat.id], { status: 'ACTIVE', startDate: '2027-01-01' });
    const r = await call('put', `/api/admin/circuits/${circuit.id}`, { name: 'Novo nome' });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('Novo nome');
    expect(r.body.status).toBe('ACTIVE');
    expect(r.body.categories.map((c) => c.id)).toEqual([cat.id]);
    expect(r.body.startDate).toMatch(/^2027-01-01/);
  });

  it('datas vazias ficam vazias (não viram 1970) e datas invertidas são recusadas', async () => {
    const { call, h } = ctx;
    const cat = await h.category();
    const c = await call('post', '/api/admin/circuits', { name: 'Datas', categoryIds: [cat.id], startDate: null, endDate: '' });
    expect(c.status).toBe(201);
    expect(c.body.startDate).toBeNull();
    expect(c.body.endDate).toBeNull();
    const inv = await call('post', '/api/admin/circuits', { name: 'Inv', startDate: '2027-05-01', endDate: '2027-01-01' });
    expect(inv.status).toBe(400);
    const badDate = await call('post', '/api/admin/circuits', { name: 'Ruim', startDate: 'ontem' });
    expect(badDate.status).toBe(400);
  });

  it('editar etapa parcialmente não volta o status para planejamento', async () => {
    const { call, h } = ctx;
    const cat = await h.category();
    const circuit = await h.circuit([cat.id]);
    const stage = await h.stage(circuit.id, [cat.id], { status: 'REGISTRATION_OPEN', format: 'GROUPS' });
    const r = await call('put', `/api/admin/stages/${stage.id}`, { location: 'Quadra 2' });
    expect(r.body.status).toBe('REGISTRATION_OPEN');
    expect(r.body.format).toBe('GROUPS');
  });

  it('categoria: regras de tamanho de grupo e edição parcial', async () => {
    const { call, h } = ctx;
    expect((await call('post', '/api/admin/categories', { name: 'Ruim', groupSize: 6, maxGroupSize: 5 })).status).toBe(400);
    const cat = await h.category({ groupSize: 5, maxGroupSize: 5, qualifiersPerGroup: 1 });
    const r = await call('put', `/api/admin/categories/${cat.id}`, { description: 'Nova descrição' });
    expect(r.status).toBe(200);
    expect(r.body.groupSize).toBe(5);
    expect(r.body.qualifiersPerGroup).toBe(1);
    expect((await call('put', `/api/admin/categories/${cat.id}`, { minGroupSize: 6 })).status).toBe(400);
    expect((await call('post', '/api/admin/categories', { name: 'X', tiebreakers: ['WINS', 'WINS'] })).status).toBe(400);
    expect((await call('post', '/api/admin/categories', { name: 'Y', tiebreakers: ['INVENTADO'] })).status).toBe(400);
  });

  it('atleta: validações e edição parcial preservam as categorias', async () => {
    const { call, h } = ctx;
    const cat = await h.category();
    expect((await call('post', '/api/admin/athletes', { fullName: 'A' })).status).toBe(400);
    expect((await call('post', '/api/admin/athletes', { fullName: 'Fulano', email: 'sem-arroba' })).status).toBe(400);
    expect((await call('post', '/api/admin/athletes', { fullName: 'Fulano', phone: 'abc' })).status).toBe(400);
    expect((await call('post', '/api/admin/athletes', { fullName: 'Fulano', birthDate: '2999-01-01' })).status).toBe(400);
    const a = await call('post', '/api/admin/athletes', { fullName: 'Fulano de Tal', phone: '(45) 99999-0000', categoryIds: [cat.id] });
    expect(a.status).toBe(201);
    const up = await call('put', `/api/admin/athletes/${a.body.id}`, { nickname: 'Fula' });
    expect(up.body.categories.map((c) => c.id)).toEqual([cat.id]);
    expect(up.body.phone).toBe('(45) 99999-0000');
  });

  it('lote de atletas ignora nomes repetidos (sem diferenciar maiúsculas)', async () => {
    const { call } = ctx;
    await call('post', '/api/admin/athletes/bulk', { names: ['Maria Lote'] });
    const r = await call('post', '/api/admin/athletes/bulk', { names: ['maria lote', 'João Lote', 'JOÃO LOTE'] });
    expect(r.body.created.map((a) => a.fullName)).toEqual(['João Lote']);
    expect(r.body.skipped).toEqual(['Maria Lote']);
  });

  it('busca e paginação de atletas', async () => {
    const { call } = ctx;
    const page = await call('get', '/api/admin/athletes?search=lote&pageSize=1&page=2');
    expect(page.body.total).toBe(2);
    expect(page.body.items).toHaveLength(1);
    expect((await call('get', '/api/admin/athletes?pageSize=9999')).status).toBe(400);
  });

  it('exclusões protegem o histórico', async () => {
    const { call, h } = ctx;
    const cat = await h.category();
    const circuit = await h.circuit([cat.id]);
    const stage = await h.stage(circuit.id, [cat.id]);
    const ids = await h.athletes(2);
    await h.pairs(stage.categories[0].id, ids);
    expect((await call('delete', `/api/admin/circuits/${circuit.id}`)).status).toBe(409);
    expect((await call('delete', `/api/admin/categories/${cat.id}`)).status).toBe(409);
    expect((await call('delete', `/api/admin/athletes/${ids[0]}`)).status).toBe(409);
    expect((await call('delete', `/api/admin/stages/${stage.id}`)).status).toBe(409);
    expect((await call('put', `/api/admin/circuits/${circuit.id}`, { categoryIds: [] })).status).toBe(409);
    const archived = await call('post', `/api/admin/circuits/${circuit.id}/archive`);
    expect(archived.body.status).toBe('ARCHIVED');
    const still = await call('get', `/api/admin/circuits/${circuit.id}`);
    expect(still.body.stages).toHaveLength(1);
    expect((await call('post', '/api/admin/stages', { circuitId: circuit.id, name: 'Nova' })).status).toBe(409);
    const [free] = await h.athletes(1);
    expect((await call('delete', `/api/admin/athletes/${free}`)).status).toBe(204);
  });

  it('etapa só aceita categorias do circuito', async () => {
    const { call, h } = ctx;
    const [a, b] = [await h.category(), await h.category()];
    const circuit = await h.circuit([a.id]);
    const r = await call('post', '/api/admin/stages', { circuitId: circuit.id, name: 'Etapa X', categoryIds: [b.id] });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/não faz parte deste circuito/);
  });
});

describe.skipIf(!integrationEnabled)('API: inscrições', () => {
  let ctx;
  let cat;
  let rot;
  let circuit;
  beforeAll(async () => {
    ctx = await setupApp();
    cat = await ctx.h.category({ maxParticipants: 4 });
    rot = await ctx.h.category({ participantType: 'ROTATING', groupSize: 4, minGroupSize: 4, maxGroupSize: 5 });
    circuit = await ctx.h.circuit([cat.id, rot.id]);
  });
  afterAll(async () => ctx?.prisma.$disconnect());

  it('duplas: mesmo atleta duas vezes, atleta inativo e limite de vagas', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [cat.id]);
    const sc = stage.categories[0].id;
    const ids = await h.athletes(12);
    expect((await call('post', `/api/admin/stages/categories/${sc}/registrations`, { athlete1Id: ids[0], athlete2Id: ids[0] })).status).toBe(400);
    expect((await call('post', `/api/admin/stages/categories/${sc}/registrations`, { athlete1Id: ids[0] })).status).toBe(400);
    await call('put', `/api/admin/athletes/${ids[11]}`, { active: false });
    expect((await call('post', `/api/admin/stages/categories/${sc}/registrations`, { athlete1Id: ids[10], athlete2Id: ids[11] })).status).toBe(409);
    await h.pairs(sc, ids.slice(0, 8));
    const over = await call('post', `/api/admin/stages/categories/${sc}/registrations`, { athlete1Id: ids[8], athlete2Id: ids[9] });
    expect(over.status).toBe(409);
    expect(over.body.error.message).toMatch(/no máximo 4/);
    expect(await prisma.registration.count({ where: { stageCategoryId: sc } })).toBe(4);
    // o atleta inscrito fica ligado à categoria
    expect(await prisma.athleteCategory.count({ where: { athleteId: ids[0], categoryId: cat.id } })).toBe(1);
  });

  it('a mesma dupla em ordem invertida é reaproveitada, não duplicada', async () => {
    const { call, h, prisma } = ctx;
    const ids = await h.athletes(2);
    const s1 = await h.stage(circuit.id, [cat.id]);
    const s2 = await h.stage(circuit.id, [cat.id]);
    await call('post', `/api/admin/stages/categories/${s1.categories[0].id}/registrations`, { athlete1Id: ids[0], athlete2Id: ids[1] });
    await call('post', `/api/admin/stages/categories/${s2.categories[0].id}/registrations`, { athlete1Id: ids[1], athlete2Id: ids[0] });
    expect(await prisma.pair.count({ where: { athlete1Id: Math.min(...ids), athlete2Id: Math.max(...ids) } })).toBe(1);
  });

  it('lote por nomes: cria atletas novos, e uma linha errada não grava nada', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [cat.id]);
    const sc = stage.categories[0].id;
    const bad = await call('post', `/api/admin/stages/categories/${sc}/registrations/bulk`, { lines: ['Ana Nova / Bia Nova', 'Carla Sozinha'] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/Linha 2/);
    expect(await prisma.registration.count({ where: { stageCategoryId: sc } })).toBe(0);
    expect(await prisma.athlete.count({ where: { fullName: 'Ana Nova' } })).toBe(0);
    const ok = await call('post', `/api/admin/stages/categories/${sc}/registrations/bulk`, { lines: ['Ana Nova / Bia Nova', 'Carla Nova; Dani Nova'] });
    expect(ok.status).toBe(201);
    expect(ok.body.map((r) => r.label)).toEqual(['Ana Nova / Bia Nova', 'Carla Nova / Dani Nova']);
  });

  it('duplas rotativas: um atleta por inscrição', async () => {
    const { call, h } = ctx;
    const stage = await h.stage(circuit.id, [rot.id]);
    const sc = stage.categories[0].id;
    const ids = await h.athletes(2);
    expect((await call('post', `/api/admin/stages/categories/${sc}/registrations`, { athlete1Id: ids[0], athlete2Id: ids[1] })).status).toBe(400);
    expect((await call('post', `/api/admin/stages/categories/${sc}/registrations`, { athlete1Id: ids[0] })).status).toBe(201);
    expect((await call('post', `/api/admin/stages/categories/${sc}/registrations`, { athlete1Id: ids[0] })).status).toBe(409);
  });
});

describe.skipIf(!integrationEnabled)('API: grupos e resultados', () => {
  let ctx;
  let cat;
  let circuit;
  beforeAll(async () => {
    ctx = await setupApp();
    cat = await ctx.h.category({ groupSize: 4 });
    circuit = await ctx.h.circuit([cat.id]);
  });
  afterAll(async () => ctx?.prisma.$disconnect());

  it('poucos inscritos: não gera grupos', async () => {
    const { call, h } = ctx;
    const stage = await h.stage(circuit.id, [cat.id]);
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(4));
    const r = await call('post', `/api/admin/stage-categories/${sc}/groups/preview`, { mode: 'RANDOM' });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/pelo menos 3/);
  });

  it('dois cliques simultâneos em confirmar geram os grupos uma única vez', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [cat.id]);
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(16));
    const preview = await call('post', `/api/admin/stage-categories/${sc}/groups/preview`, { mode: 'RANDOM', seed: 9 });
    const groups = preview.body.groups.map((g) => g.participants.map((p) => p.id));
    const results = await Promise.all(Array.from({ length: 4 }, () => call('post', `/api/admin/stage-categories/${sc}/groups/confirm`, { groups })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    expect(await prisma.group.count({ where: { stageCategoryId: sc } })).toBe(2);
    expect(await prisma.match.count({ where: { stageCategoryId: sc } })).toBe(12);
  });

  it('cabeças de chave ficam em grupos diferentes', async () => {
    const { call, h } = ctx;
    const stage = await h.stage(circuit.id, [cat.id]);
    const sc = stage.categories[0].id;
    const regs = await h.pairs(sc, await h.athletes(24));
    for (const [i, reg] of regs.slice(0, 3).entries()) await call('put', `/api/admin/stages/registrations/${reg.id}`, { seed: i + 1 });
    const preview = await call('post', `/api/admin/stage-categories/${sc}/groups/preview`, { mode: 'SEEDED', seed: 4 });
    expect(preview.body.sizes).toEqual([4, 4, 4]);
    const seedGroup = (id) => preview.body.groups.findIndex((g) => g.participants.some((p) => p.id === id));
    expect(new Set(regs.slice(0, 3).map((r) => seedGroup(r.id))).size).toBe(3);
  });

  it('dois lançamentos simultâneos na mesma partida deixam um único placar atual', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [cat.id]);
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(8));
    await h.confirmGroups(sc);
    const match = await prisma.match.findFirst({ where: { stageCategoryId: sc } });
    const res = await Promise.all([
      call('post', `/api/admin/matches/${match.id}/result`, { sets: [{ a: 6, b: 1 }] }),
      call('post', `/api/admin/matches/${match.id}/result`, { sets: [{ a: 6, b: 2 }] }),
    ]);
    // o segundo vira correção e é recusado por não ter motivo
    expect(res.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await prisma.matchResult.count({ where: { matchId: match.id, current: true } })).toBe(1);
  });

  it('W.O., apagar resultado e histórico', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [cat.id]);
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(8));
    await h.confirmGroups(sc);
    const match = await prisma.match.findFirst({ where: { stageCategoryId: sc } });
    expect((await call('post', `/api/admin/matches/${match.id}/result`, { walkover: true })).status).toBe(422);
    const wo = await call('post', `/api/admin/matches/${match.id}/result`, { walkover: true, winnerSide: 'B' });
    expect(wo.status).toBe(201);
    expect((await prisma.match.findUnique({ where: { id: match.id } })).status).toBe('WALKOVER');
    expect((await call('delete', `/api/admin/matches/${match.id}/result`, {})).status).toBe(400);
    expect((await call('delete', `/api/admin/matches/${match.id}/result`, { reason: 'Lançado errado' })).status).toBe(204);
    const m = await prisma.match.findUnique({ where: { id: match.id } });
    expect(m.status).toBe('SCHEDULED');
    expect(m.winnerSide).toBeNull();
    const standing = await prisma.groupStanding.findUnique({ where: { registrationId: match.sideB1Id } });
    expect(standing.wins).toBe(0);
    expect((await call('get', `/api/admin/matches/${match.id}/history`)).body).toHaveLength(1);
  });

  it('desfazer grupos: permitido antes de resultados, bloqueado depois', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [cat.id]);
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(8));
    await h.confirmGroups(sc);
    expect((await call('delete', `/api/admin/stage-categories/${sc}/groups`)).status).toBe(204);
    expect(await prisma.match.count({ where: { stageCategoryId: sc } })).toBe(0);
    const reg = await prisma.registration.findFirst({ where: { stageCategoryId: sc } });
    await h.confirmGroups(sc);
    expect((await call('delete', `/api/admin/stages/registrations/${reg.id}`)).status).toBe(409);
    const match = await prisma.match.findFirst({ where: { stageCategoryId: sc } });
    await call('post', `/api/admin/matches/${match.id}/result`, { sets: [{ a: 6, b: 0 }] });
    expect((await call('delete', `/api/admin/stage-categories/${sc}/groups`)).status).toBe(409);
  });

  it('mudar os critérios de desempate recalcula a classificação', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [cat.id], { format: 'GROUPS' });
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(6));
    await h.confirmGroups(sc);
    const ms = await prisma.match.findMany({ where: { stageCategoryId: sc }, orderBy: { order: 'asc' } });
    const slots = await prisma.groupParticipant.findMany({ where: { group: { stageCategoryId: sc } }, orderBy: { slot: 'asc' } });
    const [A, B, C] = slots.map((s) => s.registrationId);
    // A vence B e C por 7-6 (2 vitórias, saldo +2); B vence C por 6-0 (1 vitória, saldo +5)
    const winnerGames = { [`${A}-${B}`]: [7, 6], [`${A}-${C}`]: [7, 6], [`${B}-${C}`]: [6, 0] };
    for (const m of ms) {
      const key = winnerGames[`${m.sideA1Id}-${m.sideB1Id}`] ? `${m.sideA1Id}-${m.sideB1Id}` : `${m.sideB1Id}-${m.sideA1Id}`;
      const [w, l] = winnerGames[key];
      const aWins = key.startsWith(`${m.sideA1Id}-`);
      await call('post', `/api/admin/matches/${m.id}/result`, { sets: [aWins ? { a: w, b: l } : { a: l, b: w }] });
    }
    const leader = async () => (await prisma.groupStanding.findFirst({ where: { group: { stageCategoryId: sc }, position: 1 } })).registrationId;
    const byWins = await leader();
    await call('put', `/api/admin/stages/categories/${sc}`, { tiebreakers: ['GAME_DIFF', 'WINS'] });
    const byGames = await leader();
    expect(byWins).toBe(A);
    expect(byGames).toBe(B);
  });

  it('operador lança placar, mas não gera grupos nem homologa', async () => {
    const { call, h, tokens } = ctx;
    const stage = await h.stage(circuit.id, [cat.id]);
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(6));
    expect((await call('post', `/api/admin/stage-categories/${sc}/groups/preview`, { mode: 'RANDOM' }, tokens.operator)).status).toBe(403);
    expect((await call('post', `/api/admin/stage-categories/${sc}/homologate`, undefined, tokens.operator)).status).toBe(403);
  });
});

describe.skipIf(!integrationEnabled)('API: formatos completos', () => {
  let ctx;
  let cat;
  let rot;
  let circuit;
  beforeAll(async () => {
    ctx = await setupApp();
    cat = await ctx.h.category({ groupSize: 4, qualifiersPerGroup: 2 });
    rot = await ctx.h.category({ participantType: 'ROTATING', groupSize: 4, minGroupSize: 4, maxGroupSize: 5 });
    circuit = await ctx.h.circuit([cat.id, rot.id], { rankingConfig: { countBestStages: 2 } });
    await ctx.call('post', '/api/admin/scoring-rules', {
      name: 'Padrão', isDefault: true, participationPoints: 5,
      placements: [{ from: 1, to: 1, points: 100 }, { from: 2, to: 2, points: 80 }, { from: 3, to: 4, points: 60 }, { from: 5, to: 8, points: 30 }],
    });
  });
  afterAll(async () => ctx?.prisma.$disconnect());

  it('somente grupos: homologa direto pela classificação', async () => {
    const { call, h } = ctx;
    const stage = await h.stage(circuit.id, [cat.id], { format: 'GROUPS' });
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(10));
    await h.confirmGroups(sc);
    expect((await call('get', `/api/admin/stage-categories/${sc}/knockout/preview`)).status).toBe(409);
    await h.playAll(sc, 'GROUP');
    const final = await call('get', `/api/admin/stage-categories/${sc}/final-standings`);
    expect(final.body.ready).toBe(true);
    expect(final.body.placements.map((p) => p.placement)).toEqual([1, 2, 3, 4, 5]);
    expect((await call('post', `/api/admin/stage-categories/${sc}/homologate`)).status).toBe(200);
    expect((await call('post', `/api/admin/stage-categories/${sc}/homologate`)).status).toBe(409);
  });

  it('somente mata-mata com 6 duplas: byes para os cabeças 1 e 2', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [cat.id], { format: 'KNOCKOUT' });
    const sc = stage.categories[0].id;
    const regs = await h.pairs(sc, await h.athletes(12));
    await call('put', `/api/admin/stages/registrations/${regs[4].id}`, { seed: 1 });
    await call('put', `/api/admin/stages/registrations/${regs[5].id}`, { seed: 2 });
    expect((await call('post', `/api/admin/stage-categories/${sc}/groups/preview`, { mode: 'RANDOM' })).status).toBe(409);
    const preview = await call('get', `/api/admin/stage-categories/${sc}/knockout/preview`);
    expect(preview.body.size).toBe(8);
    expect(preview.body.qualifiers.slice(0, 2).map((q) => q.registrationId)).toEqual([regs[4].id, regs[5].id]);
    expect((await call('post', `/api/admin/stage-categories/${sc}/knockout/confirm`)).status).toBe(201);
    const byes = await prisma.match.findMany({ where: { stageCategoryId: sc, isBye: true } });
    expect(byes.map((b) => b.sideA1Id).sort()).toEqual([regs[4].id, regs[5].id].sort());
    expect((await call('post', `/api/admin/matches/${byes[0].id}/result`, { sets: [{ a: 6, b: 0 }] })).status).toBe(409);
    expect((await call('put', `/api/admin/matches/${byes[0].id}/schedule`, { court: '1' })).status).toBe(409);
    const notReady = await prisma.match.findFirst({ where: { stageCategoryId: sc, round: 3 } });
    expect((await call('post', `/api/admin/matches/${notReady.id}/result`, { sets: [{ a: 6, b: 0 }] })).status).toBe(409);
    await h.playAll(sc, 'KNOCKOUT');
    const final = await call('get', `/api/admin/stage-categories/${sc}/final-standings`);
    expect(final.body.ready).toBe(true);
    expect(final.body.placements.map((p) => p.placement)).toEqual([1, 2, 3, 3, 5, 5]);
    expect((await call('post', `/api/admin/stage-categories/${sc}/homologate`)).status).toBe(200);
  });

  it('duplas rotativas: grupos de 4/5, sem mata-mata, pontos por atleta', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [rot.id], { format: 'GROUPS_KNOCKOUT' });
    const sc = stage.categories[0].id;
    await h.singles(sc, await h.athletes(9));
    const { preview } = await h.confirmGroups(sc);
    expect(preview.sizes).toEqual([5, 4]);
    expect(await prisma.match.count({ where: { stageCategoryId: sc } })).toBe(5 + 3);
    expect((await call('get', `/api/admin/stage-categories/${sc}/knockout/preview`)).status).toBe(409);
    await h.playAll(sc, 'GROUP');
    expect((await call('post', `/api/admin/stage-categories/${sc}/homologate`)).status).toBe(200);
    expect(await prisma.athleteStagePoints.count({ where: { stageCategoryId: sc } })).toBe(9);
    const six = await h.stage(circuit.id, [rot.id]);
    await h.singles(six.categories[0].id, await h.athletes(6));
    const bad = await call('post', `/api/admin/stage-categories/${six.categories[0].id}/groups/preview`, { mode: 'RANDOM' });
    expect(bad.status).toBe(422);
    expect(bad.body.error.message).toMatch(/4, 5, 8 ou 9/);
  });

  it('correção na fase de grupos que muda os classificados é barrada até desfazer a chave', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [cat.id], { format: 'GROUPS_KNOCKOUT' });
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(16));
    await h.confirmGroups(sc);
    await h.playAll(sc, 'GROUP', () => [{ a: 6, b: 4 }]);
    await call('post', `/api/admin/stage-categories/${sc}/knockout/confirm`);
    // a última colocada do grupo A passa a vencer seus 3 jogos
    const groupA = await prisma.group.findFirst({ where: { stageCategoryId: sc, name: 'A' } });
    const last = await prisma.groupStanding.findFirst({ where: { groupId: groupA.id, position: 4 } });
    const lostMatches = await prisma.match.findMany({
      where: { groupId: groupA.id, OR: [{ sideA1Id: last.registrationId }, { sideB1Id: last.registrationId }] },
    });
    const flip = (m) => (m.sideA1Id === last.registrationId ? [{ a: 6, b: 0 }] : [{ a: 0, b: 6 }]);
    let blocked = false;
    for (const m of lostMatches) {
      const r = await call('post', `/api/admin/matches/${m.id}/result`, { sets: flip(m), reason: 'Teste' });
      if (r.status === 409) {
        blocked = true;
        expect(r.body.error.message).toMatch(/classificou para o mata-mata/);
        break;
      }
    }
    expect(blocked).toBe(true);
    // desfaz a chave (sem resultados nela), corrige e gera de novo
    expect((await call('delete', `/api/admin/stage-categories/${sc}/knockout`)).status).toBe(204);
    for (const m of lostMatches) {
      const r = await call('post', `/api/admin/matches/${m.id}/result`, { sets: flip(m), reason: 'Teste' });
      expect(r.status).toBe(201);
    }
    expect((await call('post', `/api/admin/stage-categories/${sc}/knockout/confirm`)).status).toBe(201);
    const inBracket = await prisma.match.findMany({ where: { stageCategoryId: sc, phase: 'KNOCKOUT', round: 1 } });
    expect(inBracket.some((m) => [m.sideA1Id, m.sideB1Id].includes(last.registrationId))).toBe(true);
  });

  it('mata-mata: não corrige um jogo se o seguinte já tem resultado; não desfaz chave com resultados', async () => {
    const { call, h, prisma } = ctx;
    const stage = await h.stage(circuit.id, [cat.id], { format: 'KNOCKOUT' });
    const sc = stage.categories[0].id;
    await h.pairs(sc, await h.athletes(8));
    await call('post', `/api/admin/stage-categories/${sc}/knockout/confirm`);
    await h.playAll(sc, 'KNOCKOUT');
    const semi = await prisma.match.findFirst({ where: { stageCategoryId: sc, round: 1 } });
    const flip = semi.winnerSide === 'A' ? [{ a: 0, b: 6 }] : [{ a: 6, b: 0 }];
    expect((await call('post', `/api/admin/matches/${semi.id}/result`, { sets: flip, reason: 'correção' })).status).toBe(409);
    expect((await call('delete', `/api/admin/matches/${semi.id}/result`, { reason: 'correção' })).status).toBe(409);
    expect((await call('delete', `/api/admin/stage-categories/${sc}/knockout`)).status).toBe(409);
    // corrigir sem trocar o vencedor é permitido
    const same = semi.winnerSide === 'A' ? [{ a: 7, b: 5 }] : [{ a: 5, b: 7 }];
    expect((await call('post', `/api/admin/matches/${semi.id}/result`, { sets: same, reason: 'placar' })).status).toBe(201);
    // apagar a final libera corrigir a semi, e o novo vencedor sobe para a final
    const final = await prisma.match.findFirst({ where: { stageCategoryId: sc, nextMatchId: null } });
    expect((await call('delete', `/api/admin/matches/${final.id}/result`, { reason: 'refazer' })).status).toBe(204);
    expect((await call('post', `/api/admin/matches/${semi.id}/result`, { sets: flip, reason: 'correção' })).status).toBe(201);
    const updatedFinal = await prisma.match.findUnique({ where: { id: final.id } });
    const newWinner = flip[0].a > flip[0].b ? semi.sideA1Id : semi.sideB1Id;
    expect([updatedFinal.sideA1Id, updatedFinal.sideB1Id]).toContain(newWinner);
  });

  it('ajuste manual da colocação, reabrir homologação e ranking com as 2 melhores etapas', async () => {
    const { call, h, prisma, tokens } = ctx;
    const athletes = await h.athletes(8);
    const playStage = async () => {
      const stage = await h.stage(circuit.id, [cat.id], { format: 'GROUPS' });
      const sc = stage.categories[0].id;
      await h.pairs(sc, athletes);
      await h.confirmGroups(sc);
      await h.playAll(sc, 'GROUP');
      await call('post', `/api/admin/stage-categories/${sc}/homologate`);
      return { stage, sc };
    };
    const s1 = await playStage();
    await playStage();
    await playStage();
    const ranking = await call('get', `/api/admin/rankings?circuitId=${circuit.id}&categoryId=${cat.id}`);
    const me = ranking.body.find((r) => r.athleteId === athletes[0]);
    expect(me.stagesPlayed).toBeGreaterThanOrEqual(3);
    const mine = await prisma.athleteStagePoints.findMany({ where: { athleteId: athletes[0], circuitId: circuit.id, categoryId: cat.id } });
    const best2 = mine.map((m) => m.totalPoints).sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
    expect(me.totalPoints).toBe(best2);
    expect(await prisma.rankingHistory.count({ where: { athleteId: athletes[0], circuitId: circuit.id, categoryId: cat.id } })).toBeGreaterThanOrEqual(3);

    // ajuste manual: o último colocado da etapa 1 vira campeão
    const fs = await call('get', `/api/admin/stage-categories/${s1.sc}/final-standings`);
    const lastReg = fs.body.placements.at(-1).registration.id;
    const ov = await call('put', `/api/admin/stage-categories/${s1.sc}/placement-overrides`, { overrides: [{ registrationId: lastReg, placement: 1 }] });
    expect(ov.status).toBe(200);
    const fs2 = await call('get', `/api/admin/stage-categories/${s1.sc}/final-standings`);
    const adjusted = fs2.body.placements.find((p) => p.registration.id === lastReg);
    expect(adjusted.placement).toBe(1);
    expect(adjusted.overridden).toBe(true);
    expect(adjusted.points).toBe(105);

    // reabrir: só admin, com motivo; retira os pontos daquela etapa
    expect((await call('post', `/api/admin/stage-categories/${s1.sc}/reopen`, { reason: 'conferência' }, tokens.organizer)).status).toBe(403);
    expect((await call('post', `/api/admin/stage-categories/${s1.sc}/reopen`, {})).status).toBe(400);
    expect((await call('post', `/api/admin/stage-categories/${s1.sc}/reopen`, { reason: 'conferência' })).status).toBe(200);
    expect(await prisma.athleteStagePoints.count({ where: { stageCategoryId: s1.sc } })).toBe(0);
    expect((await prisma.stageCategory.findUnique({ where: { id: s1.sc } })).status).toBe('GROUPS_CONFIRMED');
  });

  it('tabela de pontuação: faixas sobrepostas, edição parcial e tabela em uso', async () => {
    const { call, h } = ctx;
    const over = await call('post', '/api/admin/scoring-rules', { name: 'Ruim', placements: [{ from: 1, to: 3, points: 10 }, { from: 3, to: 4, points: 5 }] });
    expect(over.status).toBe(422);
    const rule = await call('post', '/api/admin/scoring-rules', { name: 'Especial', participationPoints: 2, placements: [{ from: 1, to: 1, points: 50 }] });
    const up = await call('put', `/api/admin/scoring-rules/${rule.body.id}`, { name: 'Especial 2' });
    expect(up.body.participationPoints).toBe(2);
    expect(up.body.placements).toHaveLength(1);
    const stage = await h.stage(circuit.id, [cat.id]);
    await call('put', `/api/admin/stages/categories/${stage.categories[0].id}`, { scoringRuleId: rule.body.id });
    expect((await call('delete', `/api/admin/scoring-rules/${rule.body.id}`)).status).toBe(409);
  });

  it('exporta a categoria da etapa em Excel com 4 abas preenchidas', async () => {
    const { call, prisma } = ctx;
    const sc = await prisma.stageCategory.findFirst({ where: { status: 'HOMOLOGATED' } });
    const res = await call('get', `/api/admin/exports/stage-categories/${sc.id}`).buffer(true).parse(binary);
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Participantes', 'Grupos', 'Partidas', 'Classificação final']);
    expect(wb.getWorksheet('Classificação final').rowCount).toBeGreaterThan(1);
    const hist = await call('get', `/api/admin/exports/points-history?circuitId=${sc.id}`).buffer(true).parse(binary);
    expect(hist.status).toBe(200);
  });

  it('auditoria registra quem gerou grupos e homologou', async () => {
    const { call } = ctx;
    const logs = await call('get', '/api/admin/audit-logs?entity=StageCategory&pageSize=200');
    const actions = new Set(logs.body.items.map((l) => l.action));
    ['GENERATE_GROUPS', 'GENERATE_KNOCKOUT', 'HOMOLOGATE', 'REOPEN', 'RESET_KNOCKOUT'].forEach((a) => expect(actions.has(a)).toBe(true));
    expect(logs.body.items.every((l) => l.user?.email)).toBe(true);
  });

  it('painel: indicadores do dashboard', async () => {
    const { call } = ctx;
    const d = await call('get', '/api/admin/dashboard');
    expect(d.status).toBe(200);
    expect(d.body.athletes).toBeGreaterThan(0);
    expect(d.body.finishedMatches).toBeGreaterThan(0);
    expect(d.body.recentActivity.length).toBeGreaterThan(0);
  });
});

describe.skipIf(!integrationEnabled)('API: portal público', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(async () => ctx?.prisma.$disconnect());

  it('esconde o que está em planejamento e nunca mostra dados pessoais', async () => {
    const { call, h, request, app } = ctx;
    const cat = await h.category();
    const planning = await h.circuit([cat.id], { name: 'Secreto', status: 'PLANNING' });
    const active = await h.circuit([cat.id], { name: 'Aberto', status: 'ACTIVE' });
    const hidden = await h.stage(active.id, [cat.id], { status: 'PLANNING' });
    const circuits = await request(app).get('/api/public/circuits');
    expect(circuits.body.map((c) => c.name)).toEqual(['Aberto']);
    expect(planning.id).toBeTruthy();
    expect((await request(app).get(`/api/public/stages/${hidden.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/public/stage-categories/${hidden.categories[0].id}`)).status).toBe(404);
    const a = await call('post', '/api/admin/athletes', { fullName: 'Pessoa Privada', phone: '45999990000', email: 'p@x.com', birthDate: '1990-01-01' });
    const profile = await request(app).get(`/api/public/athletes/${a.body.id}`);
    const text = JSON.stringify(profile.body);
    expect(text).not.toMatch(/45999990000|p@x\.com|1990-01-01/);
    const list = JSON.stringify((await request(app).get('/api/public/athletes?search=privada')).body);
    expect(list).not.toMatch(/45999990000|p@x\.com/);
    expect((await request(app).get('/api/public/rankings')).status).toBe(400);
    expect((await request(app).get('/api/public/athletes/999999')).status).toBe(404);
  });

  it('o portal não aceita escrita', async () => {
    const { request, app } = ctx;
    expect((await request(app).post('/api/public/athletes').send({ fullName: 'x' })).status).toBe(404);
  });
});
