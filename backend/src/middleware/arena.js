// Descobre de qual arena é a requisição (subdomínio, domínio próprio ou cabeçalho X-Arena).
import { prisma } from '../lib/prisma.js';
import { forArena } from '../lib/tenant.js';
import { env } from '../config/env.js';
import { HttpError } from '../lib/http.js';

const BLOCKED = ['SUSPENDED', 'CANCELLED'];

export function slugFromHost(host) {
  if (!host) return null;
  const hostname = host.split(':')[0].toLowerCase();
  const base = env.platformDomain;
  if (base && hostname.endsWith(`.${base}`)) {
    const sub = hostname.slice(0, -(base.length + 1));
    if (sub && !sub.includes('.') && !env.reservedSubdomains.includes(sub)) return sub;
  }
  return null;
}

export async function findArenaForRequest(req) {
  const header = req.headers['x-arena'];
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const slug = (typeof header === 'string' && header.trim().toLowerCase()) || slugFromHost(host);
  if (slug) return prisma.arena.findUnique({ where: { slug } });
  if (host) {
    const hostname = String(host).split(':')[0].toLowerCase();
    return prisma.arena.findUnique({ where: { customDomain: hostname } });
  }
  return null;
}

// Portal público: exige uma arena válida e ativa.
export async function resolvePublicArena(req, _res, next) {
  try {
    const arena = await findArenaForRequest(req);
    if (!arena) throw new HttpError(404, 'Arena não encontrada.', { code: 'ARENA_NOT_FOUND' });
    if (BLOCKED.includes(arena.status)) {
      throw new HttpError(403, 'Esta arena está temporariamente indisponível.', { code: 'ARENA_UNAVAILABLE' });
    }
    req.arena = arena;
    req.arenaId = arena.id;
    req.db = forArena(arena.id);
    next();
  } catch (err) {
    next(err);
  }
}

export const isArenaBlocked = (arena) => BLOCKED.includes(arena.status);

// Bloqueia módulos não contratados pela arena
/** Libera a rota se a arena tiver o módulo (ou qualquer um da lista). */
export function requireModule(name) {
  const names = Array.isArray(name) ? name : [name];
  const labels = { tournaments: 'torneios', bookings: 'agendamento', menu: 'cardápio' };
  return (req, _res, next) => {
    const modules = req.arena?.modules || {};
    if (!names.some((n) => modules[n])) {
      return next(new HttpError(403, `O módulo de ${names.map((n) => labels[n] || n).join(' ou ')} não está ativo para esta arena.`, { code: 'MODULE_DISABLED' }));
    }
    next();
  };
}
