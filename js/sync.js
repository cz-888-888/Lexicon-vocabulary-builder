// ============================================================
//  Sync: local IndexedDB <-> Supabase. Last-write-wins on
//  updated_at, which is safe for a single user across devices.
//  Strategy: pull remote changes since last cursor, merge the
//  newer version locally; push local rows newer than remote.
// ============================================================
import { db } from "./db.js";
import { rest } from "./api.js";
import { config } from "./config.js";

let _syncing = false;

function setIndicator(state) {
  const el = document.getElementById("sync-indicator");
  if (!el) return;
  el.className = "sync-indicator " + state;
  el.title = {
    ok: "Synced", local: "Local only — not connected", error: "Sync error",
    syncing: "Syncing…",
  }[state] || "";
}

export function refreshIndicator() {
  if (!config.isConfigured) setIndicator("local");
  else if (!navigator.onLine) setIndicator("local");
  else setIndicator("ok");
}

// Push a single entry immediately after creation/update.
export async function pushEntry(entry) {
  if (!config.isConfigured || !navigator.onLine) return;
  try { await rest.upsert("entries", [entry]); }
  catch (e) { console.warn("pushEntry failed", e); }
}
export async function pushLookup(lookup) {
  if (!config.isConfigured || !navigator.onLine) return;
  try { await rest.upsert("lookups", [lookup]); }
  catch (e) { console.warn("pushLookup failed", e); }
}
export async function pushQuizResult(r) {
  if (!config.isConfigured || !navigator.onLine) return;
  try { await rest.upsert("quiz_results", [r]); }
  catch (e) { console.warn("pushQuizResult failed", e); }
}

// Delete a whole word everywhere: locally, remotely, and record
// tombstones so the deletion propagates to other devices and is
// never resurrected by a later sync.
export async function deleteWordEverywhere(word, entryId) {
  const removed = await db.purgeWordLocal(word, entryId);
  const now = new Date().toISOString();
  const tombstones = [];
  for (const [table, ids] of Object.entries(removed)) {
    for (const id of ids) {
      const t = { row_id: id, table_name: table, deleted_at: now };
      tombstones.push(t);
      await db.putDeletion(t);
    }
  }
  if (config.isConfigured && navigator.onLine) {
    try {
      await rest.upsert("deletions", tombstones);            // tell other devices
      await rest.removeByIds("entries", removed.entries);    // remove the rows
      await rest.removeByIds("lookups", removed.lookups);
      await rest.removeByIds("quiz_results", removed.quiz_results);
    } catch (e) {
      console.warn("remote delete failed; will retry on next sync", e);
    }
  }
  return removed;
}

// Reconcile tombstones, then return the set of all deleted row ids.
async function syncDeletions() {
  const [localDel, remoteDel] = await Promise.all([db.allDeletions(), rest.fetchAll("deletions")]);
  const localIds = new Set(localDel.map((d) => d.row_id));
  const remoteIds = new Set(remoteDel.map((d) => d.row_id));

  for (const d of remoteDel) if (!localIds.has(d.row_id)) await db.putDeletion(d);
  const toPush = localDel.filter((d) => !remoteIds.has(d.row_id));
  if (toPush.length) await rest.upsert("deletions", toPush);

  // Apply every known tombstone to local + remote rows.
  const all = await db.allDeletions();
  const byTable = { entries: [], lookups: [], quiz_results: [] };
  for (const d of all) (byTable[d.table_name] || (byTable[d.table_name] = [])).push(d.row_id);

  for (const id of byTable.entries) await db.deleteEntry(id);
  for (const id of byTable.lookups) await db.deleteLookup(id);
  for (const id of byTable.quiz_results) await db.deleteQuizResult(id);
  try {
    await rest.removeByIds("entries", byTable.entries);
    await rest.removeByIds("lookups", byTable.lookups);
    await rest.removeByIds("quiz_results", byTable.quiz_results);
  } catch (e) { console.warn("remote tombstone cleanup failed", e); }

  return new Set(all.map((d) => d.row_id));
}

// Full reconcile — call on startup and on demand.
export async function fullSync() {
  if (_syncing || !config.isConfigured || !navigator.onLine) { refreshIndicator(); return; }
  _syncing = true; setIndicator("syncing");
  try {
    // ---------- DELETIONS first, so nothing deleted gets re-synced ----------
    const deleted = await syncDeletions();

    // ---------- ENTRIES (bidirectional, last-write-wins) ----------
    const [localEntries, remoteEntries] = await Promise.all([
      db.allEntries(),
      rest.fetchAll("entries"),
    ]);
    const localMap = new Map(localEntries.map((e) => [e.id, e]));
    const remoteMap = new Map(remoteEntries.map((e) => [e.id, e]));

    const toLocal = [];
    for (const r of remoteEntries) {
      if (deleted.has(r.id)) continue;
      const l = localMap.get(r.id);
      if (!l || new Date(r.updated_at) > new Date(l.updated_at)) toLocal.push(r);
    }
    if (toLocal.length) await db.bulkPut("entries", toLocal);

    const toRemote = [];
    for (const l of localEntries) {
      if (deleted.has(l.id)) continue;
      const r = remoteMap.get(l.id);
      if (!r || new Date(l.updated_at) > new Date(r.updated_at)) toRemote.push(l);
    }
    if (toRemote.length) await rest.upsert("entries", toRemote);

    // ---------- LOOKUPS + QUIZ RESULTS (append-only) ----------
    await mergeAppendOnly("lookups", deleted);
    await mergeAppendOnly("quiz_results", deleted);

    await db.setMeta("lastSync", new Date().toISOString());
    setIndicator("ok");
  } catch (e) {
    console.error("fullSync error", e);
    setIndicator("error");
  } finally {
    _syncing = false;
  }
}

// For append-only tables, union by id in both directions, skipping tombstones.
async function mergeAppendOnly(store, deleted) {
  const [local, remote] = await Promise.all([
    store === "lookups" ? db.allLookups() : db.allQuizResults(),
    rest.fetchAll(store),
  ]);
  const localIds = new Set(local.map((x) => x.id));
  const remoteIds = new Set(remote.map((x) => x.id));

  const toLocal = remote.filter((r) => !localIds.has(r.id) && !deleted.has(r.id));
  if (toLocal.length) await db.bulkPut(store, toLocal);

  const toRemote = local.filter((l) => !remoteIds.has(l.id) && !deleted.has(l.id));
  if (toRemote.length) await rest.upsert(store, toRemote);
}

window.addEventListener("online", () => fullSync());
window.addEventListener("offline", () => refreshIndicator());
