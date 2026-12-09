const express = require('express');
const mongoose = require('mongoose');
const FriendRequest = require('../models/FriendRequest');
const RoomInvite = require('../models/RoomInvite');
const WatchSpace = require('../models/WatchSpace');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.post('/:watchSpaceId/invites', async (req, res, next) => {
  try {
    const { friendId } = req.body;
    if (!mongoose.isValidObjectId(friendId)) return res.status(400).json({ error: 'A valid friendId is required.' });
    if (!mongoose.isValidObjectId(req.params.watchSpaceId)) return res.status(400).json({ error: 'A valid watch party ID is required.' });

    const space = await WatchSpace.findById(req.params.watchSpaceId);
    if (!space) return res.status(404).json({ error: 'Watch party not found.' });
    const roomMember = space.hostUserId.equals(req.user.id) || space.participants.some((person) => person.userId.equals(req.user.id));
    if (!roomMember) return res.status(403).json({ error: 'Join this watch party before inviting friends.' });
    if (space.status === 'ended' || space.status === 'locked') return res.status(409).json({ error: 'This watch party is not accepting invites.' });

    const friendship = await FriendRequest.findOne({
      status: 'accepted',
      $or: [
        { fromUserId: req.user.id, toUserId: friendId },
        { fromUserId: friendId, toUserId: req.user.id },
      ],
    });
    if (!friendship) return res.status(403).json({ error: 'You can invite friends on your friends list.' });
    if (space.participants.some((person) => person.userId.equals(friendId))) return res.status(409).json({ error: 'Your friend is already in this party.' });

    const currentInvite = await RoomInvite.findOne({ watchSpaceId: space.id, inviteeId: friendId, status: 'pending', expiresAt: { $gt: new Date() } });
    if (currentInvite) return res.json({ invitation: currentInvite, alreadyInvited: true });

    const invitation = await RoomInvite.create({
      watchSpaceId: space.id,
      inviterId: req.user.id,
      inviteeId: friendId,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    const event = {
      invitationId: invitation.id,
      watchSpaceId: String(space.id),
      roomName: space.name,
      inviteCode: space.inviteCode,
      inviter: { id: req.user.id, name: req.user.name },
    };
    req.app.get('io').to(`user:${friendId}`).emit('room.invite', event);
    res.status(201).json({ invitation, message: 'Invite sent to your friend.' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
