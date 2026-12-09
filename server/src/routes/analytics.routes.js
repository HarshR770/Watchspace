const express = require('express');
const AIQuestion = require('../models/AIQuestion');
const ChatMessage = require('../models/ChatMessage');
const WatchSpace = require('../models/WatchSpace');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// Only the host can end a room. Ending is one-way so analytics stay consistent.
router.patch('/:watchSpaceId/end', async (req, res, next) => {
  try {
    const space = await WatchSpace.findById(req.params.watchSpaceId);
    if (!space) return res.status(404).json({ error: 'Watch Space not found.' });
    if (!space.hostUserId.equals(req.user.id)) return res.status(403).json({ error: 'Only the host can end this Watch Space.' });
    if (space.status === 'ended') return res.status(409).json({ error: 'This Watch Space has already ended.' });

    space.status = 'ended';
    space.endedAt = new Date();
    space.playback.state = 'paused';
    await space.save();

    const result = { watchSpaceId: String(space.id), status: space.status, endedAt: space.endedAt };
    req.app.get('io').to(String(space.id)).emit('room.session.ended', result);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

router.get('/:watchSpaceId/analytics', async (req, res, next) => {
  try {
    const space = await WatchSpace.findById(req.params.watchSpaceId);
    if (!space) return res.status(404).json({ error: 'Watch Space not found.' });
    if (!space.hostUserId.equals(req.user.id)) return res.status(403).json({ error: 'Only the host can view session analytics.' });

    const [chatMessageCount, aiQuestionCount] = await Promise.all([
      ChatMessage.countDocuments({ watchSpaceId: space.id }),
      AIQuestion.countDocuments({ watchSpaceId: space.id }),
    ]);
    const endTime = space.endedAt || new Date();

    res.json({
      watchSpaceId: String(space.id),
      status: space.status,
      durationSeconds: Math.max(0, Math.floor((endTime - space.createdAt) / 1000)),
      participantCount: space.participants.length,
      peakParticipants: space.peakParticipants,
      chatMessageCount,
      aiQuestionCount,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
