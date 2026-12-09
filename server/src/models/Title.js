const mongoose = require('mongoose');

const titleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    genre: [{ type: String, trim: true }],
    durationSeconds: { type: Number, min: 0, default: 0 },
    videoAssetUrl: { type: String, default: '' },
    posterUrl: { type: String, default: '' },
    contentType: { type: String, enum: ['movie', 'series', 'anime'], default: 'movie' },
    releaseYear: { type: Number, min: 1900, max: 2200 },
    isTrending: { type: Boolean, default: false },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Title', titleSchema);
