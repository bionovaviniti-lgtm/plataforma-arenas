// Cardápio e pedidos: rotas do painel (bar/cozinha) e do portal (cliente pede pelo celular).
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { asyncHandler, parseId, notFound, conflict, badRequest } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { validate } from '../middleware/validate.js';
import { requireRole, ATTENDANTS, ROLES } from '../middleware/auth.js';
import { shortCode, normalizePhone } from '../domain/booking.js';
import { utcToZoned, zonedToUtc, addDays } from '../domain/time.js';
import { optionalText, paymentMethodSchema } from './common.js';

const TX = { timeout: 20000, maxWait: 10000 };
const ORDER_FLOW = {
  RECEIVED: ['PREPARING', 'READY', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};
const STATUS_LABEL = { RECEIVED: 'recebido', PREPARING: 'em preparo', READY: 'pronto', DELIVERED: 'entregue', CANCELLED: 'cancelado' };

const itemsSchema = z
  .array(z.object({
    menuItemId: z.number().int().positive(),
    quantity: z.number().int().min(1).max(50),
    notes: z.string().trim().max(200).optional(),
  }))
  .min(1, 'Escolha pelo menos um item')
  .max(30);

/** Cria o pedido calculando preços no servidor (o valor enviado pelo navegador é ignorado). */
async function createOrder(db, arena, input, source) {
  return db.$transaction(async (tx) => {
    const ids = [...new Set(input.items.map((i) => i.menuItemId))];
    const menuItems = await tx.menuItem.findMany({ where: { id: { in: ids } }, include: { category: true } });
    const byId = new Map(menuItems.map((m) => [m.id, m]));
    for (const i of input.items) {
      const m = byId.get(i.menuItemId);
      if (!m) throw badRequest('Um dos itens não existe mais no cardápio.');
      if (!m.available || !m.category.active) throw conflict(`${m.name} está indisponível no momento.`);
    }
    const lines = input.items.map((i) => {
      const m = byId.get(i.menuItemId);
      return { menuItemId: m.id, name: m.name, unitPriceCents: m.priceCents, quantity: i.quantity, notes: i.notes || null };
    });
    const totalCents = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
    // numeração sequencial por arena (a linha da arena é travada pelo update)
    const { orderSeq } = await tx.arena.update({ where: { id: arena.id }, data: { orderSeq: { increment: 1 } }, select: { orderSeq: true } });
    return tx.order.create({
      data: {
        number: orderSeq,
        code: shortCode(10),
        customerName: input.customerName,
        customerPhone: input.customerPhone ? normalizePhone(input.customerPhone) : null,
        location: input.location,
        notes: input.notes || null,
        totalCents,
        source,
        items: { create: lines },
      },
      include: { items: true },
    });
  }, TX);
}

// ---------------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------------
export const adminMenuRouter = Router();

const categorySchema = z.object({
  name: z.string().trim().min(1).max(60),
  order: z.number().int().min(0).optional(),
  active: z.boolean().optional(),
});

adminMenuRouter.get('/categories', asyncHandler(async (req, res) => {
  res.json(await req.db.menuCategory.findMany({
    orderBy: [{ order: 'asc' }, { name: 'asc' }],
    include: { items: { orderBy: [{ order: 'asc' }, { name: 'asc' }] } },
  }));
}));

adminMenuRouter.post('/categories', requireRole(ROLES.ADMIN), validate(categorySchema), asyncHandler(async (req, res) => {
  const cat = await req.db.menuCategory.create({ data: req.body });
  await audit(req, { action: 'CREATE', entity: 'MenuCategory', entityId: cat.id, summary: `Categoria do cardápio ${cat.name} criada` });
  res.status(201).json(cat);
}));

adminMenuRouter.put('/categories/:id', requireRole(ROLES.ADMIN), validate(categorySchema.partial()), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const cat = await req.db.menuCategory.update({ where: { id }, data: req.body });
  await audit(req, { action: 'UPDATE', entity: 'MenuCategory', entityId: id, summary: `Categoria do cardápio ${cat.name} atualizada` });
  res.json(cat);
}));

adminMenuRouter.delete('/categories/:id', requireRole(ROLES.ADMIN), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (await req.db.menuItem.count({ where: { categoryId: id } })) throw conflict('Remova ou mova os itens desta categoria primeiro.');
  await req.db.menuCategory.delete({ where: { id } });
  await audit(req, { action: 'DELETE', entity: 'MenuCategory', entityId: id, summary: 'Categoria do cardápio excluída' });
  res.status(204).end();
}));

const itemSchema = z.object({
  categoryId: z.number().int().positive(),
  name: z.string().trim().min(1).max(80),
  description: optionalText,
  priceCents: z.number().int().min(0).max(10_000_000),
  imageUrl: optionalText,
  available: z.boolean().optional(),
  order: z.number().int().min(0).optional(),
});

async function assertCategory(req, categoryId) {
  if (categoryId && !(await req.db.menuCategory.count({ where: { id: categoryId } }))) throw notFound('Categoria do cardápio');
}

adminMenuRouter.post('/items', requireRole(ROLES.ADMIN), validate(itemSchema), asyncHandler(async (req, res) => {
  await assertCategory(req, req.body.categoryId);
  const item = await req.db.menuItem.create({ data: req.body });
  await audit(req, { action: 'CREATE', entity: 'MenuItem', entityId: item.id, summary: `Item ${item.name} criado` });
  res.status(201).json(item);
}));

// Disponibilidade pode ser trocada pelo atendente (ex.: acabou o produto)
adminMenuRouter.put('/items/:id', requireRole(ATTENDANTS), validate(itemSchema.partial()), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  if (req.user.role === ROLES.ATTENDANT && Object.keys(req.body).some((k) => k !== 'available')) {
    throw conflict('O atendimento só pode marcar itens como disponíveis ou esgotados.');
  }
  await assertCategory(req, req.body.categoryId);
  const item = await req.db.menuItem.update({ where: { id }, data: req.body });
  await audit(req, { action: 'UPDATE', entity: 'MenuItem', entityId: id, summary: `Item ${item.name} atualizado`, details: req.body });
  res.json(item);
}));

adminMenuRouter.delete('/items/:id', requireRole(ROLES.ADMIN), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const item = await req.db.menuItem.delete({ where: { id } }); // pedidos antigos guardam nome e preço
  await audit(req, { action: 'DELETE', entity: 'MenuItem', entityId: id, summary: `Item ${item.name} excluído` });
  res.status(204).end();
}));

// Pedidos: por padrão os do dia; ?active=true traz só os que ainda não foram entregues/cancelados
adminMenuRouter.get('/orders', validate(z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.enum(['RECEIVED', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED']).optional(),
  active: z.enum(['true', 'false']).optional(),
}), 'query'), asyncHandler(async (req, res) => {
  const tz = req.arena.timezone;
  const date = req.validatedQuery.date || utcToZoned(new Date(), tz).date;
  const where = { createdAt: { gte: zonedToUtc(date, '00:00', tz), lt: zonedToUtc(addDays(date, 1), '00:00', tz) } };
  if (req.validatedQuery.status) where.status = req.validatedQuery.status;
  if (req.validatedQuery.active === 'true') where.status = { in: ['RECEIVED', 'PREPARING', 'READY'] };
  const orders = await req.db.order.findMany({ where, include: { items: true }, orderBy: { createdAt: 'asc' } });
  const totals = orders.filter((o) => o.status !== 'CANCELLED').reduce(
    (acc, o) => ({ count: acc.count + 1, totalCents: acc.totalCents + o.totalCents, paidCents: acc.paidCents + (o.paid ? o.totalCents : 0) }),
    { count: 0, totalCents: 0, paidCents: 0 }
  );
  res.json({ date, totals, orders });
}));

adminMenuRouter.post('/orders', requireRole(ATTENDANTS), validate(z.object({
  customerName: z.string().trim().min(1).max(80),
  location: z.string().trim().min(1).max(40),
  notes: z.string().trim().max(300).optional(),
  items: itemsSchema,
  // balcão: já pode lançar recebido
  paid: z.boolean().optional(),
  paymentMethod: paymentMethodSchema.optional(),
})), asyncHandler(async (req, res) => {
  const { paid, paymentMethod, ...input } = req.body;
  let order = await createOrder(req.db, req.arena, input, 'ADMIN');
  if (paid) {
    order = await req.db.order.update({
      where: { id: order.id }, data: { paid: true, paymentMethod: paymentMethod || 'OUTRO', paidAt: new Date() }, include: { items: true },
    });
  }
  await audit(req, { action: 'CREATE', entity: 'Order', entityId: order.id, summary: `Pedido #${order.number} lançado no balcão` });
  res.status(201).json(order);
}));

adminMenuRouter.put('/orders/:id/status', requireRole(ATTENDANTS), validate(z.object({
  status: z.enum(['PREPARING', 'READY', 'DELIVERED', 'CANCELLED']),
  reason: z.string().trim().max(200).optional(),
})), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const order = await req.db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id} FOR UPDATE`;
    const current = await tx.order.findUnique({ where: { id } });
    if (!current) throw notFound('Pedido');
    if (!ORDER_FLOW[current.status].includes(req.body.status)) {
      throw conflict(`Um pedido ${STATUS_LABEL[current.status]} não pode passar para ${STATUS_LABEL[req.body.status]}.`);
    }
    return tx.order.update({
      where: { id },
      data: { status: req.body.status, cancelReason: req.body.status === 'CANCELLED' ? req.body.reason || null : null },
      include: { items: true },
    });
  }, TX);
  await audit(req, { action: 'UPDATE', entity: 'Order', entityId: id, summary: `Pedido #${order.number}: ${STATUS_LABEL[order.status]}` });
  res.json(order);
}));

adminMenuRouter.put('/orders/:id/payment', requireRole(ATTENDANTS), validate(z.object({
  paid: z.boolean(),
  paymentMethod: paymentMethodSchema.optional(),
})), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const current = await req.db.order.findUnique({ where: { id } });
  if (!current) throw notFound('Pedido');
  if (req.body.paid && current.status === 'CANCELLED') throw conflict('Pedido cancelado não pode ser recebido.');
  const order = await req.db.order.update({
    where: { id },
    data: {
      paid: req.body.paid,
      paymentMethod: req.body.paid ? req.body.paymentMethod || current.paymentMethod || 'OUTRO' : null,
      // a data do recebimento é a que entra no caixa; receber de novo não muda o dia
      paidAt: req.body.paid ? current.paidAt || new Date() : null,
    },
    include: { items: true },
  });
  await audit(req, { action: 'UPDATE', entity: 'Order', entityId: id, summary: `Pedido #${order.number} ${order.paid ? 'pago' : 'marcado como não pago'}` });
  res.json(order);
}));

// ---------------------------------------------------------------------------
// Portal
// ---------------------------------------------------------------------------
export const publicMenuRouter = Router();

const orderLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { message: 'Muitos pedidos em pouco tempo. Aguarde alguns minutos.', code: 'TOO_MANY_ATTEMPTS' } },
  // nos testes automatizados o limite é desligado (há um teste específico que o liga)
  skip: () => process.env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMIT,
});

publicMenuRouter.get('/', asyncHandler(async (req, res) => {
  const categories = await req.db.menuCategory.findMany({
    where: { active: true },
    orderBy: [{ order: 'asc' }, { name: 'asc' }],
    include: {
      items: {
        where: { available: true },
        orderBy: [{ order: 'asc' }, { name: 'asc' }],
        select: { id: true, name: true, description: true, priceCents: true, imageUrl: true },
      },
    },
  });
  res.json({
    ordersEnabled: req.arena.menuSettings?.ordersEnabled !== false,
    categories: categories.filter((c) => c.items.length).map((c) => ({ id: c.id, name: c.name, items: c.items })),
  });
}));

publicMenuRouter.post('/orders', orderLimiter, validate(z.object({
  customerName: z.string().trim().min(2, 'Informe seu nome').max(80),
  customerPhone: z.string().trim().max(25).optional(),
  location: z.string().trim().min(1, 'Informe a mesa ou quadra').max(40),
  notes: z.string().trim().max(300).optional(),
  items: itemsSchema,
})), asyncHandler(async (req, res) => {
  if (req.arena.menuSettings?.ordersEnabled === false) throw conflict('A arena não está recebendo pedidos pelo celular agora.');
  const order = await createOrder(req.db, req.arena, req.body, 'ONLINE');
  res.status(201).json(presentPublicOrder(order));
}));

function presentPublicOrder(o) {
  return {
    code: o.code, number: o.number, status: o.status, location: o.location, totalCents: o.totalCents, createdAt: o.createdAt,
    items: o.items.map((i) => ({ name: i.name, quantity: i.quantity, unitPriceCents: i.unitPriceCents, notes: i.notes })),
  };
}

publicMenuRouter.get('/orders/:code', asyncHandler(async (req, res) => {
  const order = await req.db.order.findFirst({ where: { code: String(req.params.code).toUpperCase() }, include: { items: true } });
  if (!order) throw notFound('Pedido');
  res.json(presentPublicOrder(order));
}));
