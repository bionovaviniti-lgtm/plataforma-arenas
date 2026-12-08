// Rotas restantes: identidade da arena, temporadas, categorias da etapa, partidas, ranking e portal.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { integrationEnabled, setupApp } from './helpers.js';

describe.skipIf(!integrationEnabled)('API: demais rotas', () => {
  let ctx;
  let cat;
  let circuit;
  let stage;
  let sc;
  beforeAll(async () => {
    ctx = await setupApp();
    cat = await ctx.h.category({ groupSize: 4 });
    circuit = await ctx.h.circuit([cat.id]);
    stage = await ctx.h.stage(circuit.id, [], { format: 'GROUPS_KNOCKOUT', date: '2027-03-01' });
  });
  afterAll(async () => ctx?.prisma.$disconnect());

  it('identidade da arena: cores validadas e aplicadas no portal', async () => {
    const { call, request, app, tokens } = ctx;
    expect((await call('put', '/api/admin/settings', { name: 'Arena', primaryColor: 'verde', secondaryColor: '#000000', accentColor: '#FFFFFF' })).status).toBe(400);
    expect((await call('put', '/api/admin/settings', { name: 'Arena', primaryColor: '#111111', secondaryColor: '#222222', accentColor: '#333333' }, tokens.operator)).status).toBe(403);
    const ok = await call('put', '/api/admin/settings', {
      name: 'Sand Winner', primaryColor: '#2B7769', secondaryColor: '#DC6C2B', accentColor: '#DED47E', instagram: '@arena', logoUrl: '',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.logoUrl).toBeNull();
    const pub = await request(app).get('/api/public/arena');
    expect(pub.body).toMatchObject({ name: 'Sand Winner', primaryColor: '#2B7769', instagram: '@arena' });
  });

  it('temporadas', async () => {
    const { call } = ctx;
    const s = await call('post', '/api/admin/seasons', { name: '2027', year: 2027 });
    expect(s.status).toBe(201);
    expect((await call('post', '/api/admin/seasons', { name: '2027', year: 2027 })).status).toBe(409);
    expect((await call('post', '/api/admin/seasons', { name: 'X', year: 1800 })).status).toBe(400);
    const up = await call('put', `/api/admin/seasons/${s.body.id}`, { startDate: '2027-01-01' });
    expect(up.body.year).toBe(2027);
    const list = await call('get', '/api/admin/seasons');
    expect(list.body[0]._count.circuits).toBe(0);
    const c = await call('put', `/api/admin/circuits/${circuit.id}`, { seasonId: s.body.id });
    expect(c.body.season.name).toBe('2027');
    expect((await call('get', `/api/admin/circuits?seasonId=${s.body.id}`)).body).toHaveLength(1);
  });

  it('categorias dentro da etapa: adicionar, ajustar regras e remover', async () => {
    const { call } = ctx;
    const add = await call('post', `/api/admin/stages/${stage.id}/categories`, { categoryId: cat.id });
    expect(add.status).toBe(201);
    sc = add.body.id;
    expect(add.body.groupSize).toBe(4);
    expect((await call('post', `/api/admin/stages/${stage.id}/categories`, { categoryId: cat.id })).status).toBe(409);
    const rules = await call('put', `/api/admin/stages/categories/${sc}`, { groupSize: 5, maxGroupSize: 5, qualifiersPerGroup: 1 });
    expect(rules.body).toMatchObject({ groupSize: 5, qualifiersPerGroup: 1 });
    expect((await call('put', `/api/admin/stages/categories/${sc}`, { groupSize: 6 })).status).toBe(400);
    const got = await call('get', `/api/admin/stages/categories/${sc}`);
    expect(got.body.category.id).toBe(cat.id);
    expect((await call('get', '/api/admin/stages/categories/99999')).status).toBe(404);
    // trocar o tipo com inscritos é recusado
    const ids = await ctx.h.athletes(10);
    await ctx.h.pairs(sc, ids);
    expect((await call('put', `/api/admin/stages/categories/${sc}`, { participantType: 'ROTATING' })).status).toBe(409);
    expect((await call('delete', `/api/admin/stages/categories/${sc}`)).status).toBe(409);
    const regs = await call('get', `/api/admin/stages/categories/${sc}/registrations`);
    expect(regs.body).toHaveLength(5);
  });

  it('grupos confirmados travam formato e tamanho', async () => {
    const { call, h } = ctx;
    await h.confirmGroups(sc);
    expect((await call('put', `/api/admin/stages/categories/${sc}`, { groupSize: 4 })).status).toBe(409);
    expect((await call('put', `/api/admin/stages/${stage.id}`, { format: 'GROUPS' })).status).toBe(409);
    const board = await call('get', `/api/admin/stage-categories/${sc}/board`);
    expect(board.body.groups).toHaveLength(1);
    expect(board.body.matches).toHaveLength(10);
  });

  it('lista de partidas pendentes, horário e quadra', async () => {
    const { call, tokens } = ctx;
    const pending = await call('get', `/api/admin/matches?stageId=${stage.id}&status=pending`, undefined, tokens.operator);
    expect(pending.status).toBe(200);
    expect(pending.body).toHaveLength(10);
    expect(pending.body[0].ready).toBe(true);
    const m = pending.body[0];
    const sched = await call('put', `/api/admin/matches/${m.id}/schedule`, { court: 'Quadra 1', scheduledAt: '2027-03-01T10:30:00-03:00', status: 'IN_PROGRESS' }, tokens.operator);
    expect(sched.status).toBe(200);
    expect(sched.body.court).toBe('Quadra 1');
    expect(sched.body.status).toBe('IN_PROGRESS');
    await call('post', `/api/admin/matches/${m.id}/result`, { sets: [{ a: 6, b: 2 }] }, tokens.operator);
    // agendar de novo não "desfinaliza" a partida
    const again = await call('put', `/api/admin/matches/${m.id}/schedule`, { status: 'SCHEDULED' });
    expect(again.body.status).toBe('FINISHED');
    const finished = await call('get', `/api/admin/matches?stageCategoryId=${sc}&status=FINISHED`);
    expect(finished.body).toHaveLength(1);
    expect(finished.body[0].result.sets).toEqual([{ a: 6, b: 2 }]);
    expect((await call('put', '/api/admin/matches/99999/schedule', { court: '1' })).status).toBe(404);
    expect((await call('post', '/api/admin/matches/99999/result', { sets: [{ a: 6, b: 0 }] })).status).toBe(404);
  });

  it('melhor de 3 sets e placar com set desempatado', async () => {
    const { call, prisma } = ctx;
    const m = await prisma.match.findFirst({ where: { stageCategoryId: sc, status: 'SCHEDULED' } });
    // categoria em set único recusa 3 sets; com melhor de 3 e super tie-break até 10 é aceito
    expect((await call('post', `/api/admin/matches/${m.id}/result`, { sets: [{ a: 6, b: 4 }, { a: 3, b: 6 }, { a: 10, b: 7 }] })).status).toBe(422);
    await call('put', `/api/admin/stages/categories/${sc}`, { scoreFormat: { unit: 'GAMES', setsToWin: 2, target: 6, lastSetTarget: 10, winBy: 2 } });
    const r = await call('post', `/api/admin/matches/${m.id}/result`, { sets: [{ a: 6, b: 4 }, { a: 3, b: 6 }, { a: 10, b: 7 }] });
    await call('put', `/api/admin/stages/categories/${sc}`, { scoreFormat: { unit: 'GAMES', setsToWin: 1, target: 6, winBy: 1 } });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ setsA: 2, setsB: 1, gamesA: 19, gamesB: 17, winnerSide: 'A' });
    const st = await prisma.groupStanding.findUnique({ where: { registrationId: m.sideA1Id } });
    expect(st).toMatchObject({ setsWon: 2, setsLost: 1, gamesWon: 19, gamesLost: 17 });
  });

  it('termina a etapa, homologa e publica no portal com classificação final', async () => {
    const { call, h, request, app } = ctx;
    await h.playAll(sc, 'GROUP');
    // 1 grupo com 1 classificado não forma mata-mata: erro claro e nada gravado
    const one = await call('post', `/api/admin/stage-categories/${sc}/knockout/confirm`);
    expect(one.status).toBe(422);
    expect(one.body.error.message).toMatch(/pelo menos 2 classificados/);
    expect((await ctx.prisma.stageCategory.findUnique({ where: { id: sc } })).status).toBe('GROUPS_CONFIRMED');
    expect(await ctx.prisma.match.count({ where: { stageCategoryId: sc, phase: 'KNOCKOUT' } })).toBe(0);
    await call('put', `/api/admin/stages/categories/${sc}`, { qualifiersPerGroup: 4 });
    expect((await call('post', `/api/admin/stage-categories/${sc}/knockout/confirm`)).status).toBe(201);
    await h.playAll(sc, 'KNOCKOUT');
    await call('post', `/api/admin/stage-categories/${sc}/homologate`);
    const pub = await request(app).get(`/api/public/stage-categories/${sc}`);
    expect(pub.status).toBe(200);
    expect(pub.body.finalStandings[0].placement).toBe(1);
    expect(pub.body.groups[0].standings).toHaveLength(5);
    const stages = await request(app).get(`/api/public/circuits/${circuit.id}/stages`);
    expect(stages.body).toHaveLength(1);
    const st = await request(app).get(`/api/public/stages/${stage.id}`);
    expect(st.body.categories).toHaveLength(1);
    const results = await request(app).get(`/api/public/results?stageId=${stage.id}&take=5`);
    expect(results.body).toHaveLength(5);
    const home = await request(app).get('/api/public/home');
    expect(home.body.highlights[0].top.length).toBeGreaterThan(0);
    expect(home.body.recentStages).toHaveLength(1);
    const rk = await request(app).get(`/api/public/rankings?circuitId=${circuit.id}&categoryId=${cat.id}`);
    expect(rk.body[0].stages[0].placement).toBe(1);
  });

  it('perfil público do atleta: resultados, vitórias e evolução', async () => {
    const { request, app, prisma } = ctx;
    const champion = await prisma.athleteStagePoints.findFirst({ where: { placement: 1 } });
    const p = await request(app).get(`/api/public/athletes/${champion.athleteId}`);
    expect(p.body.stageResults[0].placement).toBe(1);
    expect(p.body.rankingEvolution[0].position).toBe(1);
    expect(p.body.record.wins).toBe(p.body.matches.filter((m) => m.won).length);
    expect(p.body.rankings[0].position).toBe(1);
  });

  it('recalcular ranking manualmente dá o mesmo resultado', async () => {
    const { call } = ctx;
    const before = await call('get', `/api/admin/rankings?circuitId=${circuit.id}&categoryId=${cat.id}`);
    const r = await call('post', '/api/admin/rankings/recompute', { circuitId: circuit.id, categoryId: cat.id });
    expect(r.body.athletes).toBe(10);
    const after = await call('get', `/api/admin/rankings?circuitId=${circuit.id}&categoryId=${cat.id}`);
    expect(after.body.map((x) => [x.athleteId, x.position, x.totalPoints])).toEqual(before.body.map((x) => [x.athleteId, x.position, x.totalPoints]));
    expect((await call('get', '/api/admin/rankings?circuitId=abc&categoryId=1')).status).toBe(400);
  });

  it('exclusões permitidas quando não há histórico', async () => {
    const { call, h } = ctx;
    const c2 = await h.category();
    const circ = await h.circuit([c2.id]);
    const st = await h.stage(circ.id, [c2.id]);
    expect((await call('delete', `/api/admin/stages/categories/${st.categories[0].id}`)).status).toBe(204);
    expect((await call('delete', `/api/admin/stages/${st.id}`)).status).toBe(204);
    expect((await call('put', `/api/admin/circuits/${circ.id}`, { categoryIds: [] })).status).toBe(200);
    expect((await call('delete', `/api/admin/circuits/${circ.id}`)).status).toBe(204);
    expect((await call('delete', `/api/admin/categories/${c2.id}`)).status).toBe(204);
    expect((await call('get', `/api/admin/categories/${c2.id}`)).status).toBe(404);
    const reg = (await call('get', '/api/admin/stages')).body;
    expect(Array.isArray(reg)).toBe(true);
  });
});
