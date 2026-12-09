const express = require('express');
const TimelineEvent = require('../models/TimelineEvent');
const VariationVote = require('../models/VariationVote');
const WatchSpace = require('../models/WatchSpace');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

function isParticipant(space, userId) {
  return space.hostUserId.equals(userId) || space.participants.some((person) => person.userId.equals(userId));
}

function getOptionIds(event) {
  return (event.payload?.options || []).map((option) =>
    typeof option === 'string' ? option : option.id,
  ).filter(Boolean);
}

async function getRoomAndEvent(req, res) {
  const space = await WatchSpace.findById(req.params.watchSpaceId);
  if (!space) {
    res.status(404).json({ error: 'Watch Space not found.' });
    return null;
  }
  if (!isParticipant(space, req.user.id)) {
    res.status(403).json({ error: 'Join this Watch Space first.' });
    return null;
  }
  if (!space.votingEnabled) {
    res.status(409).json({ error: 'Voting is disabled for this Watch Space.' });
    return null;
  }

  const event = await TimelineEvent.findOne({
    _id: req.params.eventId,
    titleId: space.titleId,
    type: 'variationPoint',
  });
  if (!event) {
    res.status(404).json({ error: 'Variation point not found for this title.' });
    return null;
  }
  return { space, event, optionIds: getOptionIds(event) };
}

function makeTally(poll, optionIds) {
  const counts = Object.fromEntries(optionIds.map((id) => [id, 0]));
  for (const vote of poll.votes) {
    if (counts[vote.optionId] !== undefined) counts[vote.optionId] += 1;
  }
  return counts;
}

// The host opens a poll; this creates a single active poll for this room/event.
router.post('/:watchSpaceId/variations/:eventId/open', async (req, res, next) => {
  try {
    const roomInfo = await getRoomAndEvent(req, res);
    if (!roomInfo) return;
    const { space, event, optionIds } = roomInfo;
    if (!space.hostUserId.equals(req.user.id)) return res.status(403).json({ error: 'Only the host can open a vote.' });
    if (optionIds.length < 2) return res.status(400).json({ error: 'This variation needs at least two options.' });

    let poll = await VariationVote.findOne({ watchSpaceId: space.id, timelineEventId: event.id });
    if (poll?.status === 'closed') return res.status(409).json({ error: 'This vote has already been closed.' });
    if (!poll) {
      try {
        poll = await VariationVote.create({ watchSpaceId: space.id, timelineEventId: event.id });
      } catch (error) {
        if (error.code !== 11000) throw error;
        poll = await VariationVote.findOne({ watchSpaceId: space.id, timelineEventId: event.id });
      }
    }

    const eventPayload = {
      watchSpaceId: String(space.id),
      variationId: String(event.id),
      options: event.payload.options,
      openedAt: poll.openedAt,
    };
    req.app.get('io').to(String(space.id)).emit('room.variation.voteOpen', eventPayload);
    res.status(201).json({ pollId: poll.id, status: poll.status, options: event.payload.options });
  } catch (error) {
    next(error);
  }
});

// Each participant can vote once and change their vote until the host closes the poll.
router.post('/:watchSpaceId/variations/:eventId/votes', async (req, res, next) => {
  try {
    const roomInfo = await getRoomAndEvent(req, res);
    if (!roomInfo) return;
    const { space, event, optionIds } = roomInfo;
    const { optionId } = req.body;
    if (!optionIds.includes(optionId)) return res.status(400).json({ error: 'Choose one of the listed options.' });

    const poll = await VariationVote.findOne({ watchSpaceId: space.id, timelineEventId: event.id });
    if (!poll || poll.status !== 'open') return res.status(409).json({ error: 'The host has not opened this vote or it is already closed.' });

    const existingVote = poll.votes.find((vote) => vote.userId.equals(req.user.id));
    if (existingVote) {
      existingVote.optionId = optionId;
      existingVote.votedAt = new Date();
    } else {
      poll.votes.push({ userId: req.user.id, optionId });
    }
    await poll.save();

    const tally = makeTally(poll, optionIds);
    const update = { variationId: String(event.id), tally, totalVotes: poll.votes.length };
    req.app.get('io').to(String(space.id)).emit('room.variation.voteUpdate', update);
    res.json({ status: poll.status, ...update });
  } catch (error) {
    next(error);
  }
});

router.get('/:watchSpaceId/variations/:eventId/votes', async (req, res, next) => {
  try {
    const roomInfo = await getRoomAndEvent(req, res);
    if (!roomInfo) return;
    const { space, event, optionIds } = roomInfo;
    const poll = await VariationVote.findOne({ watchSpaceId: space.id, timelineEventId: event.id });
    if (!poll) return res.json({ status: 'not-open', tally: makeTally({ votes: [] }, optionIds), totalVotes: 0 });
    res.json({
      status: poll.status,
      tally: makeTally(poll, optionIds),
      totalVotes: poll.votes.length,
      winnerOptionId: poll.winnerOptionId,
    });
  } catch (error) {
    next(error);
  }
});

router.post('/:watchSpaceId/variations/:eventId/close', async (req, res, next) => {
  try {
    const roomInfo = await getRoomAndEvent(req, res);
    if (!roomInfo) return;
    const { space, event, optionIds } = roomInfo;
    if (!space.hostUserId.equals(req.user.id)) return res.status(403).json({ error: 'Only the host can close a vote.' });

    const poll = await VariationVote.findOne({ watchSpaceId: space.id, timelineEventId: event.id });
    if (!poll || poll.status !== 'open') return res.status(409).json({ error: 'There is no open vote to close.' });
    const tally = makeTally(poll, optionIds);
    const winnerOptionId = poll.votes.length
      ? Object.entries(tally).sort(([optionA, countA], [optionB, countB]) => countB - countA || optionA.localeCompare(optionB))[0][0]
      : null;

    poll.status = 'closed';
    poll.closedAt = new Date();
    poll.winnerOptionId = winnerOptionId;
    await poll.save();

    const result = { watchSpaceId: String(space.id), variationId: String(event.id), winnerOptionId, tally };
    req.app.get('io').to(String(space.id)).emit('room.variation.applied', result);
    res.json({ status: poll.status, ...result });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
