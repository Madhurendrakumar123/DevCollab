
jest.mock('../../src/infrastructure/database/prisma', () => require('../support/db'));
jest.mock('../../src/modules/github/githubSync.service', () => ({
  handleInstallationEvent: async () => ({ removed: true }),
  handleInstallationRepositories: async () => ({ added: 0 }),
})); // Owned by another part; stubbed at the boundary.

jest.mock('../../src/config/logger', () => ({
  info() {},
  warn() {},
  error() {},
}));

jest.mock('../../src/config/env', () => ({
  GITHUB_WEBHOOK_SECRET: 's3cret',
  NODE_ENV: 'test',
  REALTIME_CHANNEL: 'devcollab:realtime',
  REALTIME_PUBLISH_TIMEOUT_MS: 5000,
}));

jest.mock('../../src/config/redis', () => ({
  getRedis: () => require('../support/mocks').state.redis,
}));

jest.mock('bullmq', () => ({
  Queue: class {
    constructor(name) {
      return {
        add: (...a) =>
          (require('../support/mocks').state.queues[name]?.add ||
            (async () => ({})))(...a),
      };
    }
  },
  Worker: class {
    constructor(name, fn, opts) {
      this.name = name;
      this.fn = fn;
      this.opts = opts;
      this.listeners = {};
      this.closed = false;
      require('../support/mocks').state.workers.push(this);
    }
    on(e, f) {
      this.listeners[e] = f;
    }
    async close() {
      this.closed = true;
    }
  },
}));

const mocks = require('../support/mocks');
const env = require('../../src/config/env');

let realtime;

beforeEach(async () => {
  mocks.reset();
  env.REALTIME_PUBLISH_TIMEOUT_MS = 5000;
  realtime = require('../../src/infrastructure/sockets/realtime');
  await realtime.close();
});

const fakeIo = () => {
  const emits = [];
  return {
    emits,
    to(room) {
      return {
        emit: (e, p) => emits.push([room, e, p]),
      };
    },
  };
};

describe('publishing', () => {
  test('with Redis: publishes a versioned envelope on the shared channel', async () => {
    mocks.state.redis = mocks.makeRedis();

    expect(
      await realtime.publishToOrg(
        'o1',
        'issue:updated',
        { id: 'i' },
        { eventId: 'e1' },
      ),
    ).toEqual({ transport: 'redis' });

    const [[ch, raw]] = mocks.state.redis.published;
    expect(ch).toBe('devcollab:realtime');
    expect(JSON.parse(raw)).toMatchObject({
      v: 1,
      id: 'e1',
      orgId: 'o1',
      event: 'issue:updated',
      payload: { id: 'i' },
    });
  });

  test('a Redis error propagates (caller must not treat it as delivered)', async () => {
    mocks.state.redis = mocks.makeRedis({
      publish: async () => {
        throw new Error('ECONNRESET');
      },
    });

    await expect(
      realtime.publishToOrg('o1', 'issue:updated', {}),
    ).rejects.toThrow('ECONNRESET');
  });

  test('a hung Redis (offline queue) times out instead of blocking forever', async () => {
    env.REALTIME_PUBLISH_TIMEOUT_MS = 40;

    mocks.state.redis = mocks.makeRedis({
      publish: () => new Promise(() => {}),
    });

    await expect(
      realtime.publishToOrg('o1', 'issue:updated', {}),
    ).rejects.toThrow('timed out');
  });

  test('no Redis and no local Socket.IO: throws (never a silent no-op)', async () => {
    await expect(
      realtime.publishToOrg('o1', 'issue:updated', {}),
    ).rejects.toThrow('no realtime transport');
  });

  test('no Redis but a local Socket.IO server (single-process dev): emits to the org room only', async () => {
    const io = fakeIo();
    realtime.attach(io);

    expect(
      await realtime.publishToOrg('o1', 'issue:updated', { id: 'i' }),
    ).toEqual({ transport: 'local' });

    expect(io.emits).toEqual([
      ['org:o1', 'issue:updated', { id: 'i' }],
    ]);
  });

  test('unknown events and missing tenants are rejected as permanent errors', async () => {
    mocks.state.redis = mocks.makeRedis();

    await expect(
      realtime.publishToOrg('o1', 'evil:event', {}),
    ).rejects.toMatchObject({ permanent: true });

    await expect(
      realtime.publishToOrg('', 'issue:updated', {}),
    ).rejects.toMatchObject({ permanent: true });

    expect(mocks.state.redis.published).toHaveLength(0);
  });

  test('the PR event added by this part is part of the allowlist', async () => {
    mocks.state.redis = mocks.makeRedis();

    await realtime.publishToOrg('o1', 'pullRequest:updated', {});

    expect(mocks.state.redis.published).toHaveLength(1);
  });
});

describe('subscribing (every API instance)', () => {
  test('attach() subscribes once to the channel and fans messages out to the right org room', async () => {
    mocks.state.redis = mocks.makeRedis();
    const io = fakeIo();

    realtime.attach(io);
    realtime.attach(io);

    expect(mocks.state.redis.subs).toEqual(['devcollab:realtime']);

    mocks.state.redis.handlers.message(
      'devcollab:realtime',
      JSON.stringify({
        v: 1,
        orgId: 'o9',
        event: 'issue:created',
        payload: { id: 1 },
      }),
    );

    expect(io.emits).toEqual([
      ['org:o9', 'issue:created', { id: 1 }],
    ]);
  });

  test('malformed / unknown / cross-event garbage is dropped without throwing', () => {
    const io = fakeIo();

    expect(realtime.handleMessage(io, '{nope')).toBe(false);

    expect(
      realtime.handleMessage(
        io,
        JSON.stringify({
          orgId: 'o',
          event: 'not:allowed',
          payload: {},
        }),
      ),
    ).toBe(false);

    expect(
      realtime.handleMessage(
        io,
        JSON.stringify({ event: 'issue:updated' }),
      ),
    ).toBe(false);

    expect(io.emits).toHaveLength(0);
  });

  test('with Redis the publisher does NOT also emit locally (no double delivery)', async () => {
    mocks.state.redis = mocks.makeRedis();
    const io = fakeIo();

    realtime.attach(io);
    await realtime.publishToOrg('o1', 'issue:updated', {});

    expect(io.emits).toHaveLength(0);
  });
});
