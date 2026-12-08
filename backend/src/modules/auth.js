import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler, HttpError } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { authenticate, signToken, ROLES } from '../middleware/auth.js';
import { findArenaForRequest, isArenaBlocked } from '../middleware/arena.js';

const router = Router();

// troca de senha vale para qualquer usuário logado (arena ou plataforma), mas nunca durante o suporte
async function authenticateAny(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.split(' ')[1];
  try {
    const payload = jwt.verify(token || '', env.jwtSecret);
    if (payload.imp) throw new Error('suporte');
    const user = await prisma.adminUser.findUnique({ where: { id: Number(payload.sub) } });
    if (!user || !user.active) throw new Error('inativo');
    req.user = user;
    req.arenaId = user.arenaId;
    next();
  } catch {
    next(new HttpError(401, 'Faça login para continuar.', { code: 'UNAUTHENTICATED' }));
  }
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { message: 'Muitas tentativas de login. Aguarde alguns minutos.', code: 'TOO_MANY_ATTEMPTS' } },
  // nos testes automatizados o limite é desligado (há um teste específico que o liga)
  skip: () => process.env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
  password: z.string().min(1, 'Informe a senha'),
});

router.post(
  '/login',
  loginLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const user = await prisma.adminUser.findUnique({ where: { email } });
    // mesma mensagem para e-mail inexistente e senha errada
    const ok = user && user.active && (await bcrypt.compare(password, user.passwordHash));
    if (!ok) throw new HttpError(401, 'E-mail ou senha incorretos.', { code: 'INVALID_CREDENTIALS' });

    const hostArena = await findArenaForRequest(req);
    let arena = null;
    if (user.role !== ROLES.SUPERADMIN) {
      // usuário de arena só entra pelo endereço da própria arena
      if (hostArena && hostArena.id !== user.arenaId) {
        throw new HttpError(401, 'E-mail ou senha incorretos.', { code: 'INVALID_CREDENTIALS' });
      }
      arena = await prisma.arena.findUnique({ where: { id: user.arenaId } });
      if (isArenaBlocked(arena)) {
        throw new HttpError(403, 'O acesso desta arena está suspenso. Fale com o suporte da plataforma.', { code: 'ARENA_SUSPENDED' });
      }
    }
    await prisma.adminUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    req.user = user;
    await audit(req, {
      action: 'LOGIN', entity: 'AdminUser', entityId: user.id, arenaId: user.arenaId,
      summary: `${user.name} entrou no ${user.role === ROLES.SUPERADMIN ? 'painel da plataforma' : 'painel'}`,
    });
    res.json({
      token: signToken(user),
      user: { id: user.id, name: user.name, email: user.email, role: user.role, arenaId: user.arenaId },
      arena: arena ? { id: arena.id, slug: arena.slug, name: arena.name } : null,
    });
  })
);

// Sessão dentro de uma arena (inclui superadmin dando suporte)
router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const { arena } = req;
    res.json({
      user: req.user,
      arena: {
        id: arena.id, slug: arena.slug, name: arena.name, logoUrl: arena.logoUrl, primaryColor: arena.primaryColor,
        secondaryColor: arena.secondaryColor, accentColor: arena.accentColor, modules: arena.modules, sports: arena.sports,
        status: arena.status, instagram: arena.instagram, whatsapp: arena.whatsapp, timezone: arena.timezone,
      },
    });
  })
);

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'A nova senha precisa ter pelo menos 8 caracteres'),
});

router.put(
  '/me/password',
  authenticateAny,
  validate(passwordSchema),
  asyncHandler(async (req, res) => {
    const user = await prisma.adminUser.findUnique({ where: { id: req.user.id } });
    if (!(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) {
      throw new HttpError(400, 'A senha atual não confere.');
    }
    await prisma.adminUser.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(req.body.newPassword, 12) },
    });
    await audit(req, { action: 'UPDATE', entity: 'AdminUser', entityId: user.id, summary: 'Senha alterada' });
    res.json({ ok: true });
  })
);

export default router;
