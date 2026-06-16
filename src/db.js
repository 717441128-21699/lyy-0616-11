const store = {
  users: new Map(),
  boards: new Map(),
  boardMembers: new Map(),
  columns: new Map(),
  cards: new Map(),
  operations: new Map(),
  opIdCounter: 1,
};

function getStore() {
  return store;
}

module.exports = { getStore };
