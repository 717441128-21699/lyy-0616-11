const { v4: uuidv4 } = require('uuid');
const { getStore, markDirty } = require('./db');
const { generateKeyBetween } = require('./fractional');
const { recordOperation, bumpBoardSeq } = require('./history');

const ROLES = { OWNER: 'owner', ADMIN: 'admin', MEMBER: 'member', VIEWER: 'viewer' };

function canEdit(role) {
  return role === ROLES.OWNER || role === ROLES.ADMIN || role === ROLES.MEMBER;
}

function canAdmin(role) {
  return role === ROLES.OWNER || role === ROLES.ADMIN;
}

function isOwner(role) {
  return role === ROLES.OWNER;
}

function getMemberRole(boardId, userId) {
  const s = getStore();
  const key = `${boardId}:${userId}`;
  const m = s.boardMembers.get(key);
  return m ? m.role : null;
}

function createBoard(userId, title) {
  const s = getStore();
  const id = uuidv4();
  s.boards.set(id, { id, title, createdBy: userId, createdAt: Date.now(), seq: 0 });
  s.boardMembers.set(`${id}:${userId}`, { boardId: id, userId, role: ROLES.OWNER, joinedAt: Date.now() });
  return { id, title, createdBy: userId };
}

function getBoard(boardId, userId) {
  const s = getStore();
  const role = getMemberRole(boardId, userId);
  if (!role) throw new Error('Access denied');

  const board = s.boards.get(boardId);
  if (!board) throw new Error('Board not found');

  const columns = [];
  for (const col of s.columns.values()) {
    if (col.boardId === boardId) columns.push(col);
  }
  columns.sort((a, b) => a.position.localeCompare(b.position));

  const cards = [];
  for (const card of s.cards.values()) {
    const col = s.columns.get(card.columnId);
    if (col && col.boardId === boardId) {
      cards.push({
        ...card,
        createdByName: (s.users.get(card.createdBy) || {}).username || '',
      });
    }
  }
  cards.sort((a, b) => a.position.localeCompare(b.position));

  const members = [];
  for (const m of s.boardMembers.values()) {
    if (m.boardId === boardId) {
      const u = s.users.get(m.userId);
      members.push({ userId: m.userId, role: m.role, username: u ? u.username : '' });
    }
  }

  return { ...board, role, columns, cards, members };
}

function listBoards(userId) {
  const s = getStore();
  const result = [];
  for (const m of s.boardMembers.values()) {
    if (m.userId === userId) {
      const b = s.boards.get(m.boardId);
      if (b) result.push({ ...b, role: m.role });
    }
  }
  return result;
}

function addMember(boardId, operatorId, targetUserId, role) {
  const s = getStore();
  const operatorRole = getMemberRole(boardId, operatorId);
  if (!canAdmin(operatorRole)) throw new Error('Permission denied');

  const existing = getMemberRole(boardId, targetUserId);
  if (existing) throw new Error('User is already a member');

  s.boardMembers.set(`${boardId}:${targetUserId}`, {
    boardId, userId: targetUserId, role: role || ROLES.MEMBER, joinedAt: Date.now(),
  });

  bumpBoardSeq(boardId);
  return { boardId, userId: targetUserId, role: role || ROLES.MEMBER };
}

function removeMember(boardId, operatorId, targetUserId) {
  const s = getStore();
  const operatorRole = getMemberRole(boardId, operatorId);
  if (!canAdmin(operatorRole)) throw new Error('Permission denied');

  const targetRole = getMemberRole(boardId, targetUserId);
  if (targetRole === ROLES.OWNER) throw new Error('Cannot remove owner');

  s.boardMembers.delete(`${boardId}:${targetUserId}`);
  bumpBoardSeq(boardId);
}

function updateMemberRole(boardId, operatorId, targetUserId, newRole) {
  const s = getStore();
  const operatorRole = getMemberRole(boardId, operatorId);
  if (!isOwner(operatorRole)) throw new Error('Only owner can change roles');
  if (newRole === ROLES.OWNER) throw new Error('Use transfer ownership instead');

  const key = `${boardId}:${targetUserId}`;
  const m = s.boardMembers.get(key);
  if (m) {
    m.role = newRole;
    markDirty();
  }
  bumpBoardSeq(boardId);
}

function createColumn(boardId, userId, title, beforeColumnId) {
  const s = getStore();
  const role = getMemberRole(boardId, userId);
  if (!canEdit(role)) throw new Error('Permission denied');

  let position;
  if (beforeColumnId) {
    const before = s.columns.get(beforeColumnId);
    const boardCols = [];
    for (const col of s.columns.values()) {
      if (col.boardId === boardId) boardCols.push(col);
    }
    boardCols.sort((a, b) => a.position.localeCompare(b.position));

    let prevPos = null;
    for (const c of boardCols) {
      if (c.id === beforeColumnId) break;
      prevPos = c.position;
    }
    position = generateKeyBetween(prevPos, before ? before.position : null);
  } else {
    let lastPos = null;
    for (const col of s.columns.values()) {
      if (col.boardId === boardId && (!lastPos || col.position > lastPos)) {
        lastPos = col.position;
      }
    }
    position = generateKeyBetween(lastPos, null);
  }

  const id = uuidv4();
  s.columns.set(id, { id, boardId, title, position, createdAt: Date.now() });

  const seq = recordOperation(boardId, userId, 'column_create', {
    columnId: id, title, position,
  });

  return { id, boardId, title, position, seq };
}

function updateColumn(columnId, userId, title) {
  const s = getStore();
  const col = s.columns.get(columnId);
  if (!col) throw new Error('Column not found');

  const role = getMemberRole(col.boardId, userId);
  if (!canEdit(role)) throw new Error('Permission denied');

  const prevTitle = col.title;
  col.title = title;
  markDirty();

  const seq = recordOperation(col.boardId, userId, 'column_update', {
    columnId, title, previousTitle: prevTitle,
  });

  return { columnId, title, seq };
}

function deleteColumn(columnId, userId) {
  const s = getStore();
  const col = s.columns.get(columnId);
  if (!col) throw new Error('Column not found');

  const role = getMemberRole(col.boardId, userId);
  if (!canEdit(role)) throw new Error('Permission denied');

  const deletedCards = [];
  for (const [cid, card] of s.cards.entries()) {
    if (card.columnId === columnId) {
      deletedCards.push({ ...card });
      s.cards.delete(cid);
    }
  }
  deletedCards.sort((a, b) => a.position.localeCompare(b.position));

  const columnData = {
    columnId: col.id,
    title: col.title,
    position: col.position,
    boardId: col.boardId,
    createdAt: col.createdAt,
  };

  s.columns.delete(columnId);

  const seq = recordOperation(col.boardId, userId, 'column_delete', {
    ...columnData,
    deletedCards,
  });

  return { columnId, boardId: col.boardId, seq };
}

function moveColumn(columnId, userId, beforeColumnId) {
  const s = getStore();
  const col = s.columns.get(columnId);
  if (!col) throw new Error('Column not found');

  const role = getMemberRole(col.boardId, userId);
  if (!canEdit(role)) throw new Error('Permission denied');

  let newPosition;
  if (beforeColumnId) {
    const before = s.columns.get(beforeColumnId);
    const boardCols = [];
    for (const c of s.columns.values()) {
      if (c.boardId === col.boardId && c.id !== columnId) boardCols.push(c);
    }
    boardCols.sort((a, b) => a.position.localeCompare(b.position));

    let prevPos = null;
    for (const c of boardCols) {
      if (c.id === beforeColumnId) break;
      prevPos = c.position;
    }
    newPosition = generateKeyBetween(prevPos, before ? before.position : null);
  } else {
    let lastPos = null;
    for (const c of s.columns.values()) {
      if (c.boardId === col.boardId && c.id !== columnId && (!lastPos || c.position > lastPos)) {
        lastPos = c.position;
      }
    }
    newPosition = generateKeyBetween(lastPos, null);
  }

  const previousPosition = col.position;
  col.position = newPosition;
  markDirty();

  const seq = recordOperation(col.boardId, userId, 'column_move', {
    columnId, newPosition, previousPosition, beforeColumnId,
  });

  return { columnId, position: newPosition, seq };
}

module.exports = {
  ROLES, canEdit, canAdmin, isOwner, getMemberRole,
  createBoard, getBoard, listBoards,
  addMember, removeMember, updateMemberRole,
  createColumn, updateColumn, deleteColumn, moveColumn,
};
