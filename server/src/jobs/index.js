// Starts every background worker in this process. (Split into a separate process later by calling this from its own entrypoint.)
module.exports = {
  startWorkers: () => [require('./email.worker').start(), require('./githubWebhook.worker').start(), require('./outbox.worker').start()].filter(Boolean),
};
