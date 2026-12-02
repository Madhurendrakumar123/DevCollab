// One shared fake client; test files mock infrastructure/database/prisma with it.
module.exports = require('./fakePrisma').createFake();
