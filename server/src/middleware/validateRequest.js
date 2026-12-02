const AppError = require('../shared/errors/AppError');
// schemas: { body?, query?, params? } of zod schemas
module.exports = (schemas) => (req, res, next) => {
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const r = schemas[part].safeParse(req[part]);
    if (!r.success) return next(AppError.badRequest('Validation failed', r.error.flatten().fieldErrors));
    if (part === 'query') Object.defineProperty(req, 'query', { value: r.data, writable: true });
    else req[part] = r.data;
  }
  next();
};
