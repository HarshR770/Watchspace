const express = require('express');
const Interaction = require('../models/Interaction');
const Title = require('../models/Title');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// This small, live calculation uses viewing history and community ratings.
router.get('/', async (req, res, next) => {
  try {
    const [history, communityLikes] = await Promise.all([
      Interaction.find({ userId: req.user.id }).populate('titleId', 'genre'),
      Interaction.aggregate([
        { $match: { $or: [{ completed: true }, { rating: { $gte: 4 } }] } },
        { $group: { _id: '$titleId', likes: { $sum: 1 } } },
      ]),
    ]);

    const seenTitleIds = history.map((item) => item.titleId?._id).filter(Boolean);
    const genrePreferences = new Map();
    for (const item of history) {
      const liked = item.completed || item.rating >= 4;
      if (!liked || !item.titleId) continue;
      const weight = item.rating || 4;
      for (const genre of item.titleId.genre) {
        genrePreferences.set(genre, (genrePreferences.get(genre) || 0) + weight);
      }
    }

    const maxGenreWeight = Math.max(1, ...genrePreferences.values());
    const likeCounts = new Map(communityLikes.map((item) => [String(item._id), item.likes]));
    const maxLikeCount = Math.max(1, ...likeCounts.values());
    const titles = await Title.find({ _id: { $nin: seenTitleIds } });

    const recommendations = titles.map((title) => {
      const matchingGenres = title.genre.filter((genre) => genrePreferences.has(genre));
      const genreScore = matchingGenres.reduce((sum, genre) => sum + genrePreferences.get(genre), 0) / maxGenreWeight;
      const likeCount = likeCounts.get(String(title.id)) || 0;
      const popularityScore = likeCount / maxLikeCount;
      return {
        title,
        score: Number((genreScore * 0.7 + popularityScore * 0.3).toFixed(3)),
        reasons: [
          ...(matchingGenres.length ? [`Matches your interest in ${matchingGenres.join(', ')}`] : []),
          ...(likeCount ? [`Liked by ${likeCount} Watchspace user${likeCount === 1 ? '' : 's'}`] : []),
        ],
      };
    }).sort((a, b) => b.score - a.score).slice(0, 10);

    res.json({ recommendations, method: 'genre-interest + community-likes' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
