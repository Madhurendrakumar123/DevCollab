const crypto = require('crypto');
const { verifySignature } = require('../../src/infrastructure/github/webhookSignature');
const body = Buffer.from('{"a":1}');
const sig = 'sha256=' + crypto.createHmac('sha256', 's3cret').update(body).digest('hex');
test('accepts valid signature', () => expect(verifySignature(body, sig, 's3cret')).toBe(true));
test('rejects wrong secret / missing header / tampered body', () => {
  expect(verifySignature(body, sig, 'other')).toBe(false);
  expect(verifySignature(body, undefined, 's3cret')).toBe(false);
  expect(verifySignature(Buffer.from('{"a":2}'), sig, 's3cret')).toBe(false);
});
