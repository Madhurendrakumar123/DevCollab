// Persistence and realtime delivery are deliberately decoupled: notification.service.js only PERSISTS, then emits
// 'created' here. Part 8 (realtime) subscribes to push over sockets; nothing in this module knows about Socket.IO.
//   require('../notifications/notification.events').on('created', (n) => emitToUser(n.userId, 'notification:created', n));
// Listener errors are isolated by the service, so a faulty subscriber cannot fail the originating operation.
const { EventEmitter } = require('events');
module.exports = new EventEmitter();
