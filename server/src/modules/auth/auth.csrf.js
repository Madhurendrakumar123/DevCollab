const AppError = require('../../shared/errors/AppError');

// The refresh cookie is SameSite-protected, but SameSite=None deployments and older browsers need a second
// layer: cookie-authenticated POSTs must come from an allowed origin. Non-browser clients send no Origin
// header and are unaffected (they are not CSRF-able: nothing is attached automatically).
function createVerifyOrigin(getAllowed) {
  return function verifyOrigin(req, res, next) {
    const origin = req.get('origin');
    if (origin) {
      let parsed;
      try { parsed = new URL(origin); } catch { return next(AppError.forbidden('Origin not allowed')); }
      const sameHost = parsed.host === req.get('host'); // same-origin deployments (e.g. behind the nginx proxy)
      if (sameHost || getAllowed().includes(parsed.origin)) return next();
      return next(AppError.forbidden('Origin not allowed'));
    }
    if (req.get('sec-fetch-site') === 'cross-site') return next(AppError.forbidden('Cross-site request blocked'));
    return next();
  };
}

module.exports = createVerifyOrigin(() => require('./auth.config').clientOrigins);
module.exports.createVerifyOrigin = createVerifyOrigin;
