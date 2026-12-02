// Events DevCollab will care about; everything else is acknowledged and ignored (not stored).
const HANDLED_EVENTS = new Set(['pull_request', 'push', 'installation', 'installation_repositories']);
const DELIVERY_ID_RE = /^[A-Za-z0-9-]{8,64}$/; // GitHub sends a GUID; also a valid BullMQ jobId (no ':')
const EVENT_RE = /^[a-z_]{1,64}$/;

// Returns { event, deliveryId } or null when the headers are unusable.
function parseHeaders(headers) {
  const event = headers['x-github-event'];
  const deliveryId = headers['x-github-delivery'];
  if (typeof event !== 'string' || !EVENT_RE.test(event)) return null;
  if (typeof deliveryId !== 'string' || !DELIVERY_ID_RE.test(deliveryId)) return null;
  return { event, deliveryId };
}
module.exports = { HANDLED_EVENTS, DELIVERY_ID_RE, EVENT_RE, parseHeaders };
