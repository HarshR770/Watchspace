const mongoose = require('mongoose');

const roomInviteSchema = new mongoose.Schema(
  {
    watchSpaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'WatchSpace', required: true },
    inviterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    inviteeId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['pending', 'accepted', 'declined'], default: 'pending' },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

roomInviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('RoomInvite', roomInviteSchema);
