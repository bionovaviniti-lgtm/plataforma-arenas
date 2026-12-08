import { ZodError } from 'zod';
import { badRequest } from '../lib/http.js';

// Valida e substitui req.body / req.query pelo resultado do schema zod.
export const validate = (schema, source = 'body') => (req, _res, next) => {
  try {
    const parsed = schema.parse(req[source] ?? {});
    if (source === 'query') req.validatedQuery = parsed;
    else req[source] = parsed;
    next();
  } catch (err) {
    if (err instanceof ZodError) {
      const issues = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      const first = issues[0];
      return next(badRequest(first ? `${first.field ? first.field + ': ' : ''}${first.message}` : 'Dados inválidos.', issues));
    }
    next(err);
  }
};
