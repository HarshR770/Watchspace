const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

function issueToken(user) {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not configured.');
  return jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

function checkJwtConfiguration(res) {
  if (process.env.JWT_SECRET) return true;
  res.status(503).json({ error: 'Authentication is not configured. Add JWT_SECRET to server/.env and restart the backend.' });
  return false;
}

router.post('/register', async (req, res, next) => {
  try {
    if (!checkJwtConfiguration(res)) return;
    const { name, email, password } = req.body;
    if (!name?.trim() || !email?.trim() || typeof password !== 'string') {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (await User.exists({ email: normalizedEmail })) return res.status(409).json({ error: 'An account with that email already exists.' });

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash: await bcrypt.hash(password, 12),
    });
    return res.status(201).json({
      token: issueToken(user),
      user: { id: user.id, name: user.name, email: user.email, role: user.role, isGuest: user.isGuest },
    });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'An account with that email already exists.' });
    next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    if (!checkJwtConfiguration(res)) return;
    const email = req.body.email?.trim().toLowerCase();
    const password = req.body.password;
    if (!email || typeof password !== 'string') return res.status(400).json({ error: 'Email and password are required.' });

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    return res.json({
      token: issueToken(user),
      user: { id: user.id, name: user.name, email: user.email, role: user.role, isGuest: user.isGuest },
    });
  } catch (error) {
    next(error);
  }
});

// Guest accounts get a random, unusable password and are removed after seven days.
router.post('/guest', async (_req, res, next) => {
  try {
    if (!checkJwtConfiguration(res)) return;
    const guestCode = crypto.randomBytes(3).toString('hex').toUpperCase();
    const randomEmail = `guest-${crypto.randomUUID()}@watchspace.local`;
    const randomPassword = crypto.randomBytes(32).toString('hex');
    const user = await User.create({
      name: `Guest ${guestCode}`,
      email: randomEmail,
      passwordHash: await bcrypt.hash(randomPassword, 12),
      isGuest: true,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    res.status(201).json({
      token: issueToken(user),
      user: { id: user.id, name: user.name, role: user.role, isGuest: true },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: { id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role, isGuest: req.user.isGuest } });
});

router.get('/myprofile', requireAuth, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      isGuest: req.user.isGuest,
      createdAt: req.user.createdAt,
    },
  });
});

router.patch('/myprofile', requireAuth, async (req, res, next) => {
  try {
    const name = req.body.name?.trim();
    if (!name) return res.status(400).json({ error: 'A non-empty name is required.' });
    if (name.length > 80) return res.status(400).json({ error: 'Name must be 80 characters or fewer.' });

    req.user.name = name;
    await req.user.save();
    res.json({
      message: 'Profile updated.',
      user: { id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role, isGuest: req.user.isGuest },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
