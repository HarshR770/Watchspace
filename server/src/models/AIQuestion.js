const mongoose = require('mongoose');

const aiQuestionSchema = new mongoose.Schema(
  {
    watchSpaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'WatchSpace', required: true, index: true },
    titleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Title', required: true, index: true },
    mediaMode: { type: String, enum: ['file', 'youtube', 'netflix'], required: true },
    videoContextKey: { type: String, default: '' },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    currentTs: { type: Number, min: 0, required: true },
    question: { type: String, required: true, trim: true, maxlength: 500 },
    sourceEvents: [{ type: mongoose.Schema.Types.ObjectId, ref: 'TimelineEvent' }],
  },
  { timestamps: true },
);

module.exports = mongoose.model('AIQuestion', aiQuestionSchema);
