const env = require('./env');
module.exports = { origin: env.CLIENT_URL.split(','), credentials: true };
