// Rotas de grupos, mata-mata, partidas, resultados e homologação.
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, parseId, notFound, conflict } from '../lib/http.js';
import { validate } from '../middleware/validate.js';
import { requireRole, MANAGERS, SCORERS, ROLES } from '../middleware/auth.js';
import { registrationInclude, presentRegistration } from '../lib/registrations.js';
import { roundName } from '../domain/knockout.js';
import * as T from '../services/tournament.js';

const router = Router();

// ---------- Grupos ----------
router.post('/stage-categories/:id/groups/preview', requireRole(MANAGERS), validate(z.object({
  mode: z.enum(['RANDOM', 'SEEDED']).default('RANDOM'),
  seed: z.number().int().optional(),
  groupSize: z.number().int().min(2).max(12).optional(),
})), asyncHandler(async (req, res) => {
  res.json(await T.previewGroups(req.db, parseId(req.params.id), req.body));
}));

router.post('/stage-categories/:id/groups/confirm', requireRole(MANAGERS), validate(z.object({
  groups: z.array(z.array(z.number().int().positive()).min(2)).min(1),
})), asyncHandler(async (req, res) => {
  res.status(201).json(await T.confirmGroups(req, parseId(req.params.id), req.body.groups));
}));

router.delete('/stage-categories/:id/groups', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  await T.resetGroups(req, parseId(req.params.id));
  res.status(204).end();
}));

// ---------- Mata-mata ----------
router.get('/stage-categories/:id/knockout/preview', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  res.json(await T.previewKnockout(req.db, parseId(req.params.id)));
}));

router.delete('/stage-categories/:id/knockout', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  await T.resetKnockout(req, parseId(req.params.id));
  res.status(204).end();
}));

router.post('/stage-categories/:id/knockout/confirm', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  res.status(201).json(await T.confirmKnockout(req, parseId(req.params.id)));
}));

// ---------- Visão completa de uma categoria na etapa (grupos, classificação, partidas) ----------
export async function stageCategoryBoard(db, stageCategoryId) {
  const sc = await db.stageCategory.findUnique({
    where: { id: stageCategoryId },
    include: {
      stage: { include: { circuit: { select: { id: true, name: true } } } },
      category: { select: { id: true, name: true, modality: true, sport: true } },
    },
  });
  if (!sc) throw notFound('Categoria da etapa');
  const [regs, groups, matches] = await Promise.all([
    db.registration.findMany({ where: { stageCategoryId }, include: registrationInclude, orderBy: { id: 'asc' } }),
    db.group.findMany({
      where: { stageCategoryId },
      orderBy: { order: 'asc' },
      include: { participants: { orderBy: { slot: 'asc' } }, standings: { orderBy: { position: 'asc' } } },
    }),
    db.match.findMany({
      where: { stageCategoryId },
      orderBy: [{ phase: 'asc' }, { order: 'asc' }],
      include: { results: { where: { current: true } } },
    }),
  ]);
  const regMap = new Map(regs.map((r) => [r.id, presentRegistration(r)]));
  const side = (ids) => ids.map((id) => regMap.get(id)).filter(Boolean);
  const koRounds = Math.max(0, ...matches.filter((m) => m.phase === 'KNOCKOUT').map((m) => m.round));
  const presentMatch = (m) => {
    const { sideA, sideB } = T.sidesOf(m);
    const r = m.results[0];
    return {
      id: m.id, phase: m.phase, round: m.round, order: m.order, groupId: m.groupId, status: m.status,
      roundName: m.phase === 'KNOCKOUT' ? roundName(m.round, koRounds) : `Rodada ${m.round}`,
      bracketPosition: m.bracketPosition, nextMatchId: m.nextMatchId, nextSide: m.nextSide, isBye: m.isBye,
      court: m.court, scheduledAt: m.scheduledAt, winnerSide: m.winnerSide,
      sideA: side(sideA), sideB: side(sideB),
      result: r ? { sets: r.sets, setsA: r.setsA, setsB: r.setsB, gamesA: r.gamesA, gamesB: r.gamesB, walkover: r.walkover, recordedAt: r.createdAt } : null,
    };
  };
  return {
    stageCategory: {
      id: sc.id, status: sc.status, participantType: sc.participantType, groupSize: sc.groupSize,
      minGroupSize: sc.minGroupSize, maxGroupSize: sc.maxGroupSize, qualifiersPerGroup: sc.qualifiersPerGroup,
      tiebreakers: sc.tiebreakers, standingPoints: sc.standingPoints, scoringRuleId: sc.scoringRuleId,
      placementOverrides: sc.placementOverrides, homologatedAt: sc.homologatedAt, scoreFormat: sc.scoreFormat,
      category: sc.category,
      stage: { id: sc.stage.id, name: sc.stage.name, date: sc.stage.date, format: sc.stage.format, status: sc.stage.status, circuit: sc.stage.circuit },
    },
    registrations: [...regMap.values()],
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      participants: g.participants.map((p) => regMap.get(p.registrationId)),
      standings: g.standings.map((s) => ({
        position: s.position, registration: regMap.get(s.registrationId), played: s.played, wins: s.wins, losses: s.losses,
        points: s.points, setsWon: s.setsWon, setsLost: s.setsLost, gamesWon: s.gamesWon, gamesLost: s.gamesLost,
        setDiff: s.setsWon - s.setsLost, gameDiff: s.gamesWon - s.gamesLost,
        winRate: s.played ? Math.round((s.wins / s.played) * 1000) / 10 : 0,
      })),
    })),
    matches: matches.map(presentMatch),
  };
}

router.get('/stage-categories/:id/board', asyncHandler(async (req, res) => {
  res.json(await stageCategoryBoard(req.db, parseId(req.params.id)));
}));

// ---------- Partidas ----------
router.get('/matches', asyncHandler(async (req, res) => {
  const where = {};
  if (req.query.stageId) where.stageCategory = { stageId: Number(req.query.stageId) };
  if (req.query.stageCategoryId) where.stageCategoryId = Number(req.query.stageCategoryId);
  if (req.query.status === 'pending') where.status = { in: ['SCHEDULED', 'IN_PROGRESS'] };
  else if (req.query.status) where.status = String(req.query.status);
  where.isBye = false;
  const matches = await req.db.match.findMany({
    where,
    take: 300,
    orderBy: [{ stageCategoryId: 'asc' }, { order: 'asc' }],
    include: {
      group: { select: { name: true } },
      stageCategory: { include: { category: { select: { name: true } }, stage: { select: { id: true, name: true } } } },
      results: { where: { current: true } },
    },
  });
  const regIds = [...new Set(matches.flatMap((m) => [m.sideA1Id, m.sideA2Id, m.sideB1Id, m.sideB2Id]).filter(Boolean))];
  const regs = await req.db.registration.findMany({ where: { id: { in: regIds } }, include: registrationInclude });
  const label = new Map(regs.map((r) => [r.id, presentRegistration(r).label]));
  res.json(matches.map((m) => {
    const { sideA, sideB } = T.sidesOf(m);
    const r = m.results[0];
    return {
      id: m.id, status: m.status, phase: m.phase, round: m.round, group: m.group?.name ?? null,
      stage: m.stageCategory.stage, category: m.stageCategory.category.name, stageCategoryId: m.stageCategoryId,
      court: m.court, scheduledAt: m.scheduledAt, winnerSide: m.winnerSide,
      sideA: sideA.map((id) => label.get(id)).join(' + '), sideB: sideB.map((id) => label.get(id)).join(' + '),
      ready: sideA.length > 0 && sideB.length > 0,
      result: r ? { sets: r.sets, walkover: r.walkover } : null,
    };
  }));
}));

router.get('/matches/:id/history', asyncHandler(async (req, res) => {
  const history = await req.db.matchResult.findMany({
    where: { matchId: parseId(req.params.id) },
    orderBy: { createdAt: 'desc' },
    include: { recordedBy: { select: { name: true } } },
  });
  res.json(history);
}));

router.put('/matches/:id/schedule', requireRole(SCORERS), validate(z.object({
  court: z.string().trim().max(40).nullable().optional(),
  scheduledAt: z.union([z.coerce.date(), z.null()]).optional(),
  status: z.enum(['SCHEDULED', 'IN_PROGRESS']).optional(),
})), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const match = await req.db.match.findUnique({ where: { id } });
  if (!match) throw notFound('Partida');
  if (match.isBye) throw conflict('Partida de bye não tem horário nem quadra.');
  const data = { ...req.body };
  if (data.status && ['FINISHED', 'WALKOVER'].includes(match.status)) delete data.status;
  res.json(await req.db.match.update({ where: { id }, data }));
}));

const resultSchema = z.object({
  sets: z.array(z.object({ a: z.number().int().min(0), b: z.number().int().min(0) })).default([]),
  walkover: z.boolean().default(false),
  winnerSide: z.enum(['A', 'B']).optional(),
  reason: z.string().trim().max(500).optional(),
});

router.post('/matches/:id/result', requireRole(SCORERS), validate(resultSchema), asyncHandler(async (req, res) => {
  const result = await T.saveResult(req, parseId(req.params.id), req.body);
  res.status(201).json(result);
}));

router.delete('/matches/:id/result', requireRole(SCORERS), validate(z.object({ reason: z.string().trim().min(3, 'Informe o motivo') })), asyncHandler(async (req, res) => {
  await T.clearResult(req, parseId(req.params.id), req.body.reason);
  res.status(204).end();
}));

// ---------- Classificação final e homologação ----------
router.get('/stage-categories/:id/final-standings', asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const { ready, pending, placements, record, sc } = await T.computeFinalStandings(req.db, id);
  const regs = await req.db.registration.findMany({ where: { stageCategoryId: id }, include: registrationInclude });
  const regMap = new Map(regs.map((r) => [r.id, presentRegistration(r)]));
  const awarded = await req.db.athleteStagePoints.findMany({ where: { stageCategoryId: id } });
  const pointsByReg = new Map();
  awarded.forEach((a) => pointsByReg.set(a.registrationId, a));
  res.json({
    status: sc.status,
    ready,
    pending,
    placements: placements.map((p) => ({
      registration: regMap.get(p.id),
      placement: p.placement,
      overridden: p.overridden,
      ...(record.get(p.id) || { wins: 0, losses: 0, played: 0 }),
      points: pointsByReg.get(p.id)?.totalPoints ?? null,
    })),
  });
}));

router.put('/stage-categories/:id/placement-overrides', requireRole(MANAGERS), validate(z.object({
  overrides: z.array(z.object({ registrationId: z.number().int().positive(), placement: z.number().int().min(1) })),
})), asyncHandler(async (req, res) => {
  await T.setPlacementOverrides(req, parseId(req.params.id), req.body.overrides);
  res.json({ ok: true });
}));

router.post('/stage-categories/:id/homologate', requireRole(MANAGERS), asyncHandler(async (req, res) => {
  res.json(await T.homologate(req, parseId(req.params.id)));
}));

router.post('/stage-categories/:id/reopen', requireRole(ROLES.ADMIN), validate(z.object({ reason: z.string().trim().min(3, 'Informe o motivo') })), asyncHandler(async (req, res) => {
  await T.reopen(req, parseId(req.params.id), req.body.reason);
  res.json({ ok: true });
}));

export default router;
