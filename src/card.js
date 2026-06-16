const { v4: uuidv4 } = require('uuid');
const { getStore, markDirty } = require('./db');
const { generateKeyBetween } = require('./fractional');
const { recordOperation } = require('./history');
const { getMemberRole, canEdit } = require('./board');

function createCard(columnId, userId, title, description, afterCardId, beforeCardId) {
  const s = getStore();
  const col = s.columns.get(columnId);
  if (!col) throw new Error('Column not found');

  const role = getMemberRole(col.boardId, userId);
  if (!canEdit(role)) throw new Error('Permission denied');

  let afterPos = null;
  let beforePos = null;

  if (afterCardId) {
    const afterCard = s.cards.get(afterCardId);
    if (afterCard) afterPos = afterCard.position;
  }
  if (beforeCardId) {
    const beforeCard = s.cards.get(beforeCardId);
    if (beforeCard) beforePos = beforeCard.position;
  }

  if (!afterCardId && !beforeCardId) {
    let lastPos = null;
    for (const card of s.cards.values()) {
      if (card.columnId === columnId && (!lastPos || card.position > lastPos)) {
        lastPos = card.position;
      }
    }
    afterPos = lastPos;
    beforePos = null;
  }

  const position = generateKeyBetween(afterPos, beforePos);

  const id = uuidv4();
  const now = Date.now();
  s.cards.set(id, {
    id, columnId, title, description: description || '',
    position, createdBy: userId, createdAt: now, updatedAt: now, version: 1,
  });

  const seq = recordOperation(col.boardId, userId, 'card_create', {
    cardId: id, columnId, title, description: description || '', position,
  });

  return { id, columnId, title, description: description || '', position, seq };
}

function updateCard(cardId, userId, updates) {
  const s = getStore();
  const card = s.cards.get(cardId);
  if (!card) throw new Error('Card not found');

  const col = s.columns.get(card.columnId);
  if (!col) throw new Error('Column not found');

  const role = getMemberRole(col.boardId, userId);
  if (!canEdit(role)) throw new Error('Permission denied');

  const allowedFields = ['title', 'description'];
  const previousValues = {};
  for (const field of allowedFields) {
    if (updates[field] !== undefined) {
      previousValues[`previous${field[0].toUpperCase()}${field.slice(1)}`] = card[field];
      card[field] = updates[field];
    }
  }
  card.updatedAt = Date.now();
  markDirty();

  const seq = recordOperation(col.boardId, userId, 'card_update', {
    cardId,
    ...previousValues,
    ...updates,
  });

  return { cardId, ...updates, seq };
}

function moveCard(cardId, userId, targetColumnId, afterCardId, beforeCardId) {
  const s = getStore();
  const card = s.cards.get(cardId);
  if (!card) throw new Error('Card not found');

  const srcCol = s.columns.get(card.columnId);
  if (!srcCol) throw new Error('Source column not found');

  const targetCol = s.columns.get(targetColumnId);
  if (!targetCol) throw new Error('Target column not found');
  if (targetCol.boardId !== srcCol.boardId) throw new Error('Cannot move across boards');

  const role = getMemberRole(srcCol.boardId, userId);
  if (!canEdit(role)) throw new Error('Permission denied');

  let afterPos = null;
  let beforePos = null;

  if (afterCardId) {
    const afterCard = s.cards.get(afterCardId);
    if (afterCard) afterPos = afterCard.position;
  }
  if (beforeCardId) {
    const beforeCard = s.cards.get(beforeCardId);
    if (beforeCard) beforePos = beforeCard.position;
  }

  if (!afterCardId && !beforeCardId) {
    let lastPos = null;
    for (const c of s.cards.values()) {
      if (c.columnId === targetColumnId && c.id !== cardId && (!lastPos || c.position > lastPos)) {
        lastPos = c.position;
      }
    }
    afterPos = lastPos;
    beforePos = null;
  }

  const position = generateKeyBetween(afterPos, beforePos);

  const previousColumnId = card.columnId;
  const previousPosition = card.position;

  card.columnId = targetColumnId;
  card.position = position;
  card.updatedAt = Date.now();
  markDirty();

  const seq = recordOperation(srcCol.boardId, userId, 'card_move', {
    cardId,
    fromColumnId: previousColumnId,
    toColumnId: targetColumnId,
    previousPosition,
    newPosition: position,
    afterCardId: afterCardId || null,
    beforeCardId: beforeCardId || null,
  });

  return {
    cardId,
    fromColumnId: previousColumnId,
    toColumnId: targetColumnId,
    position,
    seq,
    boardId: srcCol.boardId,
  };
}

function deleteCard(cardId, userId) {
  const s = getStore();
  const card = s.cards.get(cardId);
  if (!card) throw new Error('Card not found');

  const col = s.columns.get(card.columnId);
  if (!col) throw new Error('Column not found');

  const role = getMemberRole(col.boardId, userId);
  if (!canEdit(role)) throw new Error('Permission denied');

  s.cards.delete(cardId);

  const seq = recordOperation(col.boardId, userId, 'card_delete', {
    cardId,
    columnId: card.columnId,
    title: card.title,
    description: card.description,
    position: card.position,
    createdBy: card.createdBy,
  });

  return { cardId, boardId: col.boardId, seq };
}

module.exports = { createCard, updateCard, moveCard, deleteCard };
