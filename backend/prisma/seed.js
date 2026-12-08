// Dados de demonstração — SOMENTE para desenvolvimento e testes.
// Todos os atletas são fictícios e identificados como "Atleta Demo".
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma.js';
import { forArena } from '../src/lib/tenant.js';
import { createRng } from '../src/domain/random.js';
import { DEFAULT_PLACEMENTS } from '../src/domain/scoring.js';
import * as T from '../src/services/tournament.js';
import { zonedToUtc, utcToZoned, addDays } from '../src/domain/time.js';
import { shortCode } from '../src/domain/booking.js';
import { financeSummary } from '../src/modules/finance.js';

if (process.env.NODE_ENV === 'production') {
  console.error('O seed de demonstração não roda em produção.');
  process.exit(1);
}

const rng = createRng(2027);
const randomScore = () => {
  const loser = Math.floor(rng() * 5); // 0..4
  return rng() < 0.5 ? { a: 6, b: loser } : { a: loser, b: 6 };
};

async function playAll(req, stageCategoryId, phase, limit = Infinity) {
  let played = 0;
  for (;;) {
    const match = await req.db.match.findFirst({
      where: {
        stageCategoryId, phase, isBye: false, status: 'SCHEDULED',
        sideA1Id: { not: null }, sideB1Id: { not: null },
      },
      orderBy: { order: 'asc' },
    });
    if (!match || played >= limit) return played;
    await T.saveResult(req, match.id, { sets: [randomScore()] });
    played++;
  }
}

async function main() {
  const existing = await prisma.adminUser.count();
  if (existing > 0) {
    console.log('O banco já tem dados. Para recriar: npx prisma migrate reset (apaga tudo) e rode o seed novamente.');
    return;
  }
  const password = process.env.SEED_ADMIN_PASSWORD || 'admin12345';
  const hash = await bcrypt.hash(password, 12);
  await prisma.adminUser.create({
    data: { name: 'Dono da plataforma', email: 'master@plataforma.local', passwordHash: hash, role: 'SUPERADMIN' },
  });

  const sand = await prisma.arena.create({
    data: {
      slug: 'sandwinner', name: 'Sand Winner', primaryColor: '#2B7769', secondaryColor: '#DC6C2B', accentColor: '#DED47E',
      city: 'Cascavel - PR', status: 'ACTIVE', plan: 'Completo', monthlyPriceCents: 7990,
      nextDueDate: new Date(Date.now() + 20 * 86400000), sports: ['BEACH_TENNIS', 'BEACH_VOLLEYBALL', 'FOOTVOLLEY'],
    },
  });
  const demo2 = await prisma.arena.create({
    data: {
      slug: 'arena-demo', name: 'Arena Demo', primaryColor: '#1F4E79', secondaryColor: '#F2A541', accentColor: '#F7E1A1',
      status: 'TRIAL', plan: 'Teste', sports: ['FOOTVOLLEY', 'BEACH_VOLLEYBALL'],
    },
  });
  const admin = await prisma.adminUser.create({
    data: { arenaId: sand.id, name: 'Administrador', email: 'admin@arena.local', passwordHash: hash, role: 'ADMIN' },
  });
  await prisma.adminUser.createMany({
    data: [
      { arenaId: sand.id, name: 'Operador de resultados', email: 'resultados@arena.local', passwordHash: hash, role: 'RESULTS_OPERATOR' },
      { arenaId: sand.id, name: 'Atendimento', email: 'atendimento@arena.local', passwordHash: hash, role: 'ATTENDANT' },
      { arenaId: demo2.id, name: 'Admin Demo', email: 'admin@arenademo.local', passwordHash: hash, role: 'ADMIN' },
    ],
  });
  const db = forArena(sand.id);
  const req = { user: { id: admin.id }, ip: 'seed', db, arenaId: sand.id };
  
  await db.scoringRule.create({
    data: { name: 'Tabela padrão', isDefault: true, placements: DEFAULT_PLACEMENTS, participationPoints: 5, minMatchesPlayed: 1 },
  });

  const season = await db.season.create({ data: { name: '2027', year: 2027 } });
  const [masc, fem, rot] = await Promise.all([
    db.category.create({ data: { name: 'Masculino B', modality: 'MALE', participantType: 'FIXED_PAIR', groupSize: 4 } }),
    db.category.create({ data: { name: 'Feminino A', modality: 'FEMALE', participantType: 'FIXED_PAIR', groupSize: 4 } }),
    db.category.create({
      data: { name: 'Mista Rotativa', modality: 'MIXED', participantType: 'ROTATING', groupSize: 4, minGroupSize: 4, maxGroupSize: 5 },
    }),
  ]);
  const circuit = await db.circuit.create({
    data: {
      name: 'Circuito Demo 2027', seasonId: season.id, period: 'ANNUAL', status: 'ACTIVE',
      startDate: new Date('2027-01-01'), endDate: new Date('2027-12-31'),
      rankingConfig: { countBestStages: null, minStagesForRanking: 0 },
      categories: { create: [{ categoryId: masc.id }, { categoryId: fem.id }, { categoryId: rot.id }] },
    },
  });

  const athletes = [];
  for (let i = 1; i <= 40; i++) {
    const categoryId = i <= 24 ? masc.id : fem.id;
    athletes.push(
      await db.athlete.create({
        data: {
          fullName: `Atleta Demo ${String(i).padStart(2, '0')}`,
          categories: { create: [{ categoryId }, ...(i % 3 === 0 ? [{ categoryId: rot.id }] : [])] },
        },
      })
    );
  }
  const male = athletes.slice(0, 24);
  const female = athletes.slice(24);

  // ---- Etapa 1: finalizada e homologada ----
  const stage1 = await db.stage.create({
    data: { circuitId: circuit.id, name: 'Etapa 1', date: new Date('2027-02-20'), location: 'Quadras centrais', format: 'GROUPS_KNOCKOUT', status: 'FINISHED' },
  });
  const sc1 = await db.stageCategory.create({
    data: {
      stageId: stage1.id, categoryId: masc.id, participantType: 'FIXED_PAIR', groupSize: 4, minGroupSize: 3, maxGroupSize: 5,
      qualifiersPerGroup: 2, tiebreakers: masc.tiebreakers, standingPoints: masc.standingPoints, scoreFormat: masc.scoreFormat,
    },
  });
  for (let i = 0; i < 24; i += 2) {
    const [a, b] = [male[i].id, male[i + 1].id];
    const pair = await db.pair.create({ data: { athlete1Id: Math.min(a, b), athlete2Id: Math.max(a, b) } });
    await db.registration.create({ data: { stageCategoryId: sc1.id, pairId: pair.id } });
  }
  const preview = await T.previewGroups(db, sc1.id, { mode: 'RANDOM', seed: 11 });
  await T.confirmGroups(req, sc1.id, preview.groups.map((g) => g.participants.map((p) => p.id)));
  await playAll(req, sc1.id, 'GROUP');
  await T.confirmKnockout(req, sc1.id);
  await playAll(req, sc1.id, 'KNOCKOUT');
  await T.homologate(req, sc1.id);

  // ---- Etapa 2: em andamento (grupos com resultados parciais) ----
  const stage2 = await db.stage.create({
    data: { circuitId: circuit.id, name: 'Etapa 2', date: new Date('2027-04-17'), location: 'Quadras centrais', format: 'GROUPS_KNOCKOUT', status: 'IN_PROGRESS' },
  });
  const sc2 = await db.stageCategory.create({
    data: {
      stageId: stage2.id, categoryId: masc.id, participantType: 'FIXED_PAIR', groupSize: 4, minGroupSize: 3, maxGroupSize: 5,
      qualifiersPerGroup: 2, tiebreakers: masc.tiebreakers, standingPoints: masc.standingPoints, scoreFormat: masc.scoreFormat,
    },
  });
  for (let i = 0; i < 24; i += 2) {
    const [a, b] = [male[(i + 1) % 24].id, male[(i + 2) % 24].id];
    const pair = await db.pair.upsert({
      where: { athlete1Id_athlete2Id: { athlete1Id: Math.min(a, b), athlete2Id: Math.max(a, b) } },
      update: {},
      create: { athlete1Id: Math.min(a, b), athlete2Id: Math.max(a, b) },
    });
    await db.registration.create({ data: { stageCategoryId: sc2.id, pairId: pair.id } });
  }
  const preview2 = await T.previewGroups(db, sc2.id, { mode: 'SEEDED', seed: 5 });
  await T.confirmGroups(req, sc2.id, preview2.groups.map((g) => g.participants.map((p) => p.id)));
  await playAll(req, sc2.id, 'GROUP', 10);

  const sc2f = await db.stageCategory.create({
    data: {
      stageId: stage2.id, categoryId: fem.id, participantType: 'FIXED_PAIR', groupSize: 4, minGroupSize: 3, maxGroupSize: 5,
      qualifiersPerGroup: 2, tiebreakers: fem.tiebreakers, standingPoints: fem.standingPoints, scoreFormat: fem.scoreFormat,
    },
  });
  for (let i = 0; i < 16; i += 2) {
    const [a, b] = [female[i].id, female[i + 1].id];
    const pair = await db.pair.create({ data: { athlete1Id: Math.min(a, b), athlete2Id: Math.max(a, b) } });
    await db.registration.create({ data: { stageCategoryId: sc2f.id, pairId: pair.id } });
  }

  // ---- Etapa 2: categoria de duplas rotativas, finalizada e homologada ----
  const rotAthletes = athletes.filter((_, i) => (i + 1) % 3 === 0).slice(0, 9);
  const scRot = await db.stageCategory.create({
    data: {
      stageId: stage2.id, categoryId: rot.id, participantType: 'ROTATING', groupSize: 4, minGroupSize: 4, maxGroupSize: 5,
      qualifiersPerGroup: 1, tiebreakers: rot.tiebreakers, standingPoints: rot.standingPoints, scoreFormat: rot.scoreFormat,
    },
  });
  for (const a of rotAthletes) await db.registration.create({ data: { stageCategoryId: scRot.id, athleteId: a.id } });
  const previewRot = await T.previewGroups(db, scRot.id, { mode: 'RANDOM', seed: 3 });
  await T.confirmGroups(req, scRot.id, previewRot.groups.map((g) => g.participants.map((p) => p.id)));
  await playAll(req, scRot.id, 'GROUP');
  await T.homologate(req, scRot.id);

  // ---- Etapa 3: planejada ----
  await db.stage.create({
    data: { circuitId: circuit.id, name: 'Etapa 3', date: new Date('2027-06-12'), location: 'Quadras centrais', status: 'REGISTRATION_OPEN' },
  });


  // ---- Agendamento: 3 quadras, funcionamento 07h-23h, horários de 1h ----
  const courtSports = ['BEACH_TENNIS', 'BEACH_VOLLEYBALL', 'FOOTVOLLEY'];
  for (const [i, name] of ['Quadra 1', 'Quadra 2', 'Quadra 3'].entries()) {
    const court = await db.court.create({ data: { name, order: i, sports: i === 2 ? ['FOOTVOLLEY', 'BEACH_VOLLEYBALL'] : courtSports } });
    await db.courtHours.createMany({
      data: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        courtId: court.id, weekday, openTime: '07:00', closeTime: '23:00', slotMinutes: 60, priceCents: weekday === 0 || weekday === 6 ? 12000 : 9000,
      })),
    });
  }

  // ---- Cardápio ----
  const bebidas = await db.menuCategory.create({ data: { name: 'Bebidas', order: 0 } });
  const lanches = await db.menuCategory.create({ data: { name: 'Lanches', order: 1 } });
  await db.menuItem.createMany({
    data: [
      { categoryId: bebidas.id, name: 'Água sem gás', priceCents: 500 },
      { categoryId: bebidas.id, name: 'Água de coco', priceCents: 900 },
      { categoryId: bebidas.id, name: 'Isotônico', priceCents: 1000 },
      { categoryId: lanches.id, name: 'Açaí 500 ml', description: 'Com granola e banana', priceCents: 2200 },
      { categoryId: lanches.id, name: 'Sanduíche natural', priceCents: 1800 },
    ],
  });

  // ---- Caixa: última semana de reservas, bar e lançamentos (para o relatório ter o que mostrar) ----
  const tz = 'America/Sao_Paulo';
  const today = utcToZoned(new Date(), tz).date;
  const courts = await db.court.findMany({ orderBy: { order: 'asc' } });
  const items = await db.menuItem.findMany();
  const methods = ['PIX', 'PIX', 'PIX', 'CARTAO_DEBITO', 'CARTAO_CREDITO', 'DINHEIRO'];
  const people = ['Bruno Lima', 'Carla Souza', 'Diego Alves', 'Fernanda Rocha', 'Gustavo Melo', 'Helena Dias', 'Igor Martins', 'Júlia Castro'];
  let orderSeq = 0;
  for (let d = -6; d <= 0; d++) {
    const date = addDays(today, d);
    for (const [k, time] of ['18:00', '19:00', '20:00', '21:00'].entries()) {
      if ((d + k) % 3 === 0 && d !== 0) continue; // alguns horários vazios
      const court = courts[(k + d + 7) % courts.length];
      const startsAt = zonedToUtc(date, time, tz);
      const endsAt = new Date(startsAt.getTime() + 3600000);
      const name = people[(k * 3 + d + 8) % people.length];
      const isToday = d === 0;
      const paid = !isToday || k < 2;
      await db.booking.create({
        data: {
          courtId: court.id, startsAt, endsAt, customerName: name, customerPhone: `4599${String(1000000 + k * 77 + d * 13 + 500).slice(0, 7)}`,
          status: isToday ? 'CONFIRMED' : 'COMPLETED', source: k % 2 ? 'ONLINE' : 'ADMIN', priceCents: 9000, code: shortCode(10),
          paid, paymentMethod: paid ? methods[(k + d + 6) % methods.length] : null, paidAt: paid ? (isToday ? new Date(Math.min(Date.now(), startsAt.getTime())) : startsAt) : null,
        },
      });
    }
    // bar: 3 a 6 pedidos pagos por dia
    for (let n = 0; n < 3 + ((d + 9) % 4); n++) {
      const item = items[(n + d + 9) % items.length];
      const qty = 1 + (n % 3);
      const at = zonedToUtc(date, `${String(17 + (n % 5)).padStart(2, '0')}:${n % 2 ? '30' : '10'}`, tz);
      const when = d === 0 ? new Date(Math.min(Date.now() - 600000, at.getTime())) : at;
      orderSeq++;
      await db.order.create({
        data: {
          number: orderSeq, code: shortCode(10), customerName: people[(n + 2) % people.length], location: `Mesa ${1 + (n % 6)}`,
          status: 'DELIVERED', totalCents: item.priceCents * qty, paid: true, paymentMethod: methods[(n + 1) % methods.length], paidAt: when, source: 'ONLINE',
          createdAt: when, items: { create: [{ menuItemId: item.id, name: item.name, unitPriceCents: item.priceCents, quantity: qty }] },
        },
      });
    }
  }
  await prisma.arena.update({ where: { id: sand.id }, data: { orderSeq } });
  const cashier = await prisma.adminUser.findFirst({ where: { email: 'admin@arena.local' } });
  const entry = (date, kind, category, description, amountCents, paymentMethod) =>
    db.cashEntry.create({ data: { kind, category, description, amountCents, paymentMethod, occurredAt: zonedToUtc(date, '12:00', tz), userId: cashier.id } });
  await entry(addDays(today, -6), 'IN', 'MENSALIDADE', 'Mensalidade turma terça e quinta - Bruno Lima', 28000, 'PIX');
  await entry(addDays(today, -6), 'IN', 'MENSALIDADE', 'Mensalidade turma terça e quinta - Helena Dias', 28000, 'PIX');
  await entry(addDays(today, -5), 'IN', 'AULA', 'Aula particular - Igor Martins', 12000, 'DINHEIRO');
  await entry(addDays(today, -4), 'OUT', 'FORNECEDOR', 'Distribuidora de bebidas', 46000, 'PIX');
  await entry(addDays(today, -3), 'IN', 'DAY_USE', 'Day use - grupo de 6 pessoas', 18000, 'CARTAO_CREDITO');
  await entry(addDays(today, -2), 'OUT', 'SALARIO', 'Diária do professor (sábado)', 15000, 'DINHEIRO');
  await entry(addDays(today, -1), 'IN', 'MENSALIDADE', 'Mensalidade turma sábado - Júlia Castro', 22000, 'PIX');
  await db.cashEntry.create({ data: { kind: 'OUT', category: 'DESPESA', description: 'Gelo e copos', amountCents: 4500, paymentMethod: 'DINHEIRO', occurredAt: new Date(Date.now() - 3600000), userId: cashier.id } });
  // dias anteriores fechados
  const sandArena = await prisma.arena.findUnique({ where: { id: sand.id } });
  for (let d = -6; d <= -1; d++) {
    const date = addDays(today, d);
    const s = await financeSummary(db, sandArena, { from: date, to: date, start: zonedToUtc(date, '00:00', tz), end: zonedToUtc(addDays(date, 1), '00:00', tz) });
    const counted = s.totals.cashExpectedCents - (d === -3 ? 500 : 0); // um dia com R$ 5 faltando
    await db.cashClosing.create({
      data: { date, expectedCashCents: s.totals.cashExpectedCents, countedCashCents: counted, totalInCents: s.totals.inCents, totalOutCents: s.totals.outCents, userName: 'Atendimento', notes: d === -3 ? 'Troco a menos' : null },
    });
  }

  // ---- Lista de espera: amanhã 19h na Quadra 1 está ocupado e há gente esperando ----
  const tomorrow = addDays(today, 1);
  const busyStart = zonedToUtc(tomorrow, '19:00', tz);
  const busyEnd = new Date(busyStart.getTime() + 3600000);
  await db.booking.create({
    data: { courtId: courts[0].id, startsAt: busyStart, endsAt: busyEnd, customerName: 'Fernanda Rocha', customerPhone: '45998880001', status: 'CONFIRMED', priceCents: 9000, code: shortCode(10) },
  });
  for (const [i, n] of ['Rafael Nunes', 'Paula Reis'].entries()) {
    await db.waitlistEntry.create({
      data: { courtId: courts[0].id, startsAt: busyStart, endsAt: busyEnd, customerName: n, customerPhone: `4599777000${i}`, code: shortCode(10), createdAt: new Date(Date.now() - (3 - i) * 3600000) },
    });
  }

  // ---- Mural de parceiros ----
  const post = (days, time, name, sport, level, lookingFor, message, category = null) =>
    db.partnerPost.create({ data: { code: shortCode(10), name, phone: `4599${String(Math.abs(name.length * 104729)).padStart(7, '0').slice(0, 7)}`, sport, level, lookingFor, category, message, startsAt: zonedToUtc(addDays(today, days), time, tz) } });
  await post(1, '19:00', 'Thiago', 'BEACH_TENNIS', 'INTERMEDIARIO', 'DUPLA', 'Jogo de esquerda, procuro parceiro pra treinar pro circuito.', 'Masculino B');
  await post(1, '07:00', 'Camila', 'BEACH_TENNIS', 'INICIANTE', 'COMPLETAR', 'Falta uma pessoa pra fechar o jogo das 7h!');
  await post(2, '20:00', 'Marcos e Leo', 'FOOTVOLLEY', 'AVANCADO', 'ADVERSARIOS', 'Dupla procura adversários pra amistoso valendo o açaí.');
  await post(3, '18:00', 'Bianca', 'BEACH_VOLLEYBALL', 'INTERMEDIARIO', 'TREINO', 'Quero treinar fundamentos, qualquer nível acima de iniciante.');

  // ---- Categoria de futevôlei (placar por pontos) ----
  await db.category.create({
    data: { name: 'Futevôlei Open', sport: 'FOOTVOLLEY', scoreFormat: { unit: 'POINTS', setsToWin: 1, target: 18, winBy: 2 } },
  });

  console.log('Dados de demonstração criados.');
  console.log(`Plataforma: master@plataforma.local / ${password}`);
  console.log(`Arena Sand Winner (sandwinner): admin@arena.local, resultados@arena.local, atendimento@arena.local / ${password}`);
  console.log(`Arena Demo (arena-demo): admin@arenademo.local / ${password}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
