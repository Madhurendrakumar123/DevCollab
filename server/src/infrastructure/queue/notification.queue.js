const { getQueue } = require('./queue');
module.exports = { enqueueNotification: (job) => getQueue('notification')?.add('notify', job) };
