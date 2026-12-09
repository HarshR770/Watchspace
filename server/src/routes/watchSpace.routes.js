const crypto = require('crypto');
const express = require('express');
const ChatMessage = require('../models/ChatMessage');
const AIQuestion = require('../models/AIQuestion');
const TimelineEvent = require('../models/TimelineEvent');
const Title = require('../models/Title');
const WatchSpace = require('../models/WatchSpace');
const { requireAuth } = require('../middleware/auth');
const { getVideoContextKey } = require('../lib/videoContext');

const router = express.Router();
router.use(requireAuth);

function isParticipant(space, userId) {
  return space.hostUserId.equals(userId) || space.participants.some((participant) => participant.userId.equals(userId));
}

const ignoredQuestionWords = new Set([
  'the', 'and', 'for', 'why', 'when', 'where', 'who', 'what', 'which', 'can', 'could', 'does', 'did',
  'was', 'were', 'are', 'is', 'it', 'this', 'that', 'here', 'there', 'about', 'tell', 'me', 'please',
  'explain', 'happening', 'happened', 'now', 'scene', 'moment', 'currently', 'with', 'from', 'have',
]);

function getQuestionTerms(question) {
  return (question.toLowerCase().match(/[a-z0-9]{3,}/g) || [])
    .filter((term) => !ignoredQuestionWords.has(term));
}

function getTimelineRelevance(question, event) {
  const terms = getQuestionTerms(question);
  const eventWords = new Set((`${event.text} ${JSON.stringify(event.payload || {})}`.toLowerCase().match(/[a-z0-9]{3,}/g) || []));
  let score = terms.reduce((total, term) => total + (eventWords.has(term) ? 1 : 0), 0);
  const prompt = question.toLowerCase();
  if (event.type === 'character' && /\b(who|character|person|name)\b/.test(prompt)) score += 2;
  if (event.type === 'glossary' && /\b(meaning|define|definition|term)\b/.test(prompt)) score += 2;
  if (event.type === 'variationPoint' && /\b(choice|choose|option|decide|decision)\b/.test(prompt)) score += 2;
  if (event.type === 'trivia' && /\b(trivia|fact|detail)\b/.test(prompt)) score += 2;
  return score;
}

function formatTimestamp(totalSeconds) {
  const seconds = Math.floor(totalSeconds);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

router.post('/', async (req, res, next) => {
  try {
    const { titleId, name, maxParticipants = 10, aiVerbosity = 'normal', votingEnabled = false } = req.body;
    if (!titleId) return res.status(400).json({ error: 'titleId is required.' });
    const title = await Title.findById(titleId).select('_id videoAssetUrl');
    if (!title) return res.status(404).json({ error: 'Title not found.' });
    if (!Number.isInteger(maxParticipants) || maxParticipants < 2 || maxParticipants > 50) {
      return res.status(400).json({ error: 'maxParticipants must be an integer from 2 to 50.' });
    }
    if (!['minimal', 'normal', 'chatty'].includes(aiVerbosity)) return res.status(400).json({ error: 'Invalid aiVerbosity.' });

    let inviteCode;
    do {
      inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    } while (await WatchSpace.exists({ inviteCode }));

    const space = await WatchSpace.create({
      titleId: title.id,
      mediaMode: title.videoAssetUrl ? 'file' : 'youtube',
      youtubeVideoId: '',
      hostUserId: req.user.id,
      participants: [{ userId: req.user.id }],
      inviteCode,
      name: name?.trim() || 'Watch Space',
      maxParticipants,
      aiVerbosity,
      votingEnabled: Boolean(votingEnabled),
    });
    res.status(201).json({ watchSpace: space, inviteCode });
  } catch (error) {
    next(error);
  }
});

router.post('/join', async (req, res, next) => {
  try {
    const inviteCode = req.body.inviteCode?.trim().toUpperCase();
    if (!inviteCode) return res.status(400).json({ error: 'inviteCode is required.' });
    const space = await WatchSpace.findOne({ inviteCode });
    if (!space || space.status === 'ended') return res.status(404).json({ error: 'Active Watch Space not found.' });
    if (space.status === 'locked' && !space.hostUserId.equals(req.user.id)) return res.status(403).json({ error: 'This Watch Space is locked.' });

    if (!isParticipant(space, req.user.id)) {
      if (space.participants.length >= space.maxParticipants) return res.status(409).json({ error: 'Watch Space is full.' });
      space.participants.push({ userId: req.user.id });
      space.peakParticipants = Math.max(space.peakParticipants, space.participants.length);
      await space.save();
    }
    res.json({ watchSpace: space });
  } catch (error) {
    next(error);
  }
});

router.get('/mine', async (req, res, next) => {
  try {
    const spaces = await WatchSpace.find({ 'participants.userId': req.user.id })
      .populate('titleId', 'name genre contentType posterUrl durationSeconds')
      .populate('hostUserId', 'name')
      .sort({ updatedAt: -1 });
    res.json({ watchSpaces: spaces });
  } catch (error) {
    next(error);
  }
});

router.get('/:watchSpaceId/messages', async (req, res, next) => {
  try {
    const space = await WatchSpace.findById(req.params.watchSpaceId);
    if (!space) return res.status(404).json({ error: 'Watch Space not found.' });
    if (!isParticipant(space, req.user.id)) return res.status(403).json({ error: 'Join this Watch Space to view its messages.' });
    const messages = await ChatMessage.find({ watchSpaceId: space.id }).sort({ createdAt: -1 }).limit(100).populate('userId', 'name');
    res.json({ messages: messages.reverse() });
  } catch (error) {
    next(error);
  }
});

router.post('/:watchSpaceId/ai/ask', async (req, res, next) => {
  try {
    const { question, currentTs } = req.body;
    const timestamp = Number(currentTs);
    if (typeof question !== 'string' || !question.trim() || question.length > 500 || !Number.isFinite(timestamp) || timestamp < 0) {
      return res.status(400).json({ error: 'question (up to 500 characters) and a non-negative currentTs are required.' });
    }
    const space = await WatchSpace.findById(req.params.watchSpaceId);
    if (!space) return res.status(404).json({ error: 'Watch Space not found.' });
    if (!isParticipant(space, req.user.id)) return res.status(403).json({ error: 'Join this Watch Space to ask questions.' });
    const title = await Title.findById(space.titleId).select('name videoAssetUrl');
    if (!title) return res.status(404).json({ error: 'The title for this Watch Space no longer exists.' });

    const mediaMode = space.mediaMode || (title.videoAssetUrl ? 'file' : 'youtube');
    const videoContextKey = getVideoContextKey(mediaMode, space.youtubeVideoId, title.videoAssetUrl);
    let status = 'unavailable';
    let answer = 'I can’t inspect video playback directly. There are no verified scene notes attached to this selected video and room, so I can’t answer scene questions without guessing.';
    let groundedEvents = [];

    if (mediaMode === 'netflix') {
      answer = 'I can’t analyze Netflix playback from Watchspace. No verified scene notes are attached to this room, so I can’t answer scene questions without guessing.';
    } else if (videoContextKey) {
      const candidates = await TimelineEvent.find({
        titleId: space.titleId,
        mediaMode,
        videoContextKey,
        watchSpaceId: space.id,
        verified: true,
        tsSeconds: { $gte: Math.max(0, timestamp - 90), $lte: timestamp + 15 },
      }).sort({ tsSeconds: -1 }).limit(20);

      const ranked = candidates.map((event) => ({ event, score: getTimelineRelevance(question, event) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score || Math.abs(timestamp - a.event.tsSeconds) - Math.abs(timestamp - b.event.tsSeconds));
      groundedEvents = ranked.slice(0, 3).map(({ event }) => event);

      if (groundedEvents.length) {
        status = 'answered';
        answer = groundedEvents.map((event) => `Verified WatchSpace note at ${formatTimestamp(event.tsSeconds)}: ${event.text}`).join(' ');
      } else if (candidates.length) {
        status = 'no_match';
        answer = `I have verified notes for this video near ${formatTimestamp(timestamp)}, but none support that question. I won’t infer details that aren’t in those notes.`;
      } else {
        answer = `I can’t inspect this video directly, and there are no verified scene notes for it near ${formatTimestamp(timestamp)} in this room. I can’t answer without guessing.`;
      }
    }

    await AIQuestion.create({
      watchSpaceId: space.id,
      titleId: space.titleId,
      mediaMode,
      videoContextKey,
      userId: req.user.id,
      currentTs: timestamp,
      question: question.trim(),
      sourceEvents: groundedEvents.map((event) => event.id),
    });

    res.json({
      answer,
      status,
      sourceEvents: groundedEvents.map((event) => event.id),
      generatedAt: new Date().toISOString(),
      mode: 'verified-video-notes',
    });
  } catch (error) {
    next(error);
  }
});

router.get('/:watchSpaceId', async (req, res, next) => {
  try {
    const space = await WatchSpace.findById(req.params.watchSpaceId).populate('titleId').populate('hostUserId', 'name');
    if (!space) return res.status(404).json({ error: 'Watch Space not found.' });
    if (!isParticipant(space, req.user.id)) return res.status(403).json({ error: 'Join this Watch Space to view it.' });
    res.json({ watchSpace: space });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
