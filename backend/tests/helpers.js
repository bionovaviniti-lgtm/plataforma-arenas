// Utilitários para os testes de integração (banco de teste real).
export const TEST_URL = process.env.TEST_DATABASE_URL;
export const integrationEnabled = Boolean(TEST_URL && /_test(\?|$)/.test(TEST_URL));

export async function setupApp() {
  process.env.DATABASE_URL = TEST_URL;
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
  process.env.NODE_ENV = 'test';
  const request = (await import('supertest')).default;
  const { prisma } = await import('../src/lib/prisma.js');
  const { createApp } = await import('../src/app.js');
  const express = (await import('express')).default;
  // nos testes, toda requisição sem X-Arena vai para a arena principal de teste
  const app = express();
  app.use((req, _res, next) => {
    if (!req.headers['x-arena'] && !req.headers['x-no-arena']) req.headers['x-arena'] = 'arena-teste';
    next();
  });
  app.use(createApp());

  const tables = await prisma.$queryRawUnsafe(
    "SELECT tablename::text AS tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'"
  );
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(',')} RESTART IDENTITY CASCADE`);

  const bcrypt = (await import('bcryptjs')).default;
  const hash = await bcrypt.hash('senha-segura-1', 4);
  const allSports = ['BEACH_TENNIS', 'BEACH_VOLLEYBALL', 'FOOTVOLLEY'];
  const arena = await prisma.arena.create({ data: { slug: 'arena-teste', name: 'Arena Teste', status: 'ACTIVE', sports: allSports } });
  const other = await prisma.arena.create({ data: { slug: 'outra-arena', name: 'Outra Arena', status: 'ACTIVE', sports: allSports } });
  await prisma.adminUser.createMany({
    data: [
      { name: 'Dono da plataforma', email: 'super@test.local', passwordHash: hash, role: 'SUPERADMIN' },
      { arenaId: arena.id, name: 'Admin', email: 'admin@test.local', passwordHash: hash, role: 'ADMIN' },
      { arenaId: arena.id, name: 'Organizador', email: 'org@test.local', passwordHash: hash, role: 'ORGANIZER' },
      { arenaId: arena.id, name: 'Operador', email: 'op@test.local', passwordHash: hash, role: 'RESULTS_OPERATOR' },
      { arenaId: arena.id, name: 'Atendente', email: 'att@test.local', passwordHash: hash, role: 'ATTENDANT' },
      { arenaId: other.id, name: 'Admin da outra', email: 'admin@outra.local', passwordHash: hash, role: 'ADMIN' },
    ],
  });
  const login = async (email, slug = 'arena-teste') =>
    (await request(app).post('/api/auth/login').set('X-Arena', slug).send({ email, password: 'senha-segura-1' })).body.token;
  const tokens = {
    admin: await login('admin@test.local'),
    organizer: await login('org@test.local'),
    operator: await login('op@test.local'),
    attendant: await login('att@test.local'),
    otherAdmin: await login('admin@outra.local', 'outra-arena'),
    super: (await request(app).post('/api/auth/login').set('X-No-Arena', '1').send({ email: 'super@test.local', password: 'senha-segura-1' })).body.token,
  };

  const call = (method, url, body, token = tokens.admin, slug) => {
    let r = request(app)[method](url);
    if (slug) r = r.set('X-Arena', slug);
    if (token) r = r.set('Authorization', `Bearer ${token}`);
    if (body !== undefined) r = r.send(body);
    return r;
  };

  // Atalhos para montar cenários
  const h = {
    async category(data = {}) {
      const r = await call('post', '/api/admin/categories', { name: `Cat ${Math.random().toString(36).slice(2, 8)}`, ...data });
      if (r.status !== 201) throw new Error(JSON.stringify(r.body));
      return r.body;
    },
    async circuit(categoryIds, data = {}) {
      const r = await call('post', '/api/admin/circuits', { name: 'Circuito', status: 'ACTIVE', categoryIds, ...data });
      if (r.status !== 201) throw new Error(JSON.stringify(r.body));
      return r.body;
    },
    async athletes(n, prefix = 'Atleta') {
      const tag = Math.random().toString(36).slice(2, 6);
      const r = await call('post', '/api/admin/athletes/bulk', { names: Array.from({ length: n }, (_, i) => `${prefix} ${tag} ${i + 1}`) });
      if (r.status !== 201) throw new Error(JSON.stringify(r.body));
      return r.body.created.map((a) => a.id);
    },
    async stage(circuitId, categoryIds, data = {}) {
      const r = await call('post', '/api/admin/stages', { circuitId, name: 'Etapa', status: 'IN_PROGRESS', categoryIds, ...data });
      if (r.status !== 201) throw new Error(JSON.stringify(r.body));
      return r.body;
    },
    async pairs(scId, athleteIds) {
      const regs = [];
      for (let i = 0; i + 1 < athleteIds.length; i += 2) {
        const r = await call('post', `/api/admin/stages/categories/${scId}/registrations`, { athlete1Id: athleteIds[i], athlete2Id: athleteIds[i + 1] });
        if (r.status !== 201) throw new Error(JSON.stringify(r.body));
        regs.push(r.body);
      }
      return regs;
    },
    async singles(scId, athleteIds) {
      const regs = [];
      for (const id of athleteIds) {
        const r = await call('post', `/api/admin/stages/categories/${scId}/registrations`, { athlete1Id: id });
        if (r.status !== 201) throw new Error(JSON.stringify(r.body));
        regs.push(r.body);
      }
      return regs;
    },
    async confirmGroups(scId, body = { mode: 'RANDOM', seed: 1 }) {
      const preview = await call('post', `/api/admin/stage-categories/${scId}/groups/preview`, body);
      if (preview.status !== 200) throw new Error(JSON.stringify(preview.body));
      const groups = preview.body.groups.map((g) => g.participants.map((p) => p.id));
      const r = await call('post', `/api/admin/stage-categories/${scId}/groups/confirm`, { groups });
      if (r.status !== 201) throw new Error(JSON.stringify(r.body));
      return { preview: preview.body, groups };
    },
    // joga todas as partidas prontas de uma fase; "decide" escolhe o placar
    async playAll(scId, phase, decide = () => [{ a: 6, b: 3 }]) {
      for (let pass = 0; pass < 8; pass++) {
        const ready = await prisma.match.findMany({
          where: { stageCategoryId: scId, phase, isBye: false, status: 'SCHEDULED', sideA1Id: { not: null }, sideB1Id: { not: null } },
          orderBy: { order: 'asc' },
        });
        if (!ready.length) return;
        for (const m of ready) {
          const r = await call('post', `/api/admin/matches/${m.id}/result`, { sets: decide(m) });
          if (r.status !== 201) throw new Error(JSON.stringify(r.body));
        }
      }
    },
  };

  return { app, request, prisma, tokens, call, h, arena, other };
}
