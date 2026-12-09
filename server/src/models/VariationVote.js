const mongoose = require('mongoose');

const voteEntrySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    optionId: { type: String, required: true },
    votedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const variationVoteSchema = new mongoose.Schema(
  {
    watchSpaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'WatchSpace', required: true },
    timelineEventId: { type: mongoose.Schema.Types.ObjectId, ref: 'TimelineEvent', required: true },
    status: { type: String, enum: ['open', 'closed'], default: 'open' },
    votes: [voteEntrySchema],
    winnerOptionId: { type: String, default: null },
    openedAt: { type: Date, default: Date.now },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

variationVoteSchema.index({ watchSpaceId: 1, timelineEventId: 1 }, { unique: true });

module.exports = mongoose.model('VariationVote', variationVoteSchema);
