class AppError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code || 'ERROR';
    this.details = details;
  }
  static badRequest(m = 'Bad request', d) { return new AppError(400, m, 'BAD_REQUEST', d); }
  static unauthorized(m = 'Unauthorized') { return new AppError(401, m, 'UNAUTHORIZED'); }
  static forbidden(m = 'Forbidden') { return new AppError(403, m, 'FORBIDDEN'); }
  static notFound(m = 'Not found') { return new AppError(404, m, 'NOT_FOUND'); }
  static conflict(m = 'Conflict') { return new AppError(409, m, 'CONFLICT'); }
}
module.exports = AppError;
