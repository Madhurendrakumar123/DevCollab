// Dependency-free builders for outbox rows, so a module that only needs to WRITE an event (inside its transaction)
// does not have to load the dispatcher / realtime / Redis stack.
module.exports = {
  // Drop one user's sockets (all sockets of the org when userId is null) out of the organization's realtime room.
  // Handled by outbox.handlers['realtime.revoke'] -> realtime.publishRevocation.
  revokeRealtime: (orgId, userId = null) => ({ type: 'realtime.revoke', payload: { orgId, userId } }),
};
