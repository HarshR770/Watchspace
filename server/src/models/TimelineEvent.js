const mongoose = require('mongoose');

const timelineEventSchema = new mongoose.Schema(
  {
    titleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Title', required: true, index: true },
    watchSpaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'WatchSpace', default: null, index: true },
    mediaMode: { type: String, enum: ['file', 'youtube'] },
    videoContextKey: { type: String, default: '', index: true },
    verified: { type: Boolean, default: false, index: true },
    tsSeconds: { type: Number, required: true, min: 0, index: true },
    type: { type: String, enum: ['trivia', 'character', 'variationPoint', 'glossary'], required: true },
    text: { type: String, required: true, trim: true },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

timelineEventSchema.index({ titleId: 1, tsSeconds: 1 });
timelineEventSchema.index({ titleId: 1, mediaMode: 1, videoContextKey: 1, watchSpaceId: 1, verified: 1, tsSeconds: 1 });
module.exports = mongoose.model('TimelineEvent', timelineEventSchema);
