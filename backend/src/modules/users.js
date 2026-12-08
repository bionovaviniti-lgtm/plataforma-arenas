// Usuários do painel da arena (gerenciados pelo administrador da arena)
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler, parseId, HttpError, notFound } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, ROLES } from '../middleware/auth.js';

const router = Router();
router.use(requireRole(ROLES.ADMIN));

const select = { id: true, name: true, email: true, role: true, active: true, lastLoginAt: true, createdAt: true };
// o papel SUPERADMIN nunca é atribuído por uma arena
const roleEnum = z.enum(['ADMIN', 'ORGANIZER', 'RESULTS_OPERATOR', 'ATTENDANT']);

const createSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome'),
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
  password: z.string().min(8, 'A senha precisa ter pelo menos 8 caracteres'),
  role: roleEnum,
});
const updateSchema = z.object({
  name: z.string().trim().min(2).optional(),
  role: roleEnum.optional(),
  active: z.boolean().optional(),
  password: z.string().min(8).optional(),
});

router.get('/', asyncHandler(async (req, res) => {
  res.json(await prisma.adminUser.findMany({ where: { arenaId: req.arenaId }, select, orderBy: { name: 'asc' } }));
}));

router.post('/', validate(createSchema), asyncHandler(async (req, res) => {
  const { password, ...data } = req.body;
  const user = await prisma.adminUser.create({
    data: { ...data, arenaId: req.arenaId, passwordHash: await bcrypt.hash(password, 12) },
    select,
  });
  await audit(req, { action: 'CREATE', entity: 'AdminUser', entityId: user.id, summary: `Usuário ${user.email} criado` });
  res.status(201).json(user);
}));

router.put('/:id', validate(updateSchema), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const target = await prisma.adminUser.findFirst({ where: { id, arenaId: req.arenaId } });
  if (!target) throw notFound('Usuário');
  if (id === req.user.id && (req.body.active === false || (req.body.role && req.body.role !== 'ADMIN'))) {
    throw new HttpError(400, 'Você não pode desativar ou rebaixar o próprio usuário.');
  }
  const { password, ...data } = req.body;
  if (password) data.passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.adminUser.update({ where: { id }, data, select });
  await audit(req, {
    action: 'UPDATE', entity: 'AdminUser', entityId: id, summary: `Usuário ${user.email} atualizado`,
    details: { fields: Object.keys(req.body) },
  });
  res.json(user);
}));

export default router;
