// Mural "encontrar parceiro": o atleta publica "procuro dupla para quinta às 19h" e quem
// se interessar chama no WhatsApp. Quem publicou encerra pelo código; a arena modera.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { asyncHandler, parseId, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, ATTENDANTS } from '../middleware/auth.js';
import { normalizePhone, shortCode } from '../domain/booking.js';
import { zonedToUtc, utcToZoned, addDays } from '../domain/time.js';

export const LEVELS = { INICIANTE: 'Iniciante', INTERMEDIARIO: 'Intermediário', AVANCADO: 'Avançado' };
export const LOOKING_FOR = { DUPLA: 'Parceiro(a) de dupla', ADVERSARIOS: 'Dupla adversária', COMPLETAR: 'Completar o jogo', TREINO: 'Treinar junto' };
const MAX_ACTIVE_PER_PHONE = 3;
const MAX_DAYS_AHEAD = 30;
// o anúncio continua visível até 2 h depois do horário combinado
const GRACE_MS = 2 * 3600 * 1000;

const sportEnum = z.enum(['BEACH_TENNIS', 'BEACH_VOLLEYBALL', 'FOOTVOLLEY']);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD');
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário no formato HH:MM');

const limiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { message: 'Muitas tentativas. Aguarde alguns minutos.', code: 'TOO_MANY_ATTEMPTS' } },
  skip: () => process.env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

function present(p, tz, { withContact = true } = {}) {
  const z = utcToZoned(p.startsAt, tz);
  return {
    id: p.id, name: p.name, sport: p.sport, level: p.level, category: p.category, lookingFor: p.lookingFor,
    date: z.date, time: z.time, message: p.message, status: p.status, createdAt: p.createdAt,
    // o telefone só é publicado porque quem anunciou autorizou (consentimento obrigatório)
    whatsapp: withContact ? p.phone : undefined,
  };
}

// ---------------------------------------------------------------------------
// Portal
// ---------------------------------------------------------------------------
export const publicPartnersRouter = Router();

publicPartnersRouter.get('/meta', asyncHandler(async (req, res) => {
  const categories = await req.db.category.findMany({ where: { active: true }, select: { name: true, sport: true }, orderBy: { name: 'asc' } });
  res.json({ levels: LEVELS, lookingFor: LOOKING_FOR, sports: req.arena.sports, categories });
}));

publicPartnersRouter.get('/', validate(z.object({ sport: sportEnum.optional(), level: z.enum(Object.keys(LEVELS)).optional(), date: dateStr.optional() }), 'query'), asyncHandler(async (req, res) => {
  const { sport, level, date } = req.validatedQuery;
  const tz = req.arena.timezone;
  const where = { status: 'ACTIVE', startsAt: { gt: new Date(Date.now() - GRACE_MS) } };
  if (sport) where.sport = sport;
  if (level) where.level = level;
  if (date) where.startsAt = { gte: zonedToUtc(date, '00:00', tz), lt: zonedToUtc(addDays(date, 1), '00:00', tz), gt: where.startsAt.gt };
  const list = await req.db.partnerPost.findMany({ where, orderBy: { startsAt: 'asc' }, take: 200 });
  res.json(list.map((p) => present(p, tz)));
}));

publicPartnersRouter.post('/', limiter, validate(z.object({
  name: z.string().trim().min(2, 'Informe seu nome').max(60),
  phone: z.string().trim().min(8, 'Informe seu WhatsApp com DDD').max(25),
  sport: sportEnum,
  level: z.enum(Object.keys(LEVELS)),
  category: z.string().trim().max(60).optional(),
  lookingFor: z.enum(Object.keys(LOOKING_FOR)),
  date: dateStr,
  time: timeStr,
  message: z.string().trim().max(280).optional(),
  consent: z.literal(true, { message: 'Autorize mostrar seu WhatsApp no mural para publicar.' }),
})), asyncHandler(async (req, res) => {
  const b = req.body;
  const tz = req.arena.timezone;
  if (!(req.arena.sports || []).includes(b.sport)) throw badRequest('Esta arena não tem esse esporte.');
  const startsAt = zonedToUtc(b.date, b.time, tz);
  const now = new Date();
  if (startsAt <= now) throw badRequest('Escolha um dia e horário que ainda não passaram.');
  if (startsAt > new Date(now.getTime() + MAX_DAYS_AHEAD * 86400000)) throw badRequest(`Anúncios podem ser feitos até ${MAX_DAYS_AHEAD} dias à frente.`);
  const phone = normalizePhone(b.phone);
  const active = await req.db.partnerPost.count({ where: { phone, status: 'ACTIVE', startsAt: { gt: now } } });
  if (active >= MAX_ACTIVE_PER_PHONE) throw conflict(`Você já tem ${active} anúncios abertos. Encerre um para publicar outro.`);
  const post = await req.db.partnerPost.create({
    data: {
      code: shortCode(10), name: b.name, phone, sport: b.sport, level: b.level, category: b.category || null,
      lookingFor: b.lookingFor, startsAt, message: b.message || null,
    },
  });
  res.status(201).json({ ...present(post, tz), code: post.code });
}));

async function byCode(req) {
  const post = await req.db.partnerPost.findFirst({ where: { code: String(req.params.code).toUpperCase() } });
  if (!post) throw notFound('Anúncio');
  return post;
}

publicPartnersRouter.get('/mine/:code', asyncHandler(async (req, res) => {
  res.json(present(await byCode(req), req.arena.timezone));
}));

// "Já encontrei": quem publicou tira o anúncio do mural
publicPartnersRouter.post('/mine/:code/close', limiter, asyncHandler(async (req, res) => {
  const post = await byCode(req);
  if (post.status !== 'ACTIVE') throw conflict('Este anúncio já saiu do mural.');
  const updated = await req.db.partnerPost.update({ where: { id: post.id }, data: { status: 'CLOSED' } });
  res.json(present(updated, req.arena.timezone));
}));

// ---------------------------------------------------------------------------
// Painel: moderação
// ---------------------------------------------------------------------------
export const adminPartnersRouter = Router();

adminPartnersRouter.get('/', asyncHandler(async (req, res) => {
  const tz = req.arena.timezone;
  const list = await req.db.partnerPost.findMany({
    where: { startsAt: { gt: new Date(Date.now() - 7 * 86400000) } }, orderBy: { startsAt: 'asc' }, take: 300,
  });
  res.json(list.map((p) => present(p, tz)));
}));

adminPartnersRouter.delete('/:id', requireRole(ATTENDANTS), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const post = await req.db.partnerPost.findUnique({ where: { id } });
  if (!post) throw notFound('Anúncio');
  await req.db.partnerPost.update({ where: { id }, data: { status: 'REMOVED' } });
  await audit(req, { action: 'DELETE', entity: 'PartnerPost', entityId: id, summary: `Anúncio de ${post.name} removido do mural` });
  res.status(204).end();
}));
