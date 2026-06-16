const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const { register, login, authMiddleware, getUser } = require('./auth');
const {
  createBoard, getBoard, listBoards,
  addMember, removeMember, updateMemberRole,
  createColumn, updateColumn, deleteColumn, moveColumn,
  getMemberRole, canEdit,
} = require('./board');
const { createCard, updateCard, moveCard, deleteCard } = require('./card');
const { undoOperation, getOperationHistory, getOperationsSince } = require('./history');
const { setupSocketIO, broadcastOperation, broadcastConflict } = require('./sync');
const { getStore } = require('./db');

const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

setupSocketIO(io);

app.post('/api/auth/register', (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
    if (password.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters' });
    const result = register(username, password);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
    const result = login(username, password);
    res.json(result);
  } catch (err) {
    res.status(401).json({ error: err.message });
  }
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  const user = getUser(req.user.userId);
  res.json({ id: user.id, username: user.username });
});

app.post('/api/boards', authMiddleware, (req, res) => {
  try {
    const { title } = req.body;
    if (!title) return res.status(400).json({ error: 'Title required' });
    const board = createBoard(req.user.userId, title);
    res.json(board);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/boards', authMiddleware, (req, res) => {
  try {
    const boards = listBoards(req.user.userId);
    res.json(boards);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/boards/:boardId', authMiddleware, (req, res) => {
  try {
    const board = getBoard(req.params.boardId, req.user.userId);
    res.json(board);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.post('/api/boards/:boardId/members', authMiddleware, (req, res) => {
  try {
    const { userId: targetUserId, role } = req.body;
    if (!targetUserId) return res.status(400).json({ error: 'userId required' });
    const result = addMember(req.params.boardId, req.user.userId, targetUserId, role);
    res.json(result);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.delete('/api/boards/:boardId/members/:userId', authMiddleware, (req, res) => {
  try {
    removeMember(req.params.boardId, req.user.userId, req.params.userId);
    res.json({ ok: true });
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.patch('/api/boards/:boardId/members/:userId', authMiddleware, (req, res) => {
  try {
    const { role } = req.body;
    if (!role) return res.status(400).json({ error: 'role required' });
    updateMemberRole(req.params.boardId, req.user.userId, req.params.userId, role);
    res.json({ ok: true });
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.post('/api/boards/:boardId/columns', authMiddleware, (req, res) => {
  try {
    const { title, beforeColumnId } = req.body;
    if (!title) return res.status(400).json({ error: 'Title required' });
    const result = createColumn(req.params.boardId, req.user.userId, title, beforeColumnId);
    broadcastOperation(io, req.params.boardId, result.seq, 'column_create',
      { columnId: result.id, title, position: result.position },
      req.user.userId, req.user.username);
    res.json(result);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.patch('/api/columns/:columnId', authMiddleware, (req, res) => {
  try {
    const { title } = req.body;
    if (!title) return res.status(400).json({ error: 'Title required' });
    const result = updateColumn(req.params.columnId, req.user.userId, title);
    const s = getStore();
    const col = s.columns.get(req.params.columnId);
    if (col) {
      broadcastOperation(io, col.boardId, result.seq, 'column_update',
        { columnId: req.params.columnId, title },
        req.user.userId, req.user.username);
    }
    res.json(result);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.delete('/api/columns/:columnId', authMiddleware, (req, res) => {
  try {
    const result = deleteColumn(req.params.columnId, req.user.userId);
    broadcastOperation(io, result.boardId, result.seq, 'column_delete',
      { columnId: req.params.columnId },
      req.user.userId, req.user.username);
    res.json(result);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.patch('/api/columns/:columnId/move', authMiddleware, (req, res) => {
  try {
    const { beforeColumnId } = req.body;
    const result = moveColumn(req.params.columnId, req.user.userId, beforeColumnId);
    const s = getStore();
    const col = s.columns.get(req.params.columnId);
    if (col) {
      broadcastOperation(io, col.boardId, result.seq, 'column_move',
        { columnId: req.params.columnId, newPosition: result.position, beforeColumnId },
        req.user.userId, req.user.username);
    }
    res.json(result);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.post('/api/columns/:columnId/cards', authMiddleware, (req, res) => {
  try {
    const { title, description, afterCardId, beforeCardId } = req.body;
    if (!title) return res.status(400).json({ error: 'Title required' });
    const result = createCard(req.params.columnId, req.user.userId, title, description, afterCardId, beforeCardId);

    const s = getStore();
    const col = s.columns.get(req.params.columnId);
    if (col) {
      broadcastOperation(io, col.boardId, result.seq, 'card_create',
        { cardId: result.id, columnId: req.params.columnId, title, description, position: result.position },
        req.user.userId, req.user.username);
    }
    res.json(result);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.patch('/api/cards/:cardId', authMiddleware, (req, res) => {
  try {
    const result = updateCard(req.params.cardId, req.user.userId, req.body);
    const s = getStore();
    const card = s.cards.get(req.params.cardId);
    if (card) {
      const col = s.columns.get(card.columnId);
      if (col) {
        broadcastOperation(io, col.boardId, result.seq, 'card_update',
          { cardId: req.params.cardId, ...req.body },
          req.user.userId, req.user.username);
      }
    }
    res.json(result);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

const recentCardMoves = new Map();

app.patch('/api/cards/:cardId/move', authMiddleware, (req, res) => {
  try {
    const { targetColumnId, afterCardId, beforeCardId } = req.body;
    if (!targetColumnId) return res.status(400).json({ error: 'targetColumnId required' });

    const s = getStore();
    const prevCard = s.cards.get(req.params.cardId);
    if (!prevCard) throw new Error('Card not found');

    const prevCol = s.columns.get(prevCard.columnId);
    const newCol = s.columns.get(targetColumnId);
    const prevColTitle = prevCol ? prevCol.title : '';
    const newColTitle = newCol ? newCol.title : '';

    const key = `${prevCol ? prevCol.boardId : ''}:${req.params.cardId}`;
    const now = Date.now();

    if (recentCardMoves.has(key)) {
      const moves = recentCardMoves.get(key);
      for (const move of moves) {
        if (now - move.timestamp < 3000 && move.userId !== req.user.userId) {
          broadcastConflict(io,
            prevCol.boardId, req.params.cardId,
            req.user.userId, req.user.username,
            move.userId, move.username,
            newColTitle, move.targetColTitle,
          );
        }
      }
    }

    if (!recentCardMoves.has(key)) {
      recentCardMoves.set(key, []);
    }
    recentCardMoves.get(key).push({
      userId: req.user.userId,
      username: req.user.username,
      targetColTitle: newColTitle,
      timestamp: now,
    });

    const result = moveCard(req.params.cardId, req.user.userId, targetColumnId, afterCardId, beforeCardId);

    broadcastOperation(io, result.boardId, result.seq, 'card_move',
      {
        cardId: req.params.cardId,
        fromColumnId: result.fromColumnId,
        toColumnId: targetColumnId,
        position: result.position,
      },
      req.user.userId, req.user.username);
    res.json(result);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [key, moves] of recentCardMoves.entries()) {
    const filtered = moves.filter(m => now - m.timestamp < 10000);
    if (filtered.length === 0) {
      recentCardMoves.delete(key);
    } else {
      recentCardMoves.set(key, filtered);
    }
  }
}, 30000);

app.delete('/api/cards/:cardId', authMiddleware, (req, res) => {
  try {
    const result = deleteCard(req.params.cardId, req.user.userId);
    broadcastOperation(io, result.boardId, result.seq, 'card_delete',
      { cardId: req.params.cardId },
      req.user.userId, req.user.username);
    res.json(result);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.post('/api/boards/:boardId/undo', authMiddleware, (req, res) => {
  try {
    const { opId } = req.body;
    const result = undoOperation(req.params.boardId, req.user.userId, opId);
    const s = getStore();
    const undoOp = Array.from(s.operations.values()).find(
      op => op.boardId === req.params.boardId && op.seq === result.seq && op.type === 'undo'
    );
    broadcastOperation(io, req.params.boardId, result.seq, 'undo',
      undoOp ? undoOp.payload : { undoneOpId: result.undoneOpId, undoneOpType: result.undoneOpType, inverse: result.inverse },
      req.user.userId, req.user.username);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/boards/:boardId/history', authMiddleware, (req, res) => {
  try {
    const role = getMemberRole(req.params.boardId, req.user.userId);
    if (!role) return res.status(403).json({ error: 'Access denied' });
    const limit = parseInt(req.query.limit) || 50;
    const history = getOperationHistory(req.params.boardId, limit);
    res.json(history);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/boards/:boardId/ops', authMiddleware, (req, res) => {
  try {
    const role = getMemberRole(req.params.boardId, req.user.userId);
    if (!role) return res.status(403).json({ error: 'Access denied' });
    const since = parseInt(req.query.since) || 0;
    const ops = getOperationsSince(req.params.boardId, since);
    res.json(ops);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.use((err, req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

server.listen(PORT, () => {
  console.log(`Kanban collaborative backend running on port ${PORT}`);
});

module.exports = server;
