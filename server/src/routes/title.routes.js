const express = require('express');
const Title = require('../models/Title');
const TimelineEvent = require('../models/TimelineEvent');
const { getVideoContextKey } = require('../lib/videoContext');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const filter = {};
    if (['movie', 'series', 'anime'].includes(req.query.type)) filter.contentType = req.query.type;
    if (req.query.trending === 'true') filter.isTrending = true;
    const titles = await Title.find(filter).sort({ isTrending: -1, releaseYear: -1, name: 1 });
    res.json({ titles });
  } catch (error) {
    next(error);
  }
});

router.get('/:titleId/timeline', async (req, res, next) => {
  try {
    const { from = '0', to } = req.query;
    const start = Number(from);
    const end = to === undefined ? Number.MAX_SAFE_INTEGER : Number(to);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) {
      return res.status(400).json({ error: 'Timeline range must use valid non-negative seconds, with to >= from.' });
    }
    const title = await Title.findById(req.params.titleId).select('_id');
    if (!title) return res.status(404).json({ error: 'Title not found.' });
    const events = await TimelineEvent.find({ titleId: title.id, tsSeconds: { $gte: start, $lte: end } }).sort({ tsSeconds: 1 });
    res.json({ titleId: title.id, events });
  } catch (error) {
    next(error);
  }
});

router.get('/:titleId', async (req, res, next) => {
  try {
    const title = await Title.findById(req.params.titleId);
    if (!title) return res.status(404).json({ error: 'Title not found.' });
    res.json({ title });
  } catch (error) {
    next(error);
  }
});

router.post('/', requireRole('admin'), async (req, res, next) => {
  let title;
  try {
    const {
      name, description = '', genre = [], durationSeconds = 0, videoAssetUrl = '',
      posterUrl = '', contentType = 'movie', releaseYear, isTrending = false, timelineEvents = [],
    } = req.body;
    if (!name?.trim() || !Array.isArray(genre) || !Array.isArray(timelineEvents)) {
      return res.status(400).json({ error: 'Provide a title name, genre array, and timelineEvents array.' });
    }
    const invalidEvent = timelineEvents.find((event) =>
      !Number.isFinite(Number(event.tsSeconds)) || Number(event.tsSeconds) < 0 ||
      !['trivia', 'character', 'variationPoint', 'glossary'].includes(event.type) || !event.text?.trim() ||
      (event.verified === true && (
        !['file', 'youtube'].includes(event.mediaMode) ||
        (event.mediaMode === 'youtube' && !/^[A-Za-z0-9_-]{11}$/.test(event.youtubeVideoId || '')) ||
        (event.mediaMode === 'file' && !videoAssetUrl)
      )));
    if (invalidEvent) return res.status(400).json({ error: 'Each timeline event needs valid tsSeconds, type, and text.' });

    title = await Title.create({
      name, description, genre, durationSeconds, videoAssetUrl, posterUrl,
      contentType, releaseYear, isTrending,
    });
    const events = timelineEvents.length
      ? await TimelineEvent.insertMany(timelineEvents.map((event) => ({
        titleId: title.id,
        mediaMode: event.mediaMode,
        videoContextKey: getVideoContextKey(event.mediaMode, event.youtubeVideoId, videoAssetUrl),
        verified: event.verified === true,
        tsSeconds: Number(event.tsSeconds),
        type: event.type,
        text: event.text.trim(),
        payload: event.payload || {},
      })))
      : [];
    res.status(201).json({ title, events });
  } catch (error) {
    if (title) await Title.findByIdAndDelete(title.id).catch(() => {});
    next(error);
  }
});

module.exports = router;
