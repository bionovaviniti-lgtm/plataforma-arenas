// Regras do torneio que envolvem o banco: grupos, partidas, resultados, mata-mata,
// classificação final, homologação e ranking. Operações críticas rodam em transação.
import { audit } from '../lib/audit.js';
import { conflict, notFound, badRequest } from '../lib/http.js';
import { registrationInclude, presentRegistration, registrationAthleteIds } from '../lib/registrations.js';
import { planGroupSizes, distributeRandom, distributeSeeded, validateManualGroups, groupName } from '../domain/groups.js';
import { roundRobin, groupPairingKey } from '../domain/roundRobin.js';
import { rotatingSchedule, rotatingPairingKey } from '../domain/rotating.js';
import { normalizeResult } from '../domain/results.js';
import { computeStandings } from '../domain/standings.js';
import { seedQualifiers, buildBracket, roundName } from '../domain/knockout.js';
import { finalPlacements } from '../domain/placement.js';
import { pointsFor, pickScoringRule, DEFAULT_PLACEMENTS } from '../domain/scoring.js';
import { computeRanking } from '../domain/ranking.js';

const TX = { timeout: 30000, maxWait: 10000 };

export const sidesOf = (m) => ({
  sideA: [m.sideA1Id, m.sideA2Id].filter((x) => x !== null && x !== undefined),
  sideB: [m.sideB1Id, m.sideB2Id].filter((x) => x !== null && x !== undefined),
});

async function loadStageCategory(tx, id) {
  const sc = await tx.stageCategory.findUnique({
    where: { id },
    include: { stage: { include: { circuit: true } }, category: true },
  });
  if (!sc) throw notFound('Categoria da etapa');
  return sc;
}

async function activeRegistrations(tx, stageCategoryId) {
  return tx.registration.findMany({
    where: { stageCategoryId, status: 'ACTIVE' },
    include: registrationInclude,
    orderBy: { id: 'asc' },
  });
}

// Pontos no ranking do circuito/categoria (usados como cabeça de chave)
async function rankingPointsByRegistration(tx, sc, regs) {
  const rankings = await tx.ranking.findMany({
    where: { circuitId: sc.stage.circuitId, categoryId: sc.categoryId },
    select: { athleteId: true, totalPoints: true },
  });
  const byAthlete = new Map(rankings.map((r) => [r.athleteId, r.totalPoints]));
  return new Map(
    regs.map((reg) => [reg.id, registrationAthleteIds(reg).reduce((s, id) => s + (byAthlete.get(id) || 0), 0)])
  );
}

// ---------------------------------------------------------------------------
// Grupos
// ---------------------------------------------------------------------------

/** Prévia dos grupos (nada é gravado). mode: RANDOM | SEEDED */
export async function previewGroups(db, stageCategoryId, { mode = 'RANDOM', seed, groupSize } = {}) {
  const sc = await loadStageCategory(db, stageCategoryId);
  if (sc.status !== 'REGISTRATION') throw conflict('Os grupos desta categoria já foram confirmados.');
  if (sc.stage.format === 'KNOCKOUT') throw conflict('Esta etapa é só mata-mata: gere a chave diretamente.');
  const regs = await activeRegistrations(db, stageCategoryId);
  if (regs.length < sc.category.minParticipants) {
    throw badRequest(`São necessários pelo menos ${sc.category.minParticipants} participantes (inscritos: ${regs.length}).`);
  }
  const rotating = sc.participantType === 'ROTATING';
  const sizes = planGroupSizes(regs.length, {
    target: groupSize || sc.groupSize,
    minSize: sc.minGroupSize,
    maxSize: sc.maxGroupSize,
    rotating,
  });
  const usedSeed = seed ?? Math.floor(Math.random() * 1e9);
  const points = await rankingPointsByRegistration(db, sc, regs);
  const people = regs.map((r) => ({ ...presentRegistration(r), rankingPoints: points.get(r.id) || 0 }));

  let groups;
  if (mode === 'SEEDED') {
    // cabeça de chave manual primeiro, depois pontos no ranking; sem pontos, ordem sorteada
    const shuffled = distributeRandom(people, [people.length], { seed: usedSeed })[0];
    const ordered = [...shuffled].sort(
      (a, b) => (a.seed ?? Infinity) - (b.seed ?? Infinity) || b.rankingPoints - a.rankingPoints
    );
    groups = distributeSeeded(ordered, sizes, { seed: usedSeed });
  } else {
    groups = distributeRandom(people, sizes, { seed: usedSeed });
  }
  return {
    mode,
    seed: usedSeed,
    participantType: sc.participantType,
    sizes,
    groups: groups.map((participants, i) => ({
      name: groupName(i),
      participants,
      matchCount: rotating ? (participants.length * (participants.length - 1)) / 4 : (participants.length * (participants.length - 1)) / 2,
    })),
  };
}

/**
 * Confirma os grupos (vindos da prévia, ajustados ou montados à mão) e cria as partidas.
 * groups: [[registrationId, ...], ...]
 */
export async function confirmGroups(req, stageCategoryId, groups) {
  const result = await req.db.$transaction(async (tx) => {
    const sc = await loadStageCategory(tx, stageCategoryId);
    if (sc.stage.format === 'KNOCKOUT') throw conflict('Esta etapa é só mata-mata.');
    // trava de concorrência: só uma confirmação passa do estado REGISTRATION
    const lock = await tx.stageCategory.updateMany({
      where: { id: stageCategoryId, status: 'REGISTRATION' },
      data: { status: 'GROUPS_CONFIRMED', groupsConfirmedAt: new Date() },
    });
    if (lock.count === 0) throw conflict('Os grupos desta categoria já foram gerados.');

    const regs = await activeRegistrations(tx, stageCategoryId);
    const rotating = sc.participantType === 'ROTATING';
    validateManualGroups(groups, regs.map((r) => r.id), { minSize: 2, maxSize: Math.max(sc.maxGroupSize, 8), rotating });

    let order = 0;
    let totalMatches = 0;
    for (const [index, ids] of groups.entries()) {
      const group = await tx.group.create({ data: { stageCategoryId, name: groupName(index), order: index } });
      await tx.groupParticipant.createMany({
        data: ids.map((registrationId, slot) => ({ groupId: group.id, registrationId, slot: slot + 1 })),
      });
      const matches = rotating
        ? rotatingSchedule(ids).map((m) => ({
            round: m.round, pairingKey: rotatingPairingKey(group.id, m),
            sideA1Id: m.a1, sideA2Id: m.a2, sideB1Id: m.b1, sideB2Id: m.b2,
          }))
        : roundRobin(ids).map((m) => ({
            round: m.round, pairingKey: groupPairingKey(group.id, m.a, m.b), sideA1Id: m.a, sideB1Id: m.b,
          }));
      await tx.match.createMany({
        data: matches.map((m) => ({ ...m, stageCategoryId, groupId: group.id, phase: 'GROUP', order: ++order })),
      });
      totalMatches += matches.length;
      await recomputeGroupStandings(tx, group.id, sc);
    }
    await audit(req, {
      action: 'GENERATE_GROUPS', entity: 'StageCategory', entityId: stageCategoryId,
      summary: `${groups.length} grupos e ${totalMatches} partidas gerados (${sc.category.name} - ${sc.stage.name})`,
      details: { groups },
    }, tx);
    return { groups: groups.length, matches: totalMatches };
  }, TX);
  return result;
}

/** Desfaz os grupos (só se nenhum resultado foi lançado). */
export async function resetGroups(req, stageCategoryId) {
  await req.db.$transaction(async (tx) => {
    const sc = await loadStageCategory(tx, stageCategoryId);
    if (sc.status !== 'GROUPS_CONFIRMED') throw conflict('Só é possível desfazer grupos antes do mata-mata e da homologação.');
    const results = await tx.matchResult.count({ where: { match: { stageCategoryId } } });
    if (results) throw conflict('Já existem resultados lançados. Os grupos não podem ser desfeitos.');
    await tx.match.deleteMany({ where: { stageCategoryId } });
    await tx.group.deleteMany({ where: { stageCategoryId } });
    await tx.stageCategory.update({ where: { id: stageCategoryId }, data: { status: 'REGISTRATION', groupsConfirmedAt: null } });
    await audit(req, { action: 'RESET_GROUPS', entity: 'StageCategory', entityId: stageCategoryId, summary: 'Grupos desfeitos' }, tx);
  }, TX);
}

export async function recomputeGroupStandings(tx, groupId, sc) {
  const group = await tx.group.findUnique({
    where: { id: groupId },
    include: {
      participants: { orderBy: { slot: 'asc' } },
      matches: { include: { results: { where: { current: true } } } },
      stageCategory: true,
    },
  });
  const settings = sc ?? group.stageCategory;
  const rows = computeStandings(
    group.participants.map((p) => ({ id: p.registrationId })),
    group.matches.map((m) => ({ ...sidesOf(m), result: m.results[0] || null })),
    { tiebreakers: settings.tiebreakers, standingPoints: settings.standingPoints }
  );
  for (const r of rows) {
    const data = {
      position: r.position, played: r.played, wins: r.wins, losses: r.losses, points: r.points,
      setsWon: r.setsWon, setsLost: r.setsLost, gamesWon: r.gamesWon, gamesLost: r.gamesLost,
    };
    await tx.groupStanding.upsert({
      where: { registrationId: r.id },
      update: { ...data, groupId },
      create: { ...data, groupId, registrationId: r.id },
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Mata-mata
// ---------------------------------------------------------------------------

async function groupStandingsSnapshot(tx, stageCategoryId) {
  const groups = await tx.group.findMany({
    where: { stageCategoryId },
    orderBy: { order: 'asc' },
    include: { standings: { orderBy: { position: 'asc' } } },
  });
  return groups.map((g, groupIndex) => ({
    groupIndex,
    groupName: g.name,
    rows: g.standings.map((s) => ({
      id: s.registrationId, position: s.position, wins: s.wins, losses: s.losses, played: s.played,
      setDiff: s.setsWon - s.setsLost, gameDiff: s.gamesWon - s.gamesLost, gamesWon: s.gamesWon,
    })),
  }));
}

async function knockoutSeeds(tx, sc) {
  if (sc.stage.format === 'KNOCKOUT') {
    const regs = await activeRegistrations(tx, sc.id);
    const points = await rankingPointsByRegistration(tx, sc, regs);
    return regs
      .map((r) => ({ id: r.id, seedNumber: r.seed, rankingPoints: points.get(r.id) || 0 }))
      .sort((a, b) => (a.seedNumber ?? Infinity) - (b.seedNumber ?? Infinity) || b.rankingPoints - a.rankingPoints || a.id - b.id);
  }
  const pending = await tx.match.count({
    where: { stageCategoryId: sc.id, phase: 'GROUP', status: { notIn: ['FINISHED', 'WALKOVER', 'CANCELLED'] } },
  });
  if (pending) throw conflict(`Ainda há ${pending} partida(s) de grupo sem resultado.`);
  return seedQualifiers(await groupStandingsSnapshot(tx, sc.id), sc.qualifiersPerGroup);
}

export async function previewKnockout(db, stageCategoryId) {
  const sc = await loadStageCategory(db, stageCategoryId);
  if (sc.participantType === 'ROTATING') throw conflict('Duplas rotativas não têm mata-mata: a classificação final vem dos grupos.');
  if (sc.stage.format === 'GROUPS') throw conflict('Esta etapa não tem mata-mata.');
  const expected = sc.stage.format === 'KNOCKOUT' ? 'REGISTRATION' : 'GROUPS_CONFIRMED';
  if (sc.status !== expected) throw conflict('A chave do mata-mata já foi criada ou a categoria não está pronta.');
  const seeds = await knockoutSeeds(db, sc);
  const bracket = buildBracket(seeds);
  const regs = await db.registration.findMany({ where: { id: { in: seeds.map((s) => s.id) } }, include: registrationInclude });
  const label = new Map(regs.map((r) => [r.id, presentRegistration(r).label]));
  return {
    size: bracket.size,
    rounds: bracket.rounds,
    qualifiers: seeds.map((s, i) => ({ registrationId: s.id, seed: i + 1, label: label.get(s.id), groupIndex: s.groupIndex, position: s.position })),
    matches: bracket.matches.map((m) => ({
      ...m, roundName: roundName(m.round, bracket.rounds),
      sideALabel: m.sideA ? label.get(m.sideA) : null, sideBLabel: m.sideB ? label.get(m.sideB) : null,
    })),
  };
}

export async function confirmKnockout(req, stageCategoryId) {
  return req.db.$transaction(async (tx) => {
    const sc = await loadStageCategory(tx, stageCategoryId);
    if (sc.participantType === 'ROTATING') throw conflict('Duplas rotativas não têm mata-mata.');
    if (sc.stage.format === 'GROUPS') throw conflict('Esta etapa não tem mata-mata.');
    const expected = sc.stage.format === 'KNOCKOUT' ? 'REGISTRATION' : 'GROUPS_CONFIRMED';
    const lock = await tx.stageCategory.updateMany({
      where: { id: stageCategoryId, status: expected },
      data: { status: 'KNOCKOUT_CONFIRMED', knockoutConfirmedAt: new Date() },
    });
    if (lock.count === 0) throw conflict('A chave do mata-mata já foi criada.');
    const seeds = await knockoutSeeds(tx, sc);
    const { matches, rounds } = buildBracket(seeds);
    const lastOrder = (await tx.match.aggregate({ where: { stageCategoryId }, _max: { order: true } }))._max.order || 0;
    // cria da final para a primeira rodada, para ligar cada partida à seguinte
    const idByKey = new Map();
    const sorted = [...matches].sort((a, b) => b.round - a.round || a.position - b.position);
    for (const m of sorted) {
      const next = m.next ? idByKey.get(`${m.next.round}:${m.next.position}`) : null;
      const created = await tx.match.create({
        data: {
          stageCategoryId,
          phase: 'KNOCKOUT',
          round: m.round,
          order: lastOrder + (m.round - 1) * 100 + m.position + 1,
          pairingKey: `KO:r${m.round}:p${m.position}`,
          bracketPosition: m.position,
          sideA1Id: m.sideA,
          sideB1Id: m.sideB,
          nextMatchId: next ?? null,
          nextSide: m.next ? m.next.side : null,
          isBye: m.isBye,
          status: m.isBye ? 'FINISHED' : 'SCHEDULED',
          winnerSide: m.isBye ? m.winnerSide : null,
        },
      });
      idByKey.set(`${m.round}:${m.position}`, created.id);
    }
    await audit(req, {
      action: 'GENERATE_KNOCKOUT', entity: 'StageCategory', entityId: stageCategoryId,
      summary: `Chave do mata-mata criada com ${seeds.length} classificados`,
    }, tx);
    return { rounds, matches: matches.length };
  }, TX);
}

// ---------------------------------------------------------------------------
// Resultados
// ---------------------------------------------------------------------------

/**
 * Lança ou corrige o resultado de uma partida. A correção exige motivo, mantém o histórico
 * e recalcula grupo, chave e (se homologada) pontos e ranking.
 */
// Trava a linha da partida até o fim da transação: dois lançamentos simultâneos
// na mesma partida são processados um depois do outro (nunca dois placares "atuais").
async function lockMatch(tx, matchId) {
  await tx.$queryRaw`SELECT id FROM matches WHERE id = ${matchId} FOR UPDATE`;
}

export async function saveResult(req, matchId, payload) {
  return req.db.$transaction(async (tx) => {
    await lockMatch(tx, matchId);
    const match = await tx.match.findUnique({
      where: { id: matchId },
      include: { results: { where: { current: true } }, stageCategory: { include: { stage: true } }, nextMatch: { include: { results: { where: { current: true } } } } },
    });
    if (!match) throw notFound('Partida');
    if (match.isBye) throw conflict('Esta partida é um bye: o participante avançou sem jogar.');
    if (match.status === 'CANCELLED') throw conflict('Partida cancelada.');
    const { sideA, sideB } = sidesOf(match);
    if (!sideA.length || !sideB.length) throw conflict('Os dois lados da partida ainda não estão definidos.');

    const normalized = normalizeResult(payload, match.stageCategory.scoreFormat);
    const previous = match.results[0] || null;
    if (previous && !payload.reason) throw badRequest('Informe o motivo da correção do resultado.');

    // no mata-mata, trocar o vencedor exige que a partida seguinte ainda não tenha resultado
    if (match.phase === 'KNOCKOUT' && match.nextMatchId && previous && previous.winnerSide !== normalized.winnerSide) {
      if (match.nextMatch?.results?.length) {
        throw conflict('A partida seguinte do mata-mata já tem resultado. Corrija ou apague aquele resultado primeiro.');
      }
    }

    if (previous) await tx.matchResult.update({ where: { id: previous.id }, data: { current: false } });
    const created = await tx.matchResult.create({
      data: {
        matchId,
        sets: normalized.sets,
        setsA: normalized.setsA,
        setsB: normalized.setsB,
        gamesA: normalized.gamesA,
        gamesB: normalized.gamesB,
        winnerSide: normalized.winnerSide,
        walkover: normalized.walkover,
        reason: payload.reason || null,
        recordedById: req.user.id,
      },
    });
    await tx.match.update({
      where: { id: matchId },
      data: { status: normalized.walkover ? 'WALKOVER' : 'FINISHED', winnerSide: normalized.winnerSide },
    });

    await afterResultChange(tx, match, normalized.winnerSide);

    await audit(req, {
      action: previous ? 'RESULT_CORRECTED' : 'RESULT_RECORDED',
      entity: 'Match',
      entityId: matchId,
      summary: previous ? `Resultado corrigido: ${payload.reason}` : 'Resultado lançado',
      details: { before: previous ? { sets: previous.sets, winnerSide: previous.winnerSide } : null, after: { sets: normalized.sets, winnerSide: normalized.winnerSide } },
    }, tx);
    return created;
  }, TX);
}

/** Apaga o resultado atual (mantido no histórico) e volta a partida para "a jogar". */
export async function clearResult(req, matchId, reason) {
  if (!reason) throw badRequest('Informe o motivo.');
  return req.db.$transaction(async (tx) => {
    await lockMatch(tx, matchId);
    const match = await tx.match.findUnique({
      where: { id: matchId },
      include: { results: { where: { current: true } }, stageCategory: { include: { stage: true } }, nextMatch: { include: { results: { where: { current: true } } } } },
    });
    if (!match) throw notFound('Partida');
    const previous = match.results[0];
    if (!previous) throw conflict('Esta partida não tem resultado.');
    if (match.nextMatch?.results?.length) {
      throw conflict('A partida seguinte do mata-mata já tem resultado. Apague aquele resultado primeiro.');
    }
    await tx.matchResult.update({ where: { id: previous.id }, data: { current: false, reason } });
    await tx.match.update({ where: { id: matchId }, data: { status: 'SCHEDULED', winnerSide: null } });
    await afterResultChange(tx, match, null);
    await audit(req, { action: 'RESULT_CLEARED', entity: 'Match', entityId: matchId, summary: `Resultado apagado: ${reason}` }, tx);
  }, TX);
}

async function afterResultChange(tx, match, winnerSide) {
  if (match.groupId) {
    await recomputeGroupStandings(tx, match.groupId);
    await assertQualifiersUnchanged(tx, match.stageCategoryId);
  }
  if (match.phase === 'KNOCKOUT' && match.nextMatchId) {
    const { sideA, sideB } = sidesOf(match);
    const winner = winnerSide === 'A' ? sideA[0] : winnerSide === 'B' ? sideB[0] : null;
    await tx.match.update({
      where: { id: match.nextMatchId },
      data: match.nextSide === 'A' ? { sideA1Id: winner } : { sideB1Id: winner },
    });
  }
  if (match.stageCategory.status === 'HOMOLOGATED') {
    await assignPoints(tx, match.stageCategoryId, { reuseSnapshot: true });
  }
}

// Se a chave do mata-mata já existe, uma correção na fase de grupos não pode mudar
// quem se classificou (a chave ficaria errada). Nesse caso a operação é desfeita.
async function assertQualifiersUnchanged(tx, stageCategoryId) {
  const koFirstRound = await tx.match.findMany({ where: { stageCategoryId, phase: 'KNOCKOUT', round: 1 } });
  if (!koFirstRound.length) return;
  const inBracket = new Set(koFirstRound.flatMap((m) => [m.sideA1Id, m.sideB1Id]).filter((x) => x !== null));
  const sc = await tx.stageCategory.findUnique({ where: { id: stageCategoryId } });
  const qualifiers = seedQualifiers(await groupStandingsSnapshot(tx, stageCategoryId), sc.qualifiersPerGroup);
  const same = qualifiers.length === inBracket.size && qualifiers.every((q) => inBracket.has(q.id));
  if (!same) {
    throw conflict(
      'Esta correção muda quem se classificou para o mata-mata. Desfaça a chave do mata-mata (antes de lançar resultados nela) e corrija novamente.'
    );
  }
}

/** Desfaz a chave do mata-mata, se nenhuma partida dela tiver resultado. */
export async function resetKnockout(req, stageCategoryId) {
  await req.db.$transaction(async (tx) => {
    const sc = await loadStageCategory(tx, stageCategoryId);
    if (sc.status !== 'KNOCKOUT_CONFIRMED') throw conflict('Não há chave de mata-mata para desfazer (ou a categoria já foi homologada).');
    const played = await tx.matchResult.count({ where: { match: { stageCategoryId, phase: 'KNOCKOUT' } } });
    if (played) throw conflict('O mata-mata já tem resultados lançados. Apague esses resultados antes de desfazer a chave.');
    await tx.match.deleteMany({ where: { stageCategoryId, phase: 'KNOCKOUT' } });
    await tx.stageCategory.update({
      where: { id: stageCategoryId },
      data: { status: sc.stage.format === 'KNOCKOUT' ? 'REGISTRATION' : 'GROUPS_CONFIRMED', knockoutConfirmedAt: null },
    });
    await audit(req, { action: 'RESET_KNOCKOUT', entity: 'StageCategory', entityId: stageCategoryId, summary: 'Chave do mata-mata desfeita' }, tx);
  }, TX);
}

/** Recalcula a classificação de todos os grupos (ex.: após mudar critérios de desempate). */
export async function recomputeAllStandings(tx, stageCategoryId) {
  const groups = await tx.group.findMany({ where: { stageCategoryId }, select: { id: true } });
  for (const g of groups) await recomputeGroupStandings(tx, g.id);
  const sc = await tx.stageCategory.findUnique({ where: { id: stageCategoryId } });
  if (sc.status === 'KNOCKOUT_CONFIRMED') await assertQualifiersUnchanged(tx, stageCategoryId);
  if (sc.status === 'HOMOLOGATED') await assignPoints(tx, stageCategoryId, { reuseSnapshot: true });
}

// ---------------------------------------------------------------------------
// Classificação final, homologação e ranking
// ---------------------------------------------------------------------------

export async function computeFinalStandings(tx, stageCategoryId) {
  const sc = await loadStageCategory(tx, stageCategoryId);
  const pending = await tx.match.count({
    where: { stageCategoryId, isBye: false, status: { notIn: ['FINISHED', 'WALKOVER', 'CANCELLED'] } },
  });
  const snapshot = await groupStandingsSnapshot(tx, stageCategoryId);
  let knockout = null;
  const koMatches = await tx.match.findMany({ where: { stageCategoryId, phase: 'KNOCKOUT' } });
  if (koMatches.length) {
    const rounds = Math.max(...koMatches.map((m) => m.round));
    knockout = {
      rounds,
      matches: koMatches.map((m) => ({ round: m.round, sideA: m.sideA1Id, sideB: m.sideB1Id, winnerSide: m.winnerSide, isBye: m.isBye })),
    };
  }
  const needsKnockout = sc.stage.format !== 'GROUPS' && sc.participantType !== 'ROTATING';
  const ready = pending === 0 && (!needsKnockout || koMatches.length > 0) && (snapshot.length > 0 || koMatches.length > 0);

  let placements = [];
  if (ready) {
    // somente mata-mata: não há grupos; quem não jogou a final é classificado pelo mata-mata
    placements = finalPlacements(snapshot, knockout);
    const overrides = Array.isArray(sc.placementOverrides) ? sc.placementOverrides : [];
    const byReg = new Map(overrides.map((o) => [o.registrationId, o.placement]));
    placements = placements
      .map((p) => ({ ...p, placement: byReg.get(p.id) ?? p.placement, overridden: byReg.has(p.id) }))
      .sort((a, b) => a.placement - b.placement);
  }
  const stats = new Map(snapshot.flatMap((g) => g.rows.map((r) => [r.id, r])));
  // vitórias/derrotas totais (grupos + mata-mata) por inscrição
  const all = await tx.match.findMany({
    where: { stageCategoryId, isBye: false, results: { some: { current: true } } },
    select: { sideA1Id: true, sideA2Id: true, sideB1Id: true, sideB2Id: true, winnerSide: true },
  });
  const record = new Map();
  for (const m of all) {
    const { sideA, sideB } = sidesOf(m);
    for (const [ids, side] of [[sideA, 'A'], [sideB, 'B']]) {
      for (const id of ids) {
        const r = record.get(id) || { wins: 0, losses: 0, played: 0 };
        r.played++;
        if (m.winnerSide === side) r.wins++;
        else r.losses++;
        record.set(id, r);
      }
    }
  }
  return { sc, ready, pending, placements, groupStats: stats, record };
}

async function assignPoints(tx, stageCategoryId, { reuseSnapshot = false } = {}) {
  const { sc, ready, pending, placements, record } = await computeFinalStandings(tx, stageCategoryId);
  if (!ready) throw conflict(pending ? `Ainda há ${pending} partida(s) sem resultado.` : 'A categoria ainda não tem classificação final.');

  let rule;
  if (reuseSnapshot) {
    const existing = await tx.athleteStagePoints.findFirst({ where: { stageCategoryId } });
    rule = existing?.scoringSnapshot;
  }
  if (!rule) {
    const rules = await tx.scoringRule.findMany();
    const picked = pickScoringRule(rules, {
      stageCategoryRuleId: sc.scoringRuleId,
      stageId: sc.stageId,
      circuitId: sc.stage.circuitId,
      categoryId: sc.categoryId,
    });
    rule = picked
      ? {
          id: picked.id, name: picked.name, placements: picked.placements, participationPoints: picked.participationPoints,
          pointsPerWin: picked.pointsPerWin, rounding: picked.rounding, minMatchesPlayed: picked.minMatchesPlayed,
        }
      : { id: null, name: 'Tabela padrão', placements: DEFAULT_PLACEMENTS, participationPoints: 0, pointsPerWin: 0, rounding: 'NONE', minMatchesPlayed: 0 };
  }

  const regs = await tx.registration.findMany({ where: { id: { in: placements.map((p) => p.id) } }, include: { pair: true } });
  const regById = new Map(regs.map((r) => [r.id, r]));
  await tx.athleteStagePoints.deleteMany({ where: { stageCategoryId } });
  const rows = [];
  for (const p of placements) {
    const reg = regById.get(p.id);
    const rec = record.get(p.id) || { wins: 0, losses: 0, played: 0 };
    const pts = pointsFor({ placement: p.placement, wins: rec.wins, played: rec.played }, rule);
    for (const athleteId of registrationAthleteIds(reg)) {
      rows.push({
        athleteId,
        stageCategoryId,
        registrationId: reg.id,
        circuitId: sc.stage.circuitId,
        categoryId: sc.categoryId,
        placement: p.placement,
        placementPoints: pts.placementPoints,
        participationPoints: pts.participationPoints,
        winPoints: pts.winPoints,
        totalPoints: pts.totalPoints,
        wins: rec.wins,
        losses: rec.losses,
        scoringSnapshot: rule,
      });
    }
  }
  await tx.athleteStagePoints.createMany({ data: rows });
  await recomputeRanking(tx, sc.stage.circuitId, sc.categoryId, { historyStageId: sc.stageId });
  return { rule, rows: rows.length };
}

export async function setPlacementOverrides(req, stageCategoryId, overrides) {
  return req.db.$transaction(async (tx) => {
    const sc = await loadStageCategory(tx, stageCategoryId);
    await tx.stageCategory.update({ where: { id: stageCategoryId }, data: { placementOverrides: overrides.length ? overrides : null } });
    if (sc.status === 'HOMOLOGATED') await assignPoints(tx, stageCategoryId, { reuseSnapshot: true });
    await audit(req, { action: 'UPDATE', entity: 'StageCategory', entityId: stageCategoryId, summary: 'Classificação final ajustada manualmente', details: { overrides } }, tx);
  }, TX);
}

export async function homologate(req, stageCategoryId) {
  return req.db.$transaction(async (tx) => {
    const sc = await loadStageCategory(tx, stageCategoryId);
    if (sc.status === 'HOMOLOGATED') throw conflict('Esta categoria já foi homologada.');
    if (sc.status === 'REGISTRATION') throw conflict('A categoria ainda não tem grupos nem chave.');
    const outcome = await assignPoints(tx, stageCategoryId);
    await tx.stageCategory.update({ where: { id: stageCategoryId }, data: { status: 'HOMOLOGATED', homologatedAt: new Date() } });
    await audit(req, {
      action: 'HOMOLOGATE', entity: 'StageCategory', entityId: stageCategoryId,
      summary: `${sc.category.name} da ${sc.stage.name} homologada (${outcome.rule.name})`,
    }, tx);
    return outcome;
  }, TX);
}

/** Reabre uma categoria homologada: retira os pontos e recalcula o ranking. */
export async function reopen(req, stageCategoryId, reason) {
  if (!reason) throw badRequest('Informe o motivo para reabrir.');
  return req.db.$transaction(async (tx) => {
    const sc = await loadStageCategory(tx, stageCategoryId);
    if (sc.status !== 'HOMOLOGATED') throw conflict('Esta categoria não está homologada.');
    const hasKo = await tx.match.count({ where: { stageCategoryId, phase: 'KNOCKOUT' } });
    await tx.athleteStagePoints.deleteMany({ where: { stageCategoryId } });
    await tx.stageCategory.update({
      where: { id: stageCategoryId },
      data: { status: hasKo ? 'KNOCKOUT_CONFIRMED' : 'GROUPS_CONFIRMED', homologatedAt: null },
    });
    await recomputeRanking(tx, sc.stage.circuitId, sc.categoryId, { historyStageId: sc.stageId });
    await audit(req, { action: 'REOPEN', entity: 'StageCategory', entityId: stageCategoryId, summary: `Homologação reaberta: ${reason}` }, tx);
  }, TX);
}

export async function recomputeRanking(tx, circuitId, categoryId, { historyStageId = null } = {}) {
  const circuit = await tx.circuit.findUnique({ where: { id: circuitId } });
  const points = await tx.athleteStagePoints.findMany({
    where: { circuitId, categoryId },
    include: { stageCategory: { select: { stageId: true } } },
  });
  const ranking = computeRanking(
    points.map((p) => ({
      athleteId: p.athleteId, stageId: p.stageCategory.stageId, totalPoints: p.totalPoints,
      placement: p.placement, wins: p.wins, losses: p.losses,
    })),
    circuit?.rankingConfig || {}
  );
  await tx.ranking.deleteMany({ where: { circuitId, categoryId } });
  if (ranking.length) {
    await tx.ranking.createMany({
      data: ranking.map((r) => ({
        circuitId, categoryId, athleteId: r.athleteId, position: r.position, totalPoints: r.totalPoints,
        stagesPlayed: r.stagesPlayed, wins: r.wins, losses: r.losses, bestPlacement: r.bestPlacement,
      })),
    });
  }
  if (historyStageId) {
    // uma foto por etapa: substitui a foto anterior da mesma etapa
    await tx.rankingHistory.deleteMany({ where: { circuitId, categoryId, stageId: historyStageId } });
    const ranked = ranking.filter((r) => r.position !== null);
    if (ranked.length) {
      await tx.rankingHistory.createMany({
        data: ranked.map((r) => ({ circuitId, categoryId, athleteId: r.athleteId, stageId: historyStageId, position: r.position, totalPoints: r.totalPoints })),
      });
    }
  }
  return ranking;
}
