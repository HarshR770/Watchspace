const mongoose = require('mongoose');

const chatMessageSchema = new mongoose.Schema(
  {
    watchSpaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'WatchSpace', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 1000 },
    tsSeconds: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true },
);

module.exports = mongoose.model('ChatMessage', chatMessageSchema);
