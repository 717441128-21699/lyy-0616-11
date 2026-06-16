const { verifyToken } = require('./auth');
const { getMemberRole, canEdit } = require('./board');
const { getOperationsSince, getBoardSeq } = require('./history');
const { getStore } = require('./db');

const boardRooms = new Map();
const userBoardMap = new Map();
const pendingMoves = new Map();

function getRoomId(boardId) {
  return `board:${boardId}`;
}

function setupSocketIO(io) {
  io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) {
      return next(new Error('Authentication required'));
    }
    const decoded = verifyToken(token);
    if (!decoded) {
      return next(new Error('Invalid token'));
    }
    socket.user = decoded;
    next();
  });

  io.on('connection', (socket) => {
    const userId = socket.user.userId;

    socket.on('board:join', (boardId, clientSeq, ack) => {
      const role = getMemberRole(boardId, userId);
      if (!role) {
        if (ack) ack({ error: 'Access denied' });
        return;
      }

      const roomId = getRoomId(boardId);
      socket.join(roomId);

      if (!boardRooms.has(boardId)) {
        boardRooms.set(boardId, new Set());
      }
      boardRooms.get(boardId).add(userId);

      if (!userBoardMap.has(userId)) {
        userBoardMap.set(userId, new Set());
      }
      userBoardMap.get(userId).add(boardId);

      socket.data.currentBoardId = boardId;
      socket.data.lastSeq = clientSeq || 0;

      if (typeof clientSeq === 'number' && clientSeq > 0) {
        const missedOps = getOperationsSince(boardId, clientSeq);
        if (ack) ack({ seq: getBoardSeq(boardId), missedOps });
      } else {
        if (ack) ack({ seq: getBoardSeq(boardId), missedOps: [] });
      }
    });

    socket.on('board:leave', (boardId) => {
      const roomId = getRoomId(boardId);
      socket.leave(roomId);

      if (boardRooms.has(boardId)) {
        boardRooms.get(boardId).delete(userId);
        if (boardRooms.get(boardId).size === 0) {
          boardRooms.delete(boardId);
        }
      }
      if (userBoardMap.has(userId)) {
        userBoardMap.get(userId).delete(boardId);
      }
    });

    socket.on('card:move:start', (data) => {
      const { cardId, boardId } = data;
      if (!cardId || !boardId) return;

      const role = getMemberRole(boardId, userId);
      if (!role || !canEdit(role)) {
        socket.emit('error', { message: 'Permission denied' });
        return;
      }

      const s = getStore();
      const card = s.cards.get(cardId);
      if (!card) return;
      const col = s.columns.get(card.columnId);
      if (!col || col.boardId !== boardId) return;

      const moveKey = `${boardId}:${cardId}`;

      const existing = pendingMoves.get(moveKey);
      if (existing && existing.userId !== userId) {
        socket.emit('card:move:conflict', {
          cardId,
          conflictingUserId: existing.userId,
          conflictingUsername: existing.username,
          message: 'Another user is currently moving this card. Your move will override theirs.',
        });
      }

      pendingMoves.set(moveKey, {
        userId,
        username: socket.user.username,
        socketId: socket.id,
        startedAt: Date.now(),
      });

      socket.to(getRoomId(boardId)).emit('card:move:locking', {
        cardId,
        userId,
        username: socket.user.username,
      });
    });

    socket.on('card:move:end', (data) => {
      const { cardId, boardId } = data;
      if (!cardId || !boardId) return;

      const role = getMemberRole(boardId, userId);
      if (!role || !canEdit(role)) {
        socket.emit('error', { message: 'Permission denied' });
        return;
      }

      const s = getStore();
      const card = s.cards.get(cardId);
      if (!card) {
        const moveKey = `${boardId}:${cardId}`;
        pendingMoves.delete(moveKey);
        return;
      }
      const col = s.columns.get(card.columnId);
      if (!col || col.boardId !== boardId) return;

      const moveKey = `${boardId}:${cardId}`;
      pendingMoves.delete(moveKey);

      socket.to(getRoomId(boardId)).emit('card:move:unlocked', {
        cardId,
        userId,
      });
    });

    socket.on('board:sync', (data, ack) => {
      const { boardId, clientSeq } = data;
      const role = getMemberRole(boardId, userId);
      if (!role) {
        if (ack) ack({ error: 'Access denied' });
        return;
      }
      const missedOps = getOperationsSince(boardId, clientSeq || 0);
      if (ack) ack({ seq: getBoardSeq(boardId), missedOps });
    });

    socket.on('disconnecting', () => {
      if (userBoardMap.has(userId)) {
        for (const boardId of userBoardMap.get(userId)) {
          if (boardRooms.has(boardId)) {
            boardRooms.get(boardId).delete(userId);
            if (boardRooms.get(boardId).size === 0) {
              boardRooms.delete(boardId);
            }
          }
        }
        userBoardMap.delete(userId);
      }

      for (const [key, move] of pendingMoves.entries()) {
        if (move.socketId === socket.id) {
          pendingMoves.delete(key);
          const [boardId, cardId] = key.split(':');
          socket.to(getRoomId(boardId)).emit('card:move:unlocked', {
            cardId,
            userId,
          });
        }
      }
    });
  });
}

function broadcastOperation(io, boardId, seq, type, payload, userId, username) {
  const roomId = getRoomId(boardId);
  io.to(roomId).emit('board:operation', {
    boardId,
    seq,
    type,
    payload,
    userId,
    username,
    timestamp: Date.now(),
  });
}

function broadcastConflict(io, boardId, cardId, winnerUserId, winnerUsername, loserUserId, loserUsername, winnerTarget, loserTarget) {
  const roomId = getRoomId(boardId);
  io.to(roomId).emit('card:move:conflict_resolved', {
    boardId,
    cardId,
    winner: { userId: winnerUserId, username: winnerUsername, target: winnerTarget },
    loser: { userId: loserUserId, username: loserUsername, target: loserTarget },
    resolution: 'last_write_wins',
    message: `${winnerUsername} moved the card to "${winnerTarget}" - overriding ${loserUsername}'s move to "${loserTarget}"`,
  });
}

module.exports = { setupSocketIO, broadcastOperation, broadcastConflict };
