import { prisma } from './prisma.js';

/**
 * Registra uma ação administrativa (na arena da requisição, ou na plataforma).
 * Aceita um client de transação (tx) para gravar junto com a operação; fora de transação,
 * uma falha no log nunca derruba a operação principal.
 */
export async function audit(req, { action, entity, entityId, summary, details, arenaId }, tx = null) {
  const impersonated = req?.user?.impersonatedBy;
  const data = {
    arenaId: arenaId ?? req?.arenaId ?? null,
    userId: req?.user?.id ?? null,
    action,
    entity,
    entityId: entityId !== undefined && entityId !== null ? String(entityId) : null,
    summary: impersonated ? `[suporte] ${summary ?? ''}`.trim() : summary ?? null,
    details: details ?? undefined,
    ip: req?.ip ?? null,
  };
  if (tx) return tx.auditLog.create({ data });
  try {
    return await prisma.auditLog.create({ data });
  } catch (err) {
    console.error('Falha ao registrar auditoria', err);
    return null;
  }
}
