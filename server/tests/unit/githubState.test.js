process.env.NODE_ENV = 'test';
const mockRedis = { set: jest.fn() };
let mockConfigured = true;
jest.mock('../../src/config/redis', () => ({ getRedis: () => (mockConfigured ? mockRedis : null) }));
const jwt = require('jsonwebtoken');
const state = require('../../src/modules/github/github.state');

const SECRET = 'dev-only-access-secret-change-me:github-install-state';
const fresh = () => state.verifyState(state.signState({ orgId: 'o1', userId: 'u1' }));
beforeEach(() => { mockConfigured = true; mockRedis.set.mockClear(); mockRedis.set.mockImplementation(async () => 'OK'); });

describe('signing and verification', () => {
  test('state is bound to org + user and carries a unique jti', () => {
    const a = fresh(); const b = fresh();
    expect(a).toMatchObject({ orgId: 'o1', userId: 'u1' });
    expect(a.jti).not.toBe(b.jti);
    expect(a.exp - a.iat).toBe(600); // 10 minutes
  });
  test('tampered, foreign-secret, wrong-audience and expired states are rejected', () => {
    const token = state.signState({ orgId: 'o1', userId: 'u1' });
    expect(() => state.verifyState(token + 'x')).toThrow();
    expect(() => state.verifyState(jwt.sign({ orgId: 'o1', userId: 'u1', jti: 'j' }, 'some-other-secret-value', { audience: 'github-install' }))).toThrow();
    expect(() => state.verifyState(jwt.sign({ orgId: 'o1', userId: 'u1', jti: 'j' }, SECRET, { audience: 'access' }))).toThrow();
    expect(() => state.verifyState(jwt.sign({ orgId: 'o1', userId: 'u1', jti: 'j' }, SECRET, { audience: 'github-install', expiresIn: -10 }))).toThrow();
  });
  test('a validly signed state without org/user/jti is rejected', () => {
    expect(() => state.verifyState(jwt.sign({ orgId: 'o1' }, SECRET, { audience: 'github-install' }))).toThrow();
  });
});

describe('consumeState (Redis required, fails closed)', () => {
  test('first consumption succeeds using an atomic SET ... EX ... NX keyed by jti', async () => {
    const p = fresh();
    expect(await state.consumeState(p)).toBe(true);
    expect(mockRedis.set).toHaveBeenCalledWith(`github:install-state:${p.jti}`, '1', 'EX', state.TTL_SECONDS + 60, 'NX');
  });
  test('replaying the same state is rejected (NX returns null)', async () => {
    const seen = new Set();
    mockRedis.set.mockImplementation(async (k) => (seen.has(k) ? null : (seen.add(k), 'OK')));
    const p = fresh();
    expect(await state.consumeState(p)).toBe(true);
    expect(await state.consumeState(p)).toBe(false);
    expect(await state.consumeState(fresh())).toBe(true);
  });
  test('Redis not configured -> rejected, no in-memory fallback', async () => {
    mockConfigured = false;
    await expect(state.consumeState(fresh())).rejects.toMatchObject({ status: 503, code: 'GITHUB_STATE_STORE_UNAVAILABLE' });
    expect(mockRedis.set).not.toHaveBeenCalled();
  });
  test('Redis erroring (unavailable) -> rejected', async () => {
    mockRedis.set.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(state.consumeState(fresh())).rejects.toMatchObject({ status: 503, code: 'GITHUB_STATE_STORE_UNAVAILABLE' });
  });
  test('Redis timeout -> rejected instead of hanging', async () => {
    mockRedis.set.mockImplementation(() => new Promise(() => {}));
    const t = Date.now();
    await expect(state.consumeState(fresh())).rejects.toMatchObject({ code: 'GITHUB_STATE_STORE_UNAVAILABLE' });
    expect(Date.now() - t).toBeLessThanOrEqual(state.REDIS_TIMEOUT_MS + 1000);
  });
});
