const jwt = require('jsonwebtoken');
const env = require('../config/env');
const AppError = require('../shared/errors/AppError');
module.exports = (req, res, next) => {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return next(AppError.unauthorized('Missing access token'));
  try {
    const p = jwt.verify(h.slice(7), env.JWT_ACCESS_SECRET);
    req.user = { id: p.sub, email: p.email };
    next();
  } catch {
    next(AppError.unauthorized('Invalid or expired access token'));
  }
};
