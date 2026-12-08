// Isolamento entre arenas. forArena(arenaId) devolve um cliente Prisma que:
//  - acrescenta "arenaId = X" a toda leitura, atualização e exclusão dos modelos da arena;
//  - grava arenaId em toda criação.
// Assim, mesmo que uma rota receba o id de um registro de outra arena, ele simplesmente
// "não existe" para quem está logado nesta arena.
import { prisma } from './prisma.js';
import { notFound, badRequest } from './http.js';

export const TENANT_MODELS = new Set([
  'Season', 'Circuit', 'Category', 'Athlete', 'Pair', 'Stage', 'StageCategory', 'Registration', 'Group',
  'Match', 'MatchResult', 'GroupStanding', 'ScoringRule', 'AthleteStagePoints', 'Ranking', 'RankingHistory',
  'Court', 'CourtHours', 'CourtBlock', 'Booking', 'MenuCategory', 'MenuItem', 'Order',
  'WaitlistEntry', 'PartnerPost', 'CashEntry', 'CashClosing',
]);

const WHERE_OPS = new Set([
  'findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate',
  'groupBy', 'update', 'updateMany', 'delete', 'deleteMany',
]);

const clients = new Map();

export function forArena(arenaId) {
  if (!Number.isInteger(arenaId) || arenaId <= 0) throw new Error('arenaId inválido para o cliente da arena');
  if (clients.has(arenaId)) return clients.get(arenaId);
  const client = prisma.$extends({
    name: `arena-${arenaId}`,
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!TENANT_MODELS.has(model)) return query(args);
          const a = { ...(args || {}) };
          if (WHERE_OPS.has(operation)) {
            a.where = { ...(a.where || {}), arenaId };
          } else if (operation === 'create') {
            a.data = { ...a.data, arenaId };
          } else if (operation === 'createMany' || operation === 'createManyAndReturn') {
            a.data = (Array.isArray(a.data) ? a.data : [a.data]).map((d) => ({ ...d, arenaId }));
          } else if (operation === 'upsert') {
            a.where = { ...a.where, arenaId };
            a.create = { ...a.create, arenaId };
          }
          return query(a);
        },
      },
    },
  });
  clients.set(arenaId, client);
  return client;
}

/** Confirma que todos os ids pertencem à arena (para ligações em tabelas sem arenaId). */
export async function assertOwnedIds(delegate, ids, label) {
  const unique = [...new Set((ids || []).filter((x) => x !== null && x !== undefined))];
  if (!unique.length) return;
  const found = await delegate.count({ where: { id: { in: unique } } });
  if (found !== unique.length) throw badRequest(`${label} não encontrado(a) nesta arena.`);
}

export async function assertOwnedId(delegate, id, label) {
  if (id === null || id === undefined) return;
  const found = await delegate.count({ where: { id } });
  if (!found) throw notFound(label);
}
