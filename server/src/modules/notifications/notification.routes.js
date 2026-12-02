const router = require('express').Router();
const c = require('./notification.controller');
const v = require('./notification.validation');
const validate = require('../../middleware/validateRequest');
// Mounted at /api/notifications behind `authenticate` (routes/index.js). Static paths MUST precede /:id.
router.get('/', validate(v.list), c.list);
router.get('/unread-count', c.unreadCount);
router.get('/preferences', c.getPreferences);
router.put('/preferences', validate(v.preferences), c.updatePreferences);
router.post('/read-all', c.markAllRead);
router.post('/:id/read', validate(v.id), c.markRead);
router.post('/:id/unread', validate(v.id), c.markUnread);
router.delete('/:id', validate(v.id), c.remove);
module.exports = router;
