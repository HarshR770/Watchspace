const express = require('express');
const mongoose = require('mongoose');
const FriendRequest = require('../models/FriendRequest');
const RoomInvite = require('../models/RoomInvite');
const WatchSpace = require('../models/WatchSpace');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

router.get('/', async (req, res, next) => {
  try {
    const relationships = await FriendRequest.find({
      status: 'accepted',
      $or: [{ fromUserId: req.user.id }, { toUserId: req.user.id }],
    }).populate('fromUserId toUserId', 'name email isGuest');

    const friends = relationships.map((relationship) => {
      const friend = relationship.fromUserId.id === req.user.id
        ? relationship.toUserId
        : relationship.fromUserId;
      return { id: friend.id, name: friend.name, email: friend.isGuest ? '' : friend.email };
    });
    res.json({ friends });
  } catch (error) {
    next(error);
  }
});

router.get('/search', async (req, res, next) => {
  try {
    const query = req.query.q?.trim();
    if (!query || query.length < 2) return res.status(400).json({ error: 'Enter at least 2 characters to search.' });

    const pattern = new RegExp(escapeRegex(query), 'i');
    const users = await require('../models/User').find({
      _id: { $ne: req.user.id },
      $or: [{ name: pattern }, { email: pattern }],
    }).select('_id name email isGuest').limit(10);

    const relationships = await FriendRequest.find({
      $or: [
        { fromUserId: req.user.id, toUserId: { $in: users.map((user) => user.id) } },
        { toUserId: req.user.id, fromUserId: { $in: users.map((user) => user.id) } },
      ],
    });
    const statusByUser = new Map();
    for (const relationship of relationships) {
      const otherUserId = relationship.fromUserId.equals(req.user.id)
        ? String(relationship.toUserId)
        : String(relationship.fromUserId);
      statusByUser.set(otherUserId, {
        status: relationship.status,
        direction: relationship.fromUserId.equals(req.user.id) ? 'sent' : 'received',
        requestId: relationship.id,
      });
    }

    res.json({
      users: users.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.isGuest ? '' : user.email,
        relationship: statusByUser.get(user.id) || { status: 'none' },
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.get('/requests', async (req, res, next) => {
  try {
    const [received, sent] = await Promise.all([
      FriendRequest.find({ toUserId: req.user.id, status: 'pending' }).populate('fromUserId', 'name email isGuest').sort({ createdAt: -1 }),
      FriendRequest.find({ fromUserId: req.user.id, status: 'pending' }).populate('toUserId', 'name email isGuest').sort({ createdAt: -1 }),
    ]);
    res.json({
      received: received.map((request) => ({ id: request.id, user: request.fromUserId, createdAt: request.createdAt })),
      sent: sent.map((request) => ({ id: request.id, user: request.toUserId, createdAt: request.createdAt })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/requests', async (req, res, next) => {
  try {
    const { userId } = req.body;
    if (!mongoose.isValidObjectId(userId)) return res.status(400).json({ error: 'A valid userId is required.' });
    if (String(userId) === String(req.user.id)) return res.status(400).json({ error: 'You cannot add yourself as a friend.' });

    const User = require('../models/User');
    const target = await User.findById(userId).select('_id name');
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const existing = await FriendRequest.findOne({
      $or: [
        { fromUserId: req.user.id, toUserId: target.id },
        { fromUserId: target.id, toUserId: req.user.id },
      ],
    });
    if (existing?.status === 'accepted') return res.status(409).json({ error: 'You are already friends.' });
    if (existing?.status === 'pending') return res.status(409).json({ error: 'A friend request is already pending.' });

    const request = existing || new FriendRequest();
    request.fromUserId = req.user.id;
    request.toUserId = target.id;
    request.status = 'pending';
    await request.save();

    req.app.get('io').to(`user:${target.id}`).emit('friend.request', {
      requestId: request.id,
      fromUser: { id: req.user.id, name: req.user.name },
    });
    res.status(201).json({ request: { id: request.id, status: request.status, toUser: { id: target.id, name: target.name } } });
  } catch (error) {
    next(error);
  }
});

router.patch('/requests/:requestId', async (req, res, next) => {
  try {
    const { action } = req.body;
    if (!['accept', 'decline'].includes(action)) return res.status(400).json({ error: 'action must be accept or decline.' });

    const request = await FriendRequest.findOne({ _id: req.params.requestId, toUserId: req.user.id, status: 'pending' });
    if (!request) return res.status(404).json({ error: 'Pending friend request not found.' });
    request.status = action === 'accept' ? 'accepted' : 'declined';
    await request.save();

    req.app.get('io').to(`user:${request.fromUserId}`).emit('friend.request.updated', {
      requestId: request.id,
      status: request.status,
    });
    res.json({ request: { id: request.id, status: request.status } });
  } catch (error) {
    next(error);
  }
});

router.delete('/:friendId', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.friendId)) return res.status(400).json({ error: 'Invalid friend ID.' });
    const result = await FriendRequest.deleteMany({
      status: 'accepted',
      $or: [
        { fromUserId: req.user.id, toUserId: req.params.friendId },
        { fromUserId: req.params.friendId, toUserId: req.user.id },
      ],
    });
    if (!result.deletedCount) return res.status(404).json({ error: 'Friend not found.' });
    res.json({ message: 'Friend removed.' });
  } catch (error) {
    next(error);
  }
});

router.get('/invitations', async (req, res, next) => {
  try {
    const invitations = await RoomInvite.find({
      inviteeId: req.user.id,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    }).populate('inviterId', 'name').populate({ path: 'watchSpaceId', populate: { path: 'titleId', select: 'name posterUrl contentType' } }).sort({ createdAt: -1 });
    res.json({ invitations: invitations.map((invitation) => ({ ...invitation.toObject(), id: invitation.id })) });
  } catch (error) {
    next(error);
  }
});

router.patch('/invitations/:inviteId', async (req, res, next) => {
  try {
    const { action } = req.body;
    if (!['accept', 'decline'].includes(action)) return res.status(400).json({ error: 'action must be accept or decline.' });

    const invitation = await RoomInvite.findOne({ _id: req.params.inviteId, inviteeId: req.user.id, status: 'pending' });
    if (!invitation || invitation.expiresAt <= new Date()) return res.status(404).json({ error: 'Pending room invitation not found.' });

    if (action === 'decline') {
      invitation.status = 'declined';
      await invitation.save();
      return res.json({ status: invitation.status });
    }

    const space = await WatchSpace.findById(invitation.watchSpaceId);
    if (!space || space.status === 'ended') return res.status(404).json({ error: 'This watch party has ended.' });
    if (space.status === 'locked' && !space.hostUserId.equals(req.user.id)) return res.status(403).json({ error: 'This watch party is locked.' });
    const alreadyJoined = space.participants.some((participant) => participant.userId.equals(req.user.id));
    if (!alreadyJoined && space.participants.length >= space.maxParticipants) return res.status(409).json({ error: 'This watch party is full.' });
    if (!alreadyJoined) {
      space.participants.push({ userId: req.user.id });
      space.peakParticipants = Math.max(space.peakParticipants, space.participants.length);
      await space.save();
    }

    invitation.status = 'accepted';
    await invitation.save();
    const room = await WatchSpace.findById(space.id).populate('titleId').populate('hostUserId', 'name');
    res.json({ status: invitation.status, watchSpace: room });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
