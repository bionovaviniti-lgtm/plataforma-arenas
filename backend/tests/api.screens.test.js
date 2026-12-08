// Toda tela dos painéis carrega sem erro de servidor (regressão: GET /scoring-rules dava 500)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { integrationEnabled, setupApp } from './helpers.js';

describe.skipIf(!integrationEnabled)('API: listas usadas pelas telas', () => {
  let ctx;
  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(async () => ctx?.prisma.$disconnect());

  it('painel da arena: todas as listas respondem 200', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const paths = [
      '/api/auth/me', '/api/admin/dashboard', '/api/admin/users', '/api/admin/settings', '/api/admin/audit-logs',
      '/api/admin/seasons', '/api/admin/circuits', '/api/admin/categories', '/api/admin/athletes', '/api/admin/stages',
      '/api/admin/scoring-rules', '/api/admin/courts', `/api/admin/agenda?date=${today}`, `/api/admin/bookings?from=${today}&to=${today}`,
      `/api/admin/blocks?from=${today}&to=${today}`, '/api/admin/menu/categories', '/api/admin/menu/orders',
      '/api/admin/finance/summary', '/api/admin/finance/categories', '/api/admin/waitlist', '/api/admin/partners',
    ];
    for (const p of paths) {
      const res = await ctx.call('get', p);
      expect(res.status, p).toBe(200);
    }
  });

  it('portal e plataforma: listas respondem 200', async () => {
    const { request, app, tokens } = ctx;
    const today = new Date().toISOString().slice(0, 10);
    for (const p of ['/api/public/arena', '/api/public/home', '/api/public/circuits', '/api/public/athletes', '/api/public/results',
      '/api/public/bookings/courts', `/api/public/bookings/availability?date=${today}`, '/api/public/menu',
      '/api/public/partners', '/api/public/partners/meta']) {
      expect((await request(app).get(p)).status, p).toBe(200);
    }
    for (const p of ['/api/platform/dashboard', '/api/platform/arenas', '/api/platform/audit-logs']) {
      const res = await request(app).get(p).set('X-No-Arena', '1').set('Authorization', `Bearer ${tokens.super}`);
      expect(res.status, p).toBe(200);
    }
  });
});
