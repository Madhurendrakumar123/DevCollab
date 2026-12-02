const router = require('express').Router();
const c = require('./user.controller');
const validate = require('../../middleware/validateRequest');
router.get('/me', c.me);
router.patch('/me', validate({ body: c.schema }), c.update);
module.exports = router;
