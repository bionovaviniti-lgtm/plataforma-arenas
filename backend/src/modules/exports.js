// Exportações para Excel (.xlsx)
import { Router } from 'express';
import ExcelJS from 'exceljs';
import { asyncHandler, parseId, badRequest } from '../lib/http.js';
import { rankingTable } from './scoring.js';
import { stageCategoryBoard } from './tournament.js';
import { computeFinalStandings } from '../services/tournament.js';
import { registrationInclude, presentRegistration } from '../lib/registrations.js';

const router = Router();

const setsText = (r) => (r ? (r.walkover ? 'W.O.' : r.sets.map((s) => `${s.a}-${s.b}`).join(' ')) : '');

async function send(res, filename, sheets) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sistema de Torneios';
  for (const { name, columns, rows } of sheets) {
    const ws = wb.addWorksheet(name.slice(0, 31));
    ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width || 16 }));
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE3EFEC' } };
    rows.forEach((r) => ws.addRow(r));
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();

router.get('/ranking', asyncHandler(async (req, res) => {
  const circuitId = Number(req.query.circuitId);
  const categoryId = Number(req.query.categoryId);
  if (!circuitId || !categoryId) throw badRequest('Informe circuito e categoria.');
  const [circuit, category, rows] = await Promise.all([
    req.db.circuit.findUnique({ where: { id: circuitId } }),
    req.db.category.findUnique({ where: { id: categoryId } }),
    rankingTable(req.db, circuitId, categoryId),
  ]);
  const stageNames = [...new Map(rows.flatMap((r) => r.stages.map((s) => [s.stage.id, s.stage.name]))).entries()];
  await send(res, `ranking-${slug(circuit?.name || 'circuito')}-${slug(category?.name || 'categoria')}`, [
    {
      name: 'Ranking',
      columns: [
        { header: 'Posição', key: 'position', width: 9 },
        { header: 'Atleta', key: 'name', width: 32 },
        { header: 'Pontos', key: 'points', width: 10 },
        { header: 'Etapas', key: 'stages', width: 9 },
        { header: 'Vitórias', key: 'wins', width: 9 },
        { header: 'Derrotas', key: 'losses', width: 9 },
        { header: 'Melhor colocação', key: 'best', width: 16 },
        ...stageNames.map(([id, name]) => ({ header: name, key: `s${id}`, width: 14 })),
      ],
      rows: rows.map((r) => ({
        position: r.position ?? '-', name: r.athlete.fullName, points: r.totalPoints, stages: r.stagesPlayed,
        wins: r.wins, losses: r.losses, best: r.bestPlacement ? `${r.bestPlacement}º` : '',
        ...Object.fromEntries(r.stages.map((s) => [`s${s.stage.id}`, s.points])),
      })),
    },
  ]);
}));

router.get('/stage-categories/:id', asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const board = await stageCategoryBoard(req.db, id);
  const { placements, record } = await computeFinalStandings(req.db, id);
  const regs = await req.db.registration.findMany({ where: { stageCategoryId: id }, include: registrationInclude });
  const label = new Map(regs.map((r) => [r.id, presentRegistration(r).label]));
  const awarded = await req.db.athleteStagePoints.findMany({ where: { stageCategoryId: id } });
  const pts = new Map(awarded.map((a) => [a.registrationId, a.totalPoints]));
  const groupName = new Map(board.groups.map((g) => [g.id, g.name]));
  const sc = board.stageCategory;
  await send(res, `${slug(sc.stage.name)}-${slug(sc.category.name)}`, [
    {
      name: 'Participantes',
      columns: [{ header: '#', key: 'n', width: 6 }, { header: 'Participante', key: 'label', width: 40 }, { header: 'Cabeça de chave', key: 'seed', width: 15 }],
      rows: board.registrations.map((r, i) => ({ n: i + 1, label: r.label, seed: r.seed ?? '' })),
    },
    {
      name: 'Grupos',
      columns: [
        { header: 'Grupo', key: 'group', width: 8 }, { header: 'Posição', key: 'pos', width: 8 },
        { header: 'Participante', key: 'label', width: 36 }, { header: 'J', key: 'p', width: 5 },
        { header: 'V', key: 'w', width: 5 }, { header: 'D', key: 'l', width: 5 }, { header: 'Pontos', key: 'pts', width: 8 },
        { header: 'Sets', key: 'sets', width: 9 }, { header: 'Games', key: 'games', width: 9 },
        { header: 'Saldo games', key: 'gd', width: 11 }, { header: 'Aproveitamento %', key: 'rate', width: 16 },
      ],
      rows: board.groups.flatMap((g) => g.standings.map((s) => ({
        group: g.name, pos: s.position, label: s.registration?.label, p: s.played, w: s.wins, l: s.losses, pts: s.points,
        sets: `${s.setsWon}-${s.setsLost}`, games: `${s.gamesWon}-${s.gamesLost}`, gd: s.gameDiff, rate: s.winRate,
      }))),
    },
    {
      name: 'Partidas',
      columns: [
        { header: 'Fase', key: 'phase', width: 18 }, { header: 'Grupo', key: 'group', width: 8 },
        { header: 'Lado A', key: 'a', width: 36 }, { header: 'Lado B', key: 'b', width: 36 },
        { header: 'Placar', key: 'score', width: 14 }, { header: 'Vencedor', key: 'winner', width: 36 },
        { header: 'Status', key: 'status', width: 12 },
      ],
      rows: board.matches.filter((m) => !m.isBye).map((m) => {
        const a = m.sideA.map((x) => x.label).join(' + ');
        const b = m.sideB.map((x) => x.label).join(' + ');
        return {
          phase: m.roundName, group: m.groupId ? groupName.get(m.groupId) : '', a, b, score: setsText(m.result),
          winner: m.winnerSide === 'A' ? a : m.winnerSide === 'B' ? b : '', status: m.status,
        };
      }),
    },
    {
      name: 'Classificação final',
      columns: [
        { header: 'Colocação', key: 'pl', width: 10 }, { header: 'Participante', key: 'label', width: 40 },
        { header: 'Vitórias', key: 'w', width: 9 }, { header: 'Derrotas', key: 'l', width: 9 }, { header: 'Pontos no ranking (por atleta)', key: 'pts', width: 26 },
      ],
      rows: placements.map((p) => ({
        pl: `${p.placement}º`, label: label.get(p.id), w: record.get(p.id)?.wins ?? 0, l: record.get(p.id)?.losses ?? 0, pts: pts.get(p.id) ?? '',
      })),
    },
  ]);
}));

router.get('/points-history', asyncHandler(async (req, res) => {
  const where = {};
  if (req.query.circuitId) where.circuitId = Number(req.query.circuitId);
  if (req.query.categoryId) where.categoryId = Number(req.query.categoryId);
  if (req.query.athleteId) where.athleteId = Number(req.query.athleteId);
  const rows = await req.db.athleteStagePoints.findMany({
    where,
    orderBy: [{ homologatedAt: 'asc' }, { placement: 'asc' }],
    include: {
      athlete: { select: { fullName: true } },
      circuit: { select: { name: true } },
      category: { select: { name: true } },
      stageCategory: { include: { stage: { select: { name: true, date: true } } } },
    },
  });
  await send(res, 'historico-de-pontuacao', [
    {
      name: 'Histórico',
      columns: [
        { header: 'Circuito', key: 'circuit', width: 24 }, { header: 'Categoria', key: 'category', width: 18 },
        { header: 'Etapa', key: 'stage', width: 24 }, { header: 'Data', key: 'date', width: 12 },
        { header: 'Atleta', key: 'athlete', width: 30 }, { header: 'Colocação', key: 'pl', width: 10 },
        { header: 'Pontos colocação', key: 'pp', width: 16 }, { header: 'Participação', key: 'part', width: 12 },
        { header: 'Por vitórias', key: 'wp', width: 12 }, { header: 'Total', key: 'total', width: 9 },
        { header: 'Tabela usada', key: 'rule', width: 22 },
      ],
      rows: rows.map((r) => ({
        circuit: r.circuit.name, category: r.category.name, stage: r.stageCategory.stage.name,
        date: r.stageCategory.stage.date ? r.stageCategory.stage.date.toISOString().slice(0, 10) : '',
        athlete: r.athlete.fullName, pl: r.placement, pp: r.placementPoints, part: r.participationPoints,
        wp: r.winPoints, total: r.totalPoints, rule: r.scoringSnapshot?.name || '',
      })),
    },
  ]);
}));

export default router;
