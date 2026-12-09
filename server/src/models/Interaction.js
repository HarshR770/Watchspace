const mongoose = require('mongoose');

const interactionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    titleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Title', required: true },
    watchedSeconds: { type: Number, min: 0, default: 0 },
    completed: { type: Boolean, default: false },
    rating: { type: Number, min: 1, max: 5 },
  },
  { timestamps: true },
);

interactionSchema.index({ userId: 1, titleId: 1 }, { unique: true });

module.exports = mongoose.model('Interaction', interactionSchema);
