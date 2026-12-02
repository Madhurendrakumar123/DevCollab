// Tiny abortable polling loop shared by the sweeper and the outbox worker. Never overlaps itself, never throws,
// and close() resolves only after the in-flight iteration has finished (graceful shutdown).
const logger = require('../config/logger');

function startLoop(name, fn, intervalMs) {
  let stopped = false; let timer = null; let wake = null;
  const sleep = (ms) => new Promise((resolve) => { wake = resolve; timer = setTimeout(resolve, ms); timer.unref?.(); });
  const done = (async () => {
    while (!stopped) {
      let more = false; let failed = false;
      try { more = Boolean(await fn()); } catch (err) { failed = true; logger.warn({ loop: name, err: err.message }, 'background loop iteration failed'); }
      if (!stopped && !more) await sleep(failed ? intervalMs * 5 : intervalMs); // back off while the database is unhealthy
    }
  })();
  return { close: async () => { stopped = true; clearTimeout(timer); wake?.(); await done; } };
}
module.exports = { startLoop };
