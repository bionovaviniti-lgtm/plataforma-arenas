import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { forArena } from '../lib/tenant.js';
import { HttpError } from '../lib/http.js';
import { findArenaForRequest, isArenaBlocked } from './arena.js';

export const ROLES = {
  SUPERADMIN: 'SUPERADMIN',
  ADMIN: 'ADMIN',
  ORGANIZER: 'ORGANIZER',
  RESULTS_OPERATOR: 'RESULTS_OPERATOR',
  ATTENDANT: 'ATTENDANT',
};

// O SUPERADMIN, quando entra numa arena para dar suporte, age como ADMIN dela.
// Quem pode gerenciar torneios e cadastros
export const MANAGERS = [ROLES.ADMIN, ROLES.ORGANIZER];
// Quem pode lançar e corrigir resultados
export const SCORERS = [ROLES.ADMIN, ROLES.ORGANIZER, ROLES.RESULTS_OPERATOR];
// Quem atende agenda e pedidos
export const ATTENDANTS = [ROLES.ADMIN, ROLES.ATTENDANT, ROLES.ORGANIZER];

/** arenaId: arena em que o token atua; impersonatedBy: id do superadmin que entrou na arena. */
export function signToken(user, { arenaId = user.arenaId ?? null, impersonatedBy = null, expiresIn = env.jwtExpiresIn } = {}) {
  return jwt.sign({ sub: user.id, arenaId, imp: impersonatedBy }, env.jwtSecret, { expiresIn });
}

async function loadSession(req) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Faça login para continuar.', { code: 'UNAUTHENTICATED' });
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new HttpError(401, 'Sua sessão expirou. Faça login novamente.', { code: 'INVALID_TOKEN' });
  }
  // usuário e papel sempre conferidos no banco (o token não é a fonte da verdade)
  const user = await prisma.adminUser.findUnique({
    where: { id: Number(payload.sub) },
    select: { id: true, name: true, email: true, role: true, active: true, arenaId: true },
  });
  if (!user || !user.active) throw new HttpError(401, 'Usuário inativo ou removido.', { code: 'INACTIVE_USER' });
  return { user, payload };
}

// Área da plataforma (somente SUPERADMIN)
export async function authenticatePlatform(req, _res, next) {
  try {
    const { user, payload } = await loadSession(req);
    if (user.role !== ROLES.SUPERADMIN || payload.arenaId) {
      throw new HttpError(403, 'Acesso restrito ao administrador da plataforma.', { code: 'FORBIDDEN' });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

// Área administrativa da arena
export async function authenticate(req, _res, next) {
  try {
    const { user, payload } = await loadSession(req);
    let arenaId;
    let role = user.role;
    if (user.role === ROLES.SUPERADMIN) {
      if (!payload.arenaId) throw new HttpError(403, 'Escolha uma arena no painel da plataforma para entrar.', { code: 'NO_ARENA' });
      arenaId = Number(payload.arenaId);
      role = ROLES.ADMIN; // suporte: age como administrador da arena
    } else {
      arenaId = user.arenaId;
      if (payload.arenaId !== arenaId) throw new HttpError(401, 'Sessão inválida. Faça login novamente.', { code: 'INVALID_TOKEN' });
    }
    const arena = await prisma.arena.findUnique({ where: { id: arenaId } });
    if (!arena) throw new HttpError(401, 'Arena não encontrada.', { code: 'ARENA_NOT_FOUND' });
    if (isArenaBlocked(arena) && user.role !== ROLES.SUPERADMIN) {
      throw new HttpError(403, 'O acesso desta arena está suspenso. Fale com o suporte da plataforma.', { code: 'ARENA_SUSPENDED' });
    }
    // o token de uma arena não vale no endereço de outra
    const hostArena = await findArenaForRequest(req);
    if (hostArena && hostArena.id !== arenaId) {
      throw new HttpError(403, 'Esta sessão pertence a outra arena.', { code: 'WRONG_ARENA' });
    }
    req.user = { ...user, role, realRole: user.role, impersonatedBy: payload.imp || null };
    req.arena = arena;
    req.arenaId = arenaId;
    req.db = forArena(arenaId);
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles) {
  const allowed = roles.flat();
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Faça login para continuar.'));
    if (!allowed.includes(req.user.role)) {
      return next(new HttpError(403, 'Seu perfil não tem permissão para esta ação.', { code: 'FORBIDDEN' }));
    }
    next();
  };
}
