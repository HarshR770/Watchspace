const mongoose = require('mongoose');

const watchSpaceSchema = new mongoose.Schema(
  {
    titleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Title', required: true },
    hostUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    inviteCode: { type: String, required: true, unique: true, index: true },
    name: { type: String, trim: true, default: 'Watch Space' },
    status: { type: String, enum: ['scheduled', 'live', 'ended', 'locked'], default: 'live' },
    endedAt: { type: Date, default: null },
    maxParticipants: { type: Number, min: 2, max: 50, default: 10 },
    peakParticipants: { type: Number, min: 1, default: 1 },
    aiVerbosity: { type: String, enum: ['minimal', 'normal', 'chatty'], default: 'normal' },
    votingEnabled: { type: Boolean, default: false },
    mediaMode: { type: String, enum: ['youtube', 'netflix', 'file'] },
    youtubeVideoId: { type: String, default: '' },
    participants: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        joinedAt: { type: Date, default: Date.now },
      },
    ],
    playback: {
      state: { type: String, enum: ['playing', 'paused', 'seeking', 'buffering'], default: 'paused' },
      positionSeconds: { type: Number, min: 0, default: 0 },
      updatedAt: { type: Date, default: Date.now },
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model('WatchSpace', watchSpaceSchema);
