// Mutable doubles for Redis / BullMQ shared between jest.mock factories and the tests.
const state = {
  redis: null,          // current object returned by config/redis.getRedis() (null = Redis not configured)
  queues: {},           // name -> { add: fn }
  workers: [],          // BullMQ Worker instances created
  emitted: [],          // socket.io emits
};
const reset = () => { state.redis = null; state.queues = {}; state.workers = []; state.emitted = []; };
const makeRedis = (over = {}) => {
  const r = { published: [], subs: [], handlers: {}, async publish(ch, msg) { r.published.push([ch, msg]); return 1; }, duplicate() { return r.sub; }, ...over };
  r.sub = { on(ev, fnc) { r.handlers[ev] = fnc; }, async subscribe(ch) { r.subs.push(ch); }, async quit() {}, disconnect() {} };
  return r;
};
module.exports = { state, reset, makeRedis };
