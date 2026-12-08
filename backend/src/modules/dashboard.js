import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/http.js';
import { requireRole, ROLES } from '../middleware/auth.js';

export const dashboardRouter = Router();

dashboardRouter.get('/', asyncHandler(async (req, res) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const notBye = { isBye: false };
  const [
    athletes, circuits, activeCircuits, finishedStages, upcomingStages, pendingMatches, finishedMatches,
    awaitingResults, recentActivity,
  ] = await Promise.all([
    req.db.athlete.count({ where: { active: true } }),
    req.db.circuit.count(),
    req.db.circuit.count({ where: { status: 'ACTIVE' } }),
    req.db.stage.count({ where: { status: 'FINISHED' } }),
    req.db.stage.findMany({
      where: { date: { gte: today }, status: { not: 'FINISHED' } },
      orderBy: { date: 'asc' },
      take: 5,
      select: { id: true, name: true, date: true, location: true, status: true, circuit: { select: { name: true } } },
    }),
    req.db.match.count({ where: { ...notBye, status: { in: ['SCHEDULED', 'IN_PROGRESS'] } } }),
    req.db.match.count({ where: { ...notBye, status: { in: ['FINISHED', 'WALKOVER'] } } }),
    // partidas de etapas em andamento, com os dois lados definidos, ainda sem placar
    req.db.match.count({
      where: {
        ...notBye,
        status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
        sideA1Id: { not: null },
        sideB1Id: { not: null },
        stageCategory: { stage: { status: 'IN_PROGRESS' } },
      },
    }),
    prisma.auditLog.findMany({
      where: { arenaId: req.arenaId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { user: { select: { name: true } } },
    }),
  ]);
  res.json({
    athletes, circuits, activeCircuits, finishedStages, upcomingStages, pendingMatches, finishedMatches,
    awaitingResults, recentActivity,
  });
}));

export const auditRouter = Router();
auditRouter.use(requireRole(ROLES.ADMIN, ROLES.ORGANIZER));

auditRouter.get('/', asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Number(req.query.pageSize) || 50);
  const where = { arenaId: req.arenaId };
  if (req.query.entity) where.entity = String(req.query.entity);
  if (req.query.entityId) where.entityId = String(req.query.entityId);
  const [total, items] = await prisma.$transaction([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize,
      include: { user: { select: { name: true, email: true } } },
    }),
  ]);
  res.json({ total, page, pageSize, items });
}));
