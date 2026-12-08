import { Prisma } from '@prisma/client';
import { DomainError } from '../domain/errors.js';
import { HttpError } from '../lib/http.js';
import { env } from '../config/env.js';

// Converte qualquer erro em uma resposta JSON clara: { error: { message, code, details } }
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = 500;
  let message = 'Erro inesperado no servidor. Tente novamente.';
  let code = 'INTERNAL_ERROR';
  let details;

  if (err instanceof HttpError || err instanceof DomainError) {
    status = err.status;
    message = err.message;
    code = err.code || code;
    details = err.details;
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      status = 409;
      code = 'DUPLICATE';
      message = 'Já existe um registro com esses dados.';
      details = { fields: err.meta?.target };
    } else if (err.code === 'P2025') {
      status = 404;
      code = 'NOT_FOUND';
      message = 'Registro não encontrado.';
    } else if (err.code === 'P2003') {
      status = 409;
      code = 'IN_USE';
      message = 'Este registro está em uso e não pode ser removido.';
    }
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'JSON inválido no corpo da requisição.';
  }

  if (status >= 500) console.error(err);
  res.status(status).json({
    error: { message, code, details, ...(env.isProduction || status < 500 ? {} : { stack: err.stack }) },
  });
}

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { message: `Rota não encontrada: ${req.method} ${req.path}`, code: 'ROUTE_NOT_FOUND' } });
}
