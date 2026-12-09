const express = require('express');
const Interaction = require('../models/Interaction');
const Title = require('../models/Title');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// Save or update one user's viewing data for one title.
router.put('/:titleId', async (req, res, next) => {
  try {
    const title = await Title.findById(req.params.titleId).select('_id');
    if (!title) return res.status(404).json({ error: 'Title not found.' });

    const changes = {};
    if (req.body.watchedSeconds !== undefined) {
      const watchedSeconds = Number(req.body.watchedSeconds);
      if (!Number.isFinite(watchedSeconds) || watchedSeconds < 0) {
        return res.status(400).json({ error: 'watchedSeconds must be zero or greater.' });
      }
      changes.watchedSeconds = watchedSeconds;
    }
    if (req.body.completed !== undefined) {
      if (typeof req.body.completed !== 'boolean') return res.status(400).json({ error: 'completed must be true or false.' });
      changes.completed = req.body.completed;
    }
    if (req.body.rating !== undefined) {
      if (req.body.rating !== null && (!Number.isInteger(req.body.rating) || req.body.rating < 1 || req.body.rating > 5)) {
        return res.status(400).json({ error: 'rating must be an integer from 1 to 5, or null to clear it.' });
      }
      changes.rating = req.body.rating;
    }
    if (Object.keys(changes).length === 0) return res.status(400).json({ error: 'Provide watchedSeconds, completed, or rating.' });

    const interaction = await Interaction.findOneAndUpdate(
      { userId: req.user.id, titleId: title.id },
      { $set: changes, $setOnInsert: { userId: req.user.id, titleId: title.id } },
      { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
    );
    res.json({ interaction });
  } catch (error) {
    next(error);
  }
});

router.get('/mine', async (req, res, next) => {
  try {
    const interactions = await Interaction.find({ userId: req.user.id })
      .sort({ updatedAt: -1 })
      .populate('titleId', 'name genre durationSeconds');
    res.json({ interactions });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
