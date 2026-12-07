// Storage layer: notes (with screenshot blobs) live in IndexedDB,
// settings and database definitions live in chrome.storage.local.

const DB_NAME = "sortbox";
const STORE = "notes";

// Starter databases. Rename them, edit keywords, or add your own in Settings.
export const DEFAULT_DATABASES = [
  {
    id: "work",
    name: "Work",
    color: "#2e7d5a",
    keywords: [
      "meeting", "agenda", "client", "customer", "project", "deadline", "manager", "team",
      "proposal", "budget", "invoice", "report", "quarterly", "roadmap", "action items",
      "follow up", "follow-up", "stakeholder", "kpi", "okr", "standup", "sprint", "launch"
    ]
  },
  {
    id: "school",
    name: "School",
    color: "#5b6ee1",
    keywords: [
      "exam", "midterm", "final exam", "quiz", "homework", "hw", "assignment", "due",
      "lecture", "professor", "prof", "syllabus", "course", "class", "canvas",
      "lab report", "chapter", "textbook", "problem set", "office hours", "gpa", "semester",
      "study", "notes for", "grade", "recitation"
    ]
  },
  {
    id: "ideas",
    name: "Ideas",
    color: "#c9831f",
    keywords: [
      "idea", "ideas", "what if", "brainstorm", "someday", "side project", "concept",
      "inspiration", "maybe build", "try this", "to explore", "startup"
    ]
  },
  {
    id: "random",
    name: "Random",
    color: "#7a8691",
    keywords: []
  }
];

export const DEFAULT_SETTINGS = {
  fallbackDb: "random",
  aiEnabled: false,
  apiKey: "",
  model: "claude-haiku-5-5"
};

// ---------- settings ----------

export async function getDatabases() {
  const { databases } = await chrome.storage.local.get("databases");
  if (Array.isArray(databases) && databases.length) return databases;
  await chrome.storage.local.set({ databases: DEFAULT_DATABASES });
  return structuredClone(DEFAULT_DATABASES);
}

export async function saveDatabases(databases) {
  await chrome.storage.local.set({ databases });
}

export async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

// ---------- notes (IndexedDB) ----------

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: "id" });
        os.createIndex("db", "db");
        os.createIndex("created", "created");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const os = t.objectStore(STORE);
        let result;
        Promise.resolve(fn(os)).then((r) => (result = r));
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function addNote(note) {
  const full = {
    id: newId(),
    created: Date.now(),
    updated: Date.now(),
    tags: [],
    images: [],
    summary: "",
    source: null,
    ...note
  };
  await tx("readwrite", (os) => os.put(full));
  return full;
}

export async function updateNote(id, patch) {
  return tx("readwrite", async (os) => {
    const cur = await reqP(os.get(id));
    if (!cur) return null;
    const next = { ...cur, ...patch, updated: Date.now() };
    os.put(next);
    return next;
  });
}

export async function deleteNote(id) {
  await tx("readwrite", (os) => os.delete(id));
}

export async function getAllNotes() {
  const all = await tx("readonly", (os) => reqP(os.getAll()));
  return (all || []).sort((a, b) => b.created - a.created);
}

export async function moveAllNotes(fromDb, toDb) {
  const all = await getAllNotes();
  for (const n of all) if (n.db === fromDb) await updateNote(n.id, { db: toDb });
}

export async function clearAndImport(notes) {
  await tx("readwrite", (os) => {
    os.clear();
    for (const n of notes) os.put(n);
  });
}

// ---------- blob helpers ----------

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl) {
  const res = await fetch(dataUrl);
  return res.blob();
}
