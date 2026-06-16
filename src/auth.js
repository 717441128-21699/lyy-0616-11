const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { getStore } = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || 'kanban-collab-secret-change-in-prod';
const JWT_EXPIRES = '7d';

function hashPassword(password) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(password + 'kanban-salt').digest('hex');
}

function register(username, password) {
  const s = getStore();
  for (const u of s.users.values()) {
    if (u.username === username) throw new Error('Username already exists');
  }
  const id = uuidv4();
  const passwordHash = hashPassword(password);
  s.users.set(id, { id, username, passwordHash, createdAt: Date.now() });
  const token = signToken(id, username);
  return { id, username, token };
}

function login(username, password) {
  const s = getStore();
  let user = null;
  for (const u of s.users.values()) {
    if (u.username === username) { user = u; break; }
  }
  if (!user) throw new Error('User not found');
  if (user.passwordHash !== hashPassword(password)) throw new Error('Invalid password');
  const token = signToken(user.id, user.username);
  return { id: user.id, username: user.username, token };
}

function signToken(userId, username) {
  return jwt.sign({ userId, username }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
}

function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }
  const decoded = verifyToken(auth.slice(7));
  if (!decoded) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  req.user = decoded;
  next();
}

function getUser(userId) {
  const s = getStore();
  const u = s.users.get(userId);
  if (!u) return null;
  return { id: u.id, username: u.username, createdAt: u.createdAt };
}

module.exports = { register, login, verifyToken, authMiddleware, getUser, JWT_SECRET };
