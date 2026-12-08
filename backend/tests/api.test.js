// Testes de integração da API. Precisam de um banco PostgreSQL de TESTE já migrado,
// informado em TEST_DATABASE_URL (o nome do banco deve terminar em _test). Ex.:
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/sandwinner_test npm test
import { describe, it, expect, beforeAll, afterAll } from 'vitest';

import { integrationEnabled as enabled, setupApp } from './helpers.js';

describe.skipIf(!enabled)('API', () => {
  let request;
  let app;
  let prisma;
  let token;
  let operatorToken;
  const ids = {};

  const api = (method, url, body, tk = token) => {
    let r = request(app)[method](url).set('Authorization', `Bearer ${tk}`);
    if (body) r = r.send(body);
    return r;
  };

  beforeAll(async () => {
    const ctx = await setupApp();
    ({ request, app, prisma } = ctx);
    token = ctx.tokens.admin;
    operatorToken = ctx.tokens.operator;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('bloqueia a área administrativa sem login e com senha errada', async () => {
    expect((await request(app).get('/api/admin/athletes')).status).toBe(401);
    const bad = await request(app).post('/api/auth/login').send({ email: 'admin@test.local', password: 'errada' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.message).toMatch(/incorretos/);
  });

  it('faz login e devolve o perfil', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'admin@test.local', password: 'senha-segura-1' });
    expect(res.status).toBe(200);
    token = res.body.token;
    const op = await request(app).post('/api/auth/login').send({ email: 'op@test.local', password: 'senha-segura-1' });
    operatorToken = op.body.token;
    const me = await api('get', '/api/auth/me');
    expect(me.body.user.role).toBe('ADMIN');
  });

  it('cria categoria, circuito, atletas e etapa', async () => {
    const cat = await api('post', '/api/admin/categories', { name: 'Masculino B', groupSize: 4 });
    expect(cat.status).toBe(201);
    ids.category = cat.body.id;
    const circuit = await api('post', '/api/admin/circuits', { name: 'Circuito Teste', status: 'ACTIVE', categoryIds: [ids.category] });
    expect(circuit.status).toBe(201);
    ids.circuit = circuit.body.id;
    const bulk = await api('post', '/api/admin/athletes/bulk', {
      names: Array.from({ length: 16 }, (_, i) => `Jogador ${i + 1}`),
      categoryIds: [ids.category],
    });
    expect(bulk.status).toBe(201);
    expect(bulk.body.created).toHaveLength(16);
    ids.athletes = bulk.body.created.map((a) => a.id);
    const stage = await api('post', '/api/admin/stages', {
      circuitId: ids.circuit, name: 'Etapa Teste', format: 'GROUPS_KNOCKOUT', status: 'IN_PROGRESS', categoryIds: [ids.category],
    });
    expect(stage.status).toBe(201);
    ids.stage = stage.body.id;
    ids.sc = stage.body.categories[0].id;
  });

  it('operador de resultados não pode cadastrar atletas', async () => {
    const res = await api('post', '/api/admin/athletes', { fullName: 'Não Pode' }, operatorToken);
    expect(res.status).toBe(403);
  });

  it('lança duplas e impede atleta repetido', async () => {
    for (let i = 0; i < 16; i += 2) {
      const r = await api('post', `/api/admin/stages/categories/${ids.sc}/registrations`, {
        athlete1Id: ids.athletes[i], athlete2Id: ids.athletes[i + 1],
      });
      expect(r.status).toBe(201);
    }
    const dup = await api('post', `/api/admin/stages/categories/${ids.sc}/registrations`, {
      athlete1Id: ids.athletes[0], athlete2Id: ids.athletes[5],
    });
    expect(dup.status).toBe(409);
  });

  it('prévia, confirmação única dos grupos e partidas todos contra todos', async () => {
    const preview = await api('post', `/api/admin/stage-categories/${ids.sc}/groups/preview`, { mode: 'RANDOM', seed: 1 });
    expect(preview.status).toBe(200);
    expect(preview.body.sizes).toEqual([4, 4]);
    // nada é gravado na prévia
    expect(await prisma.group.count()).toBe(0);
    // o administrador move um participante entre grupos antes de confirmar
    const groups = preview.body.groups.map((g) => g.participants.map((p) => p.id));
    const moved = groups[0].pop();
    groups[1].push(moved);
    const bad = await api('post', `/api/admin/stage-categories/${ids.sc}/groups/confirm`, { groups: [[1, 2], [3, 4]] });
    expect(bad.status).toBe(422);
    const ok = await api('post', `/api/admin/stage-categories/${ids.sc}/groups/confirm`, { groups });
    expect(ok.status).toBe(201);
    expect(ok.body.matches).toBe(3 + 10); // grupo de 3 e grupo de 5
    const again = await api('post', `/api/admin/stage-categories/${ids.sc}/groups/confirm`, { groups });
    expect(again.status).toBe(409);
    expect(await prisma.match.count({ where: { stageCategoryId: ids.sc } })).toBe(13);
  });

  it('lança resultado, exige motivo na correção e guarda o histórico', async () => {
    const board = await api('get', `/api/admin/stage-categories/${ids.sc}/board`);
    const match = board.body.matches[0];
    const r1 = await api('post', `/api/admin/matches/${match.id}/result`, { sets: [{ a: 6, b: 2 }] }, operatorToken);
    expect(r1.status).toBe(201);
    const noReason = await api('post', `/api/admin/matches/${match.id}/result`, { sets: [{ a: 2, b: 6 }] });
    expect(noReason.status).toBe(400);
    const fix = await api('post', `/api/admin/matches/${match.id}/result`, { sets: [{ a: 2, b: 6 }], reason: 'Placar invertido' });
    expect(fix.status).toBe(201);
    const history = await api('get', `/api/admin/matches/${match.id}/history`);
    expect(history.body).toHaveLength(2);
    expect(history.body.filter((h) => h.current)).toHaveLength(1);
    const board2 = await api('get', `/api/admin/stage-categories/${ids.sc}/board`);
    const winner = board2.body.groups.flatMap((g) => g.standings).find((s) => s.registration.id === match.sideB[0].id);
    expect(winner.wins).toBe(1);
    const empate = await api('post', `/api/admin/matches/${board.body.matches[1].id}/result`, { sets: [{ a: 6, b: 6 }] });
    expect(empate.status).toBe(422);
  });

  it('não gera mata-mata com jogos pendentes; depois gera, joga e homologa', async () => {
    const early = await api('get', `/api/admin/stage-categories/${ids.sc}/knockout/preview`);
    expect(early.status).toBe(409);
    const pending = await prisma.match.findMany({ where: { stageCategoryId: ids.sc, status: 'SCHEDULED' } });
    for (const m of pending) await api('post', `/api/admin/matches/${m.id}/result`, { sets: [{ a: 6, b: 4 }] });
    const ko = await api('post', `/api/admin/stage-categories/${ids.sc}/knockout/confirm`);
    expect(ko.status).toBe(201);
    for (let i = 0; i < 3; i++) {
      const ready = await prisma.match.findMany({
        where: { stageCategoryId: ids.sc, phase: 'KNOCKOUT', status: 'SCHEDULED', sideA1Id: { not: null }, sideB1Id: { not: null } },
      });
      for (const m of ready) await api('post', `/api/admin/matches/${m.id}/result`, { sets: [{ a: 6, b: 3 }] });
    }
    const final = await api('get', `/api/admin/stage-categories/${ids.sc}/final-standings`);
    expect(final.body.ready).toBe(true);
    expect(final.body.placements[0].placement).toBe(1);
    const hom = await api('post', `/api/admin/stage-categories/${ids.sc}/homologate`);
    expect(hom.status).toBe(200);
    const ranking = await api('get', `/api/admin/rankings?circuitId=${ids.circuit}&categoryId=${ids.category}`);
    expect(ranking.body).toHaveLength(16);
    expect(ranking.body[0].totalPoints).toBe(100);
  });

  it('mudar a tabela de pontuação não altera pontos já homologados', async () => {
    const rule = await api('post', '/api/admin/scoring-rules', {
      name: 'Nova tabela', isDefault: true, placements: [{ from: 1, to: 1, points: 999 }],
    });
    expect(rule.status).toBe(201);
    const ranking = await api('get', `/api/admin/rankings?circuitId=${ids.circuit}&categoryId=${ids.category}`);
    expect(ranking.body[0].totalPoints).toBe(100);
  });

  it('corrigir resultado depois da homologação recalcula o ranking com a tabela original', async () => {
    const final = await prisma.match.findFirst({ where: { stageCategoryId: ids.sc, phase: 'KNOCKOUT', nextMatchId: null } });
    const flip = final.winnerSide === 'A' ? [{ a: 3, b: 6 }] : [{ a: 6, b: 3 }];
    const res = await api('post', `/api/admin/matches/${final.id}/result`, { sets: flip, reason: 'Súmula conferida' });
    expect(res.status).toBe(201);
    const ranking = await api('get', `/api/admin/rankings?circuitId=${ids.circuit}&categoryId=${ids.category}`);
    expect(ranking.body[0].totalPoints).toBe(100); // continua a tabela original (não 999)
    const newChampions = ranking.body.filter((r) => r.position === 1).map((r) => r.athleteId);
    const winnerReg = await prisma.registration.findUnique({
      where: { id: final.winnerSide === 'A' ? final.sideB1Id : final.sideA1Id },
      include: { pair: true },
    });
    expect(newChampions.sort()).toEqual([winnerReg.pair.athlete1Id, winnerReg.pair.athlete2Id].sort());
  });

  it('portal público mostra ranking e perfil sem dados pessoais', async () => {
    const home = await request(app).get('/api/public/home');
    expect(home.status).toBe(200);
    const ranking = await request(app).get(`/api/public/rankings?circuitId=${ids.circuit}&categoryId=${ids.category}`);
    expect(ranking.status).toBe(200);
    const profile = await request(app).get(`/api/public/athletes/${ids.athletes[0]}`);
    expect(profile.status).toBe(200);
    expect(profile.body.athlete.phone).toBeUndefined();
    expect(profile.body.athlete.email).toBeUndefined();
    expect(profile.body.matches.length).toBeGreaterThan(0);
    expect(profile.body.stageResults).toHaveLength(1);
  });

  it('exporta o ranking em Excel', async () => {
    const res = await api('get', `/api/admin/exports/ranking?circuitId=${ids.circuit}&categoryId=${ids.category}`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/spreadsheetml/);
    expect(res.body.subarray(0, 2).toString()).toBe('PK');
  });

  it('registra a auditoria', async () => {
    const logs = await api('get', '/api/admin/audit-logs?entity=Match');
    expect(logs.body.items.some((l) => l.action === 'RESULT_CORRECTED')).toBe(true);
  });
});
