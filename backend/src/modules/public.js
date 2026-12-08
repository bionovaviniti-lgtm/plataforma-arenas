// Portal público: somente leitura, sem login. Nunca expõe telefone, e-mail ou data de nascimento.
import { Router } from 'express';
import { asyncHandler, parseId, notFound, badRequest } from '../lib/http.js';
import { registrationInclude, presentRegistration } from '../lib/registrations.js';
import { rankingTable } from './scoring.js';
import { stageCategoryBoard } from './tournament.js';
import { sidesOf } from '../services/tournament.js';

const router = Router();
const publicAthlete = { id: true, fullName: true, nickname: true, photoUrl: true };
const visibleCircuit = { status: { not: 'PLANNING' } };

// Somente o que é público da arena (nada de plano, valores ou status comercial)
export function publicArena(arena) {
  return {
    slug: arena.slug, name: arena.name, logoUrl: arena.logoUrl, primaryColor: arena.primaryColor,
    secondaryColor: arena.secondaryColor, accentColor: arena.accentColor, instagram: arena.instagram,
    whatsapp: arena.whatsapp, city: arena.city, address: arena.address, sports: arena.sports, modules: arena.modules,
  };
}

async function currentCircuit(db) {
  return (
    (await db.circuit.findFirst({ where: { status: 'ACTIVE' }, orderBy: { startDate: 'desc' }, include: { season: true } })) ||
    (await db.circuit.findFirst({ where: visibleCircuit, orderBy: { startDate: 'desc' }, include: { season: true } }))
  );
}

async function recentResults(db, take = 10, where = {}) {
  const matches = await db.match.findMany({
    where: { isBye: false, status: { in: ['FINISHED', 'WALKOVER'] }, ...where },
    orderBy: { updatedAt: 'desc' },
    take,
    include: {
      results: { where: { current: true } },
      group: { select: { name: true } },
      stageCategory: { include: { category: { select: { name: true } }, stage: { select: { id: true, name: true } } } },
    },
  });
  const ids = [...new Set(matches.flatMap((m) => [m.sideA1Id, m.sideA2Id, m.sideB1Id, m.sideB2Id]).filter(Boolean))];
  const regs = await db.registration.findMany({ where: { id: { in: ids } }, include: registrationInclude });
  const map = new Map(regs.map((r) => [r.id, presentRegistration(r)]));
  return matches.map((m) => {
    const { sideA, sideB } = sidesOf(m);
    return {
      id: m.id, phase: m.phase, group: m.group?.name ?? null, stage: m.stageCategory.stage,
      category: m.stageCategory.category.name, stageCategoryId: m.stageCategoryId, winnerSide: m.winnerSide,
      sideA: sideA.map((id) => map.get(id)), sideB: sideB.map((id) => map.get(id)),
      result: m.results[0] ? { sets: m.results[0].sets, walkover: m.results[0].walkover } : null,
    };
  });
}

router.get('/arena', asyncHandler(async (req, res) => res.json(publicArena(req.arena))));

router.get('/home', asyncHandler(async (req, res) => {
  const arena = publicArena(req.arena);
  const circuit = await currentCircuit(req.db);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let highlights = [];
  let recentStages = [];
  let upcomingStages = [];
  if (circuit) {
    const cats = await req.db.circuitCategory.findMany({ where: { circuitId: circuit.id }, include: { category: true } });
    highlights = await Promise.all(
      cats.map(async ({ category }) => ({
        category: { id: category.id, name: category.name },
        top: (await rankingTable(req.db, circuit.id, category.id)).filter((r) => r.position !== null).slice(0, 5),
      }))
    );
    highlights = highlights.filter((h) => h.top.length);
    recentStages = await req.db.stage.findMany({
      where: { circuitId: circuit.id, OR: [{ status: 'FINISHED' }, { status: 'IN_PROGRESS' }] },
      orderBy: { date: 'desc' }, take: 4,
    });
    upcomingStages = await req.db.stage.findMany({
      where: { circuitId: circuit.id, date: { gte: today }, status: { notIn: ['FINISHED', 'IN_PROGRESS'] } },
      orderBy: { date: 'asc' }, take: 4,
    });
  }
  res.json({ arena, circuit, highlights, recentStages, upcomingStages, recentResults: await recentResults(req.db, 8) });
}));

router.get('/circuits', asyncHandler(async (req, res) => {
  const circuits = await req.db.circuit.findMany({
    where: visibleCircuit,
    orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
    include: { season: true, categories: { include: { category: { select: { id: true, name: true } } } } },
  });
  res.json(circuits.map((c) => ({ ...c, categories: c.categories.map((x) => x.category) })));
}));

router.get('/circuits/:id/stages', asyncHandler(async (req, res) => {
  res.json(await req.db.stage.findMany({
    where: { circuitId: parseId(req.params.id), status: { not: 'PLANNING' } },
    orderBy: { date: 'asc' },
    include: { categories: { include: { category: { select: { id: true, name: true } }, _count: { select: { registrations: true } } } } },
  }));
}));

router.get('/stages/:id', asyncHandler(async (req, res) => {
  const stage = await req.db.stage.findUnique({
    where: { id: parseId(req.params.id) },
    include: {
      circuit: { select: { id: true, name: true } },
      categories: { include: { category: { select: { id: true, name: true } }, _count: { select: { registrations: true } } } },
    },
  });
  if (!stage || stage.status === 'PLANNING') throw notFound('Etapa');
  res.json(stage);
}));

router.get('/stage-categories/:id', asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const board = await stageCategoryBoard(req.db, id);
  if (board.stageCategory.stage.status === 'PLANNING') throw notFound('Etapa');
  const awarded = await req.db.athleteStagePoints.findMany({ where: { stageCategoryId: id }, orderBy: { placement: 'asc' } });
  const regMap = new Map(board.registrations.map((r) => [r.id, r]));
  const seen = new Set();
  const finalStandings = awarded
    .filter((a) => (seen.has(a.registrationId) ? false : seen.add(a.registrationId)))
    .map((a) => ({ placement: a.placement, registration: regMap.get(a.registrationId), points: a.totalPoints }));
  res.json({ ...board, finalStandings });
}));

router.get('/rankings', asyncHandler(async (req, res) => {
  const circuitId = Number(req.query.circuitId);
  const categoryId = Number(req.query.categoryId);
  if (!circuitId || !categoryId) throw badRequest('Escolha o circuito e a categoria.');
  res.json(await rankingTable(req.db, circuitId, categoryId));
}));

router.get('/results', asyncHandler(async (req, res) => {
  const where = {};
  if (req.query.stageId) where.stageCategory = { stageId: Number(req.query.stageId) };
  res.json(await recentResults(req.db, Math.min(100, Number(req.query.take) || 30), where));
}));

router.get('/athletes', asyncHandler(async (req, res) => {
  const search = String(req.query.search || '').trim();
  res.json(await req.db.athlete.findMany({
    where: { active: true, ...(search ? { fullName: { contains: search, mode: 'insensitive' } } : {}) },
    select: { ...publicAthlete, categories: { select: { category: { select: { id: true, name: true } } } } },
    orderBy: { fullName: 'asc' },
    take: 100,
  }));
}));

router.get('/athletes/:id', asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const athlete = await req.db.athlete.findUnique({
    where: { id },
    select: { ...publicAthlete, active: true, categories: { select: { category: { select: { id: true, name: true } } } } },
  });
  if (!athlete) throw notFound('Atleta');

  const [rankings, stagePoints, history, regs] = await Promise.all([
    req.db.ranking.findMany({
      where: { athleteId: id },
      include: { circuit: { select: { id: true, name: true, status: true } }, category: { select: { id: true, name: true } } },
      orderBy: { updatedAt: 'desc' },
    }),
    req.db.athleteStagePoints.findMany({
      where: { athleteId: id },
      include: { stageCategory: { include: { stage: { select: { id: true, name: true, date: true } }, category: { select: { name: true } } } } },
      orderBy: { homologatedAt: 'desc' },
    }),
    req.db.rankingHistory.findMany({
      where: { athleteId: id },
      include: { stage: { select: { name: true, date: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    req.db.registration.findMany({
      where: { OR: [{ athleteId: id }, { pair: { OR: [{ athlete1Id: id }, { athlete2Id: id }] } }] },
      select: { id: true },
    }),
  ]);
  const regIds = regs.map((r) => r.id);
  const matches = await req.db.match.findMany({
    where: {
      isBye: false,
      status: { in: ['FINISHED', 'WALKOVER'] },
      OR: [{ sideA1Id: { in: regIds } }, { sideA2Id: { in: regIds } }, { sideB1Id: { in: regIds } }, { sideB2Id: { in: regIds } }],
    },
    orderBy: { updatedAt: 'desc' },
    take: 100,
    include: {
      results: { where: { current: true } },
      group: { select: { name: true } },
      stageCategory: { include: { stage: { select: { id: true, name: true, date: true } }, category: { select: { name: true } } } },
    },
  });
  const otherIds = [...new Set(matches.flatMap((m) => [m.sideA1Id, m.sideA2Id, m.sideB1Id, m.sideB2Id]).filter(Boolean))];
  const allRegs = await req.db.registration.findMany({ where: { id: { in: otherIds } }, include: registrationInclude });
  const map = new Map(allRegs.map((r) => [r.id, presentRegistration(r)]));
  const mine = new Set(regIds);
  let wins = 0;
  let losses = 0;
  const matchHistory = matches.map((m) => {
    const { sideA, sideB } = sidesOf(m);
    const mySide = sideA.some((x) => mine.has(x)) ? 'A' : 'B';
    const won = m.winnerSide === mySide;
    if (won) wins++;
    else losses++;
    return {
      id: m.id, won, phase: m.phase, group: m.group?.name ?? null,
      stage: m.stageCategory.stage, category: m.stageCategory.category.name,
      mySide: (mySide === 'A' ? sideA : sideB).map((x) => map.get(x)),
      opponents: (mySide === 'A' ? sideB : sideA).map((x) => map.get(x)),
      result: m.results[0] ? { sets: m.results[0].sets, walkover: m.results[0].walkover } : null,
      mySideKey: mySide,
    };
  });
  res.json({
    athlete: { ...athlete, categories: athlete.categories.map((c) => c.category) },
    rankings,
    stageResults: stagePoints.map((p) => ({
      stage: p.stageCategory.stage, category: p.stageCategory.category.name, placement: p.placement,
      points: p.totalPoints, wins: p.wins, losses: p.losses,
    })),
    rankingEvolution: history.map((h) => ({
      circuitId: h.circuitId, categoryId: h.categoryId, stage: h.stage, position: h.position, totalPoints: h.totalPoints,
    })),
    record: { wins, losses, played: wins + losses },
    matches: matchHistory,
  });
}));

export default router;
