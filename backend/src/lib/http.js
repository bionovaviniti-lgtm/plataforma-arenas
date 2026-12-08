// Utilitários HTTP: erros com status e wrapper para rotas assíncronas.

export class HttpError extends Error {
  constructor(status, message, { code, details } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (what = 'Registro') => new HttpError(404, `${what} não encontrado.`, { code: 'NOT_FOUND' });
export const conflict = (message) => new HttpError(409, message, { code: 'CONFLICT' });
export const badRequest = (message, details) => new HttpError(400, message, { code: 'BAD_REQUEST', details });

export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function parseId(value, what = 'id') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw badRequest(`${what} inválido.`);
  return id;
}
