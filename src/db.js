const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.KANBAN_DATA_DIR || path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'kanban.json');

let store = {
  users: new Map(),
  boards: new Map(),
  boardMembers: new Map(),
  columns: new Map(),
  cards: new Map(),
  operations: new Map(),
  opIdCounter: 1,
};

let saveTimeout = null;
let pendingSave = false;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function serializeMap(map) {
  const obj = {};
  for (const [k, v] of map.entries()) {
    obj[k] = v;
  }
  return obj;
}

function deserializeMap(obj) {
  const map = new Map();
  if (obj) {
    for (const [k, v] of Object.entries(obj)) {
      map.set(k, v);
    }
  }
  return map;
}

function save() {
  ensureDataDir();

  const data = {
    users: serializeMap(store.users),
    boards: serializeMap(store.boards),
    boardMembers: serializeMap(store.boardMembers),
    columns: serializeMap(store.columns),
    cards: serializeMap(store.cards),
    operations: serializeMap(store.operations),
    opIdCounter: store.opIdCounter,
    savedAt: Date.now(),
  };

  const tmpFile = DATA_FILE + '.tmp';
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
  pendingSave = false;
}

function scheduleSave() {
  pendingSave = true;
  if (saveTimeout) {
    clearTimeout(saveTimeout);
  }
  saveTimeout = setTimeout(() => {
    try {
      save();
    } catch (err) {
      console.error('Failed to save data:', err);
    }
  }, 200);
}

function markDirty() {
  scheduleSave();
}

function load() {
  ensureDataDir();

  if (!fs.existsSync(DATA_FILE)) {
    return false;
  }

  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    store.users = deserializeMap(data.users);
    store.boards = deserializeMap(data.boards);
    store.boardMembers = deserializeMap(data.boardMembers);
    store.columns = deserializeMap(data.columns);
    store.cards = deserializeMap(data.cards);
    store.operations = deserializeMap(data.operations);
    store.opIdCounter = data.opIdCounter || 1;
    console.log(`Loaded data from ${DATA_FILE} (saved at ${new Date(data.savedAt || 0).toISOString()})`);
    console.log(`  users: ${store.users.size}`);
    console.log(`  boards: ${store.boards.size}`);
    console.log(`  columns: ${store.columns.size}`);
    console.log(`  cards: ${store.cards.size}`);
    console.log(`  operations: ${store.operations.size}`);
    return true;
  } catch (err) {
    console.error('Failed to load data, starting with empty store:', err.message);
    return false;
  }
}

function forceSave() {
  try {
    save();
  } catch (err) {
    console.error('Force save failed:', err);
  }
}

function getStore() {
  return store;
}

function wrapMapMethods(map, name) {
  const originalSet = map.set.bind(map);
  const originalDelete = map.delete.bind(map);
  const originalClear = map.clear.bind(map);

  map.set = function(k, v) {
    const result = originalSet(k, v);
    markDirty();
    return result;
  };

  map.delete = function(k) {
    const result = originalDelete(k);
    if (result) markDirty();
    return result;
  };

  map.clear = function() {
    originalClear();
    markDirty();
  };

  return map;
}

function setupAutoSave() {
  wrapMapMethods(store.users, 'users');
  wrapMapMethods(store.boards, 'boards');
  wrapMapMethods(store.boardMembers, 'boardMembers');
  wrapMapMethods(store.columns, 'columns');
  wrapMapMethods(store.cards, 'cards');
  wrapMapMethods(store.operations, 'operations');

  process.on('exit', () => {
    if (pendingSave) {
      try {
        save();
      } catch (e) {}
    }
  });

  process.on('SIGTERM', () => {
    if (pendingSave) {
      try { save(); } catch (e) {}
    }
    process.exit(0);
  });

  process.on('SIGINT', () => {
    if (pendingSave) {
      try { save(); } catch (e) {}
    }
    process.exit(0);
  });
}

load();
setupAutoSave();

module.exports = { getStore, forceSave, DATA_FILE, markDirty };
