const v = require('../../src/modules/auth/auth.validation');
const uv = require('../../src/modules/users/user.validation');

const ok = (schema, data) => schema.safeParse(data);
const msgs = (r) => r.error.issues.map((i) => i.message).join('|');

describe('auth validation', () => {
  const good = { email: '  Ann@Example.COM ', name: ' Ann ', password: 'Correct-Horse-9' };
  test('register normalises email/name', () => {
    const r = ok(v.register.body, good);
    expect(r.success).toBe(true);
    expect(r.data.email).toBe('ann@example.com');
    expect(r.data.name).toBe('Ann');
  });
  test('register rejects bad email, short/common/too-long/email-containing passwords', () => {
    expect(ok(v.register.body, { ...good, email: 'nope' }).success).toBe(false);
    expect(ok(v.register.body, { ...good, password: 'short' }).success).toBe(false);
    expect(msgs(ok(v.register.body, { ...good, password: 'Password123!' }))).toMatch(/common/);
    expect(ok(v.register.body, { ...good, password: 'a'.repeat(73) }).success).toBe(false);
    expect(ok(v.register.body, { ...good, password: 'é'.repeat(40) }).success).toBe(false); // 80 bytes
    expect(msgs(ok(v.register.body, { ...good, email: 'annabel@example.com', password: 'xx-annabel@example.com' }))).toMatch(/email/);
    expect(ok(v.register.body, { ...good, name: '   ' }).success).toBe(false);
  });
  test('tokens must be 64 hex chars', () => {
    expect(ok(v.token.body, { token: 'a'.repeat(64) }).success).toBe(true);
    expect(ok(v.token.body, { token: 'short-token-value' }).success).toBe(false);
    expect(ok(v.reset.body, { token: 'g'.repeat(64), password: 'Correct-Horse-9' }).success).toBe(false);
  });
  test('login only bounds input size', () => {
    expect(ok(v.login.body, { email: 'a@b.co', password: 'x' }).success).toBe(true);
    expect(ok(v.login.body, { email: 'a@b.co', password: 'x'.repeat(129) }).success).toBe(false);
    expect(ok(v.login.body, { email: 'a@b.co', password: 123 }).success).toBe(false);
  });
  test('change-password applies the policy to the new password', () => {
    expect(ok(v.changePassword.body, { currentPassword: 'x', newPassword: 'Correct-Horse-9' }).success).toBe(true);
    expect(ok(v.changePassword.body, { currentPassword: 'x', newPassword: 'password' }).success).toBe(false);
  });
});

describe('profile validation', () => {
  test('accepts name and https avatar; empty string clears avatar', () => {
    expect(ok(uv.updateProfile, { name: ' Bob ' }).data.name).toBe('Bob');
    expect(ok(uv.updateProfile, { avatarUrl: 'https://cdn.example.com/a.png' }).success).toBe(true);
    expect(ok(uv.updateProfile, { avatarUrl: '' }).data.avatarUrl).toBeNull();
    expect(ok(uv.updateProfile, { avatarUrl: null }).data.avatarUrl).toBeNull();
  });
  test('rejects javascript:, data:, http: avatar URLs and empty updates', () => {
    for (const u of ['javascript:alert(1)', 'data:text/html;base64,AAAA', 'http://x.example.com/a.png', 'not a url']) {
      expect(ok(uv.updateProfile, { avatarUrl: u }).success).toBe(false);
    }
    expect(ok(uv.updateProfile, {}).success).toBe(false);
  });
  test('privileged fields are stripped, not accepted', () => {
    const r = ok(uv.updateProfile, { name: 'Bob', email: 'x@y.co', emailVerified: true, passwordHash: 'h', id: 'other' });
    expect(r.data).toEqual({ name: 'Bob' });
  });
});
