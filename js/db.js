// ============================================================
//  IndexedDB layer — the local, offline source of truth.
//  Stores: entries, lookups, quiz_results, meta.
// ============================================================
const DB_NAME = "lexicon";
const DB_VERSION = 2;
let _db = null;

function open() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("entries")) {
        const s = db.createObjectStore("entries", { keyPath: "id" });
        s.createIndex("word", "word", { unique: false });
        s.createIndex("updated_at", "updated_at", { unique: false });
        s.createIndex("srs_due", "srs_due", { unique: false });
        s.createIndex("semantic_field", "semantic_field", { unique: false });
      }
      if (!db.objectStoreNames.contains("lookups")) {
        const s = db.createObjectStore("lookups", { keyPath: "id" });
        s.createIndex("searched_at", "searched_at", { unique: false });
      }
      if (!db.objectStoreNames.contains("quiz_results")) {
        db.createObjectStore("quiz_results", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "k" });
      }
      if (!db.objectStoreNames.contains("deletions")) {
        db.createObjectStore("deletions", { keyPath: "row_id" });
      }
    };
    req.onsuccess = () => { _db = req.result; resolve(_db); };
    req.onerror = () => reject(req.error);
  });
}

function tx(store, mode = "readonly") {
  return open().then((db) => db.transaction(store, mode).objectStore(store));
}
function reqP(r) {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

export const db = {
  // ---- entries ----
  async putEntry(entry) { return reqP((await tx("entries", "readwrite")).put(entry)); },
  async getEntry(id)    { return reqP((await tx("entries")).get(id)); },
  async allEntries()    { return reqP((await tx("entries")).getAll()); },
  async deleteEntry(id) { return reqP((await tx("entries", "readwrite")).delete(id)); },
  async findByWord(word) {
    const all = await this.allEntries();
    const w = word.trim().toLowerCase();
    return all.find((e) => (e.word || "").toLowerCase() === w) || null;
  },

  // ---- lookups (search log) ----
  async putLookup(l)    { return reqP((await tx("lookups", "readwrite")).put(l)); },
  async allLookups()    { return reqP((await tx("lookups")).getAll()); },
  async deleteLookup(id){ return reqP((await tx("lookups", "readwrite")).delete(id)); },

  // ---- quiz results ----
  async putQuizResult(r)    { return reqP((await tx("quiz_results", "readwrite")).put(r)); },
  async allQuizResults()    { return reqP((await tx("quiz_results")).getAll()); },
  async deleteQuizResult(id){ return reqP((await tx("quiz_results", "readwrite")).delete(id)); },

  // ---- deletions (local tombstones) ----
  async putDeletion(d)  { return reqP((await tx("deletions", "readwrite")).put(d)); },
  async allDeletions()  { return reqP((await tx("deletions")).getAll()); },
  async deletedIdSet()  { return new Set((await this.allDeletions()).map((d) => d.row_id)); },

  // ---- meta (sync cursors etc.) ----
  async getMeta(k)    { const r = await reqP((await tx("meta")).get(k)); return r ? r.v : undefined; },
  async setMeta(k, v) { return reqP((await tx("meta", "readwrite")).put({ k, v })); },

  // Erase a whole word locally: its entry, every lookup for it, and its
  // quiz results. Returns the removed ids grouped by table so the caller
  // can record tombstones and delete the same rows remotely.
  async purgeWordLocal(word, entryId) {
    const w = (word || "").trim().toLowerCase();
    const [entries, lookups, quizzes] = await Promise.all([
      this.allEntries(), this.allLookups(), this.allQuizResults(),
    ]);
    const match = (row) =>
      (entryId && row.entry_id === entryId) ||
      (entryId && row.id === entryId) ||
      (w && (row.word || "").toLowerCase() === w);

    const entryIds = entries.filter(match).map((e) => e.id);
    const lookupIds = lookups.filter(match).map((l) => l.id);
    const quizIds = quizzes.filter(match).map((q) => q.id);

    await Promise.all([
      ...entryIds.map((id) => this.deleteEntry(id)),
      ...lookupIds.map((id) => this.deleteLookup(id)),
      ...quizIds.map((id) => this.deleteQuizResult(id)),
    ]);
    return { entries: entryIds, lookups: lookupIds, quiz_results: quizIds };
  },

  // ---- bulk import (used by sync + backup restore) ----
  async bulkPut(store, rows) {
    const os = await tx(store, "readwrite");
    await Promise.all(rows.map((row) => reqP(os.put(row))));
  },
};
