const crypto = require('crypto');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');
module.exports = { randomToken, hashToken };
