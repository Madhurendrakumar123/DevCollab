jest.mock('../../src/infrastructure/database/prisma', () => ({
  notificationPreference: { upsert: jest.fn(async (args) => args) },
  $transaction: jest.fn((ops) => Promise.all(ops)),
}));
const prisma = require('../../src/infrastructure/database/prisma');
const repo = require('../../src/modules/notifications/notification.repository');

const upsertArgs = async (type, flags) => (await repo.upsertPreferences('u1', [{ type, ...flags }]))[0];

test('first-time COMMENT update with only inApp:false keeps the COMMENT email default (false)', async () => {
  const a = await upsertArgs('COMMENT', { inApp: false });
  expect(a.create).toEqual({ userId: 'u1', type: 'COMMENT', inApp: false, email: false });
  expect(a.update).toEqual({ inApp: false }); // existing rows: only supplied flags
});

test('first-time MENTION update with only email:false keeps inApp true', async () => {
  const a = await upsertArgs('MENTION', { email: false });
  expect(a.create).toEqual({ userId: 'u1', type: 'MENTION', inApp: true, email: false });
  expect(a.update).toEqual({ email: false });
});

test('explicit values override defaults on create', async () => {
  const a = await upsertArgs('COMMENT', { inApp: true, email: true });
  expect(a.create).toEqual({ userId: 'u1', type: 'COMMENT', inApp: true, email: true });
});
