const { getStore, markDirty } = require('./db');

function bumpBoardSeq(boardId) {
  const s = getStore();
  const board = s.boards.get(boardId);
  if (board) {
    board.seq += 1;
    markDirty();
  }
}

function getBoardSeq(boardId) {
  const s = getStore();
  const board = s.boards.get(boardId);
  return board ? board.seq : 0;
}

function recordOperation(boardId, userId, type, payload) {
  const s = getStore();
  const board = s.boards.get(boardId);
  if (!board) throw new Error('Board not found');

  board.seq += 1;
  const seq = board.seq;
  const id = s.opIdCounter++;
  markDirty();

  s.operations.set(id, {
    id,
    boardId,
    seq,
    userId,
    type,
    payload: JSON.parse(JSON.stringify(payload)),
    undone: false,
    createdAt: Date.now(),
  });

  return seq;
}

function getOperationsSince(boardId, sinceSeq) {
  const s = getStore();
  const result = [];
  for (const op of s.operations.values()) {
    if (op.boardId === boardId && op.seq > sinceSeq) {
      result.push(op);
    }
  }
  result.sort((a, b) => a.seq - b.seq);
  return result;
}

function getOperationById(opId) {
  const s = getStore();
  return s.operations.get(opId) || null;
}

function getLastUserOperation(boardId, userId) {
  const s = getStore();
  let last = null;
  for (const op of s.operations.values()) {
    if (op.boardId === boardId && op.userId === userId && !op.undone) {
      if (!last || op.seq > last.seq) last = op;
    }
  }
  return last;
}

function undoOperation(boardId, userId, opId) {
  const s = getStore();

  let op;
  if (opId) {
    op = s.operations.get(opId);
    if (op && op.boardId !== boardId) op = null;
  } else {
    op = getLastUserOperation(boardId, userId);
  }

  if (!op) throw new Error('No operation to undo');
  if (op.undone) throw new Error('Operation already undone');
  if (op.userId !== userId) throw new Error('You can only undo your own operations');

  const inverse = computeInverse(op.type, op.payload);

  op.undone = true;
  markDirty();

  if (inverse) {
    applyInverse(boardId, op.type, inverse);
  }

  const payload = {
    undoneOpId: op.id,
    undoneOpSeq: op.seq,
    undoneOpType: op.type,
    inverse: inverse,
  };

  if (op.type === 'column_delete') {
    payload.previousColumn = op.payload;
  }

  const seq = recordOperation(boardId, userId, 'undo', payload);

  return { undoneOpId: op.id, undoneOpType: op.type, seq, inverse };
}

function computeInverse(type, payload) {
  switch (type) {
    case 'card_create':
      return { action: 'card_delete', cardId: payload.cardId, columnId: payload.columnId };
    case 'card_delete':
      return {
        action: 'card_create',
        cardId: payload.cardId,
        columnId: payload.columnId,
        title: payload.title,
        description: payload.description,
        position: payload.position,
        createdBy: payload.createdBy,
      };
    case 'card_update':
      return {
        action: 'card_update',
        cardId: payload.cardId,
        title: payload.previousTitle,
        description: payload.previousDescription,
      };
    case 'card_move':
      return {
        action: 'card_move',
        cardId: payload.cardId,
        fromColumnId: payload.toColumnId,
        toColumnId: payload.fromColumnId,
        position: payload.previousPosition,
      };
    case 'column_create':
      return { action: 'column_delete', columnId: payload.columnId };
    case 'column_delete':
      return {
        action: 'column_create',
        columnId: payload.columnId,
        title: payload.title,
        position: payload.position,
        boardId: payload.boardId,
        createdAt: payload.createdAt,
        deletedCards: payload.deletedCards || [],
      };
    case 'column_update':
      return { action: 'column_update', columnId: payload.columnId, title: payload.previousTitle };
    case 'column_move':
      return { action: 'column_move', columnId: payload.columnId, position: payload.previousPosition };
    default:
      return null;
  }
}

function applyInverse(boardId, originalType, inverse) {
  const s = getStore();

  switch (inverse.action) {
    case 'card_delete': {
      s.cards.delete(inverse.cardId);
      break;
    }
    case 'card_create': {
      const col = s.columns.get(inverse.columnId);
      if (col) {
        s.cards.set(inverse.cardId, {
          id: inverse.cardId,
          columnId: inverse.columnId,
          title: inverse.title,
          description: inverse.description,
          position: inverse.position,
          createdBy: inverse.createdBy,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          version: 1,
        });
      }
      break;
    }
    case 'card_update': {
      const card = s.cards.get(inverse.cardId);
      if (card) {
        if (inverse.title !== undefined) card.title = inverse.title;
        if (inverse.description !== undefined) card.description = inverse.description;
        card.updatedAt = Date.now();
        markDirty();
      }
      break;
    }
    case 'card_move': {
      const card = s.cards.get(inverse.cardId);
      if (card) {
        card.columnId = inverse.toColumnId;
        card.position = inverse.position;
        card.updatedAt = Date.now();
        markDirty();
      }
      break;
    }
    case 'column_delete': {
      const col = s.columns.get(inverse.columnId);
      if (col) {
        for (const [cid, card] of s.cards.entries()) {
          if (card.columnId === inverse.columnId) s.cards.delete(cid);
        }
        s.columns.delete(inverse.columnId);
      }
      break;
    }
    case 'column_create': {
      s.columns.set(inverse.columnId, {
        id: inverse.columnId,
        boardId,
        title: inverse.title,
        position: inverse.position,
        createdAt: Date.now(),
      });
      if (inverse.deletedCards) {
        for (const c of inverse.deletedCards) {
          s.cards.set(c.id, { ...c });
        }
      }
      break;
    }
    case 'column_update': {
      const col = s.columns.get(inverse.columnId);
      if (col) {
        col.title = inverse.title;
        markDirty();
      }
      break;
    }
    case 'column_move': {
      const col = s.columns.get(inverse.columnId);
      if (col) {
        col.position = inverse.position;
        markDirty();
      }
      break;
    }
  }
}

function getOperationHistory(boardId, limit) {
  const s = getStore();
  limit = Math.min(limit || 50, 200);
  const result = [];
  for (const op of s.operations.values()) {
    if (op.boardId === boardId) {
      const user = s.users.get(op.userId);
      result.push({ ...op, username: user ? user.username : '' });
    }
  }
  result.sort((a, b) => b.seq - a.seq);
  return result.slice(0, limit);
}

module.exports = {
  bumpBoardSeq, getBoardSeq, recordOperation,
  getOperationsSince, getOperationById,
  getLastUserOperation, undoOperation,
  getOperationHistory,
};
