import { z } from 'zod';

// Campos reutilizados nos schemas de validação
export const optionalText = z
  .string()
  .trim()
  .max(5000)
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

// null e '' precisam vir antes da coerção: z.coerce.date(null) vira 01/01/1970.
export const optionalDate = z
  .union([z.null(), z.literal(''), z.coerce.date()])
  .transform((v) => (v === '' ? null : v))
  .refine((v) => v === null || !Number.isNaN(v.getTime()), 'Data inválida')
  .optional();

// Formas de pagamento aceitas no caixa (as mesmas em reservas, pedidos e lançamentos)
export const PAYMENT_METHODS = ['PIX', 'DINHEIRO', 'CARTAO_CREDITO', 'CARTAO_DEBITO', 'OUTRO'];
export const paymentMethodSchema = z.enum(PAYMENT_METHODS, { message: 'Forma de pagamento inválida' });

export const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor no formato #RRGGBB');

export const tiebreakersSchema = z
  .array(z.enum(['WINS', 'POINTS', 'LOSSES', 'SET_DIFF', 'GAME_DIFF', 'SETS_WON', 'GAMES_WON', 'SET_RATIO', 'GAME_RATIO', 'HEAD_TO_HEAD']))
  .min(1, 'Informe pelo menos um critério')
  .refine((list) => new Set(list).size === list.length, 'Critério repetido');

export const standingPointsSchema = z.object({
  win: z.number().int().min(0).max(10),
  loss: z.number().int().min(0).max(10),
  walkoverLoss: z.number().int().min(0).max(10).nullable().optional(),
});

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  search: z.string().trim().optional(),
});
