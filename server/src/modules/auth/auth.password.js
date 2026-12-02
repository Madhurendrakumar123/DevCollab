// Password policy. Deliberately length-based (NIST 800-63B style) rather than composition rules,
// which matches the "at least 8 characters" hint the client already shows.
const MIN_LENGTH = 8;
// bcrypt only uses the first 72 BYTES; anything longer would be silently ignored, so reject it instead.
const MAX_BYTES = 72;

const COMMON = new Set([
  'password', 'password1', 'password123', 'password123!', '12345678', '123456789', '1234567890', 'qwertyui',
  'qwerty123', 'qwertyuiop', 'iloveyou', 'letmein1', 'welcome1', 'welcome123', 'admin123', 'abc12345',
  'monkey123', 'dragon123', 'football1', 'baseball1', 'superman1', 'trustno1', 'passw0rd', 'p@ssw0rd', 'changeme',
  'devcollab', 'devcollab1', 'devcollab123',
]);

/** Returns an error message, or null when the password is acceptable. */
function passwordProblem(password, { email, name } = {}) {
  if (typeof password !== 'string' || password.length < MIN_LENGTH) return `Password must be at least ${MIN_LENGTH} characters`;
  if (Buffer.byteLength(password, 'utf8') > MAX_BYTES) return `Password must be at most ${MAX_BYTES} bytes`;
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return 'Password is too common';
  if (/^(.)\1+$/.test(password)) return 'Password is too simple';
  const local = typeof email === 'string' ? email.split('@')[0].toLowerCase() : '';
  if (local.length >= 4 && lower.includes(local)) return 'Password must not contain your email address';
  if (typeof name === 'string' && name.trim().length >= 4 && lower === name.trim().toLowerCase()) return 'Password must not be your name';
  return null;
}

module.exports = { passwordProblem, MIN_LENGTH, MAX_BYTES };
