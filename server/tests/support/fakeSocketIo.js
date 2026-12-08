// Minimal in-memory model of the parts of Socket.IO v4 that src/infrastructure/sockets uses:
//   io.use(mw), io.on('connection', fn), io.to(room).emit(), io.sockets.adapter.rooms (Map<room, Set<socketId>>),
//   io.sockets.sockets (Map<socketId, Socket>), socket.data / socket.join / socket.leave / socket.on.
// It is NOT the real library (no transports, no adapters); it exists so the room-membership logic can be tested
// without opening network ports. A socket is, like in Socket.IO, always in the room named after its own id.
let n = 0;

class FakeSocket {
  constructor(server, handshake) {
    this.server = server; this.id = `sock${++n}`; this.handshake = handshake; this.data = {};
    this.handlers = {}; this.received = [];
    this.rooms = new Set();
    this.join(this.id);
  }
  on(event, fn) { this.handlers[event] = fn; }
  join(room) {
    this.rooms.add(room);
    const rooms = this.server.sockets.adapter.rooms;
    if (!rooms.has(room)) rooms.set(room, new Set());
    rooms.get(room).add(this.id);
  }
  leave(room) {
    this.rooms.delete(room);
    const set = this.server.sockets.adapter.rooms.get(room);
    if (set) { set.delete(this.id); if (!set.size) this.server.sockets.adapter.rooms.delete(room); }
  }
  // What a browser client does: socket.emit('org:join', orgId, (res) => ...). Resolves with the ack payload.
  clientEmit(event, ...args) {
    return new Promise((resolve, reject) => {
      const h = this.handlers[event];
      if (!h) return reject(new Error(`no server handler for ${event}`));
      Promise.resolve(h(...args, resolve)).catch(reject);
    });
  }
  eventsOf(name) { return this.received.filter(([e]) => e === name).map(([, p]) => p); }
  get inRooms() { return [...this.rooms].filter((r) => r !== this.id); }
}

class FakeServer {
  constructor() {
    this.middlewares = []; this.connectionHandlers = [];
    this.sockets = { adapter: { rooms: new Map() }, sockets: new Map() };
  }
  use(fn) { this.middlewares.push(fn); }
  on(event, fn) { if (event === 'connection') this.connectionHandlers.push(fn); }
  to(room) {
    return { emit: (event, payload) => { for (const id of [...(this.sockets.adapter.rooms.get(room) || [])]) this.sockets.sockets.get(id)?.received.push([event, payload]); } };
  }
  // Test helper: open a connection. Rejects with the middleware error, like a failed handshake.
  async connect(token) {
    const socket = new FakeSocket(this, { auth: { token } });
    for (const mw of this.middlewares) {
      await new Promise((resolve, reject) => { mw(socket, (err) => (err ? reject(err) : resolve())); });
    }
    this.sockets.sockets.set(socket.id, socket);
    this.connectionHandlers.forEach((fn) => fn(socket));
    return socket;
  }
}
module.exports = { FakeServer, FakeSocket };
