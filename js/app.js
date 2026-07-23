// ============================================================
//  Lexicon — app orchestrator
// ============================================================
import { config } from "./config.js";
import { db } from "./db.js";
import { uuid, nowISO, toast } from "./util.js";
import { generateEntry } from "./api.js";
import { fullSync, pushEntry, pushLookup, refreshIndicator, deleteWordEverywhere } from "./sync.js";
import { renderEntry } from "./entry.js";
import { renderHistory } from "./history.js";
import { renderRoots } from "./roots.js";
import { srsStats, dueEntries } from "./srs.js";
import { startQuiz } from "./quiz.js";

// ---------- view routing ----------
const views = ["search", "history", "roots", "practice"];
function showView(name) {
  views.forEach((v) => {
    document.getElementById(`view-${v}`).classList.toggle("active", v === name);
  });
  document.querySelectorAll(".tab").forEach((t) =>
    t.classList.toggle("active", t.dataset.view === name));
  if (name === "history") renderHistory(document.getElementById("history-filter").value);
  if (name === "roots") renderRoots(openEntryFromAnywhere);
  if (name === "practice") renderPracticeHome();
}
document.getElementById("tabs").addEventListener("click", (e) => {
  const tab = e.target.closest(".tab");
  if (tab) showView(tab.dataset.view);
});

// ---------- search ----------
const form = document.getElementById("search-form");
const input = document.getElementById("search-input");
const btn = document.getElementById("search-btn");
const statusEl = document.getElementById("search-status");
const container = document.getElementById("entry-container");
const emptyEl = document.getElementById("search-empty");

function setStatus(msg, isError = false) {
  if (!msg) { statusEl.hidden = true; return; }
  statusEl.hidden = false;
  statusEl.className = "status-line" + (isError ? " error" : "");
  statusEl.innerHTML = msg;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const word = input.value.trim();
  if (!word) return;
  await lookup(word);
});

async function lookup(word) {
  emptyEl.hidden = true;
  container.innerHTML = "";
  btn.disabled = true;

  // 1) already saved? show instantly (offline-friendly), and still log the lookup.
  const existing = await db.findByWord(word);
  if (existing) {
    showEntry(existing);
    await logLookup(word, existing.id);
    setStatus("From your saved collection.");
    btn.disabled = false;
    return;
  }

  if (!navigator.onLine) {
    setStatus("You’re offline, and this word isn’t saved yet. New lookups need a connection.", true);
    btn.disabled = false;
    return;
  }

  setStatus(`<span class="spinner"></span>Consulting Claude for <b>${word}</b>…`);
  try {
    const data = await generateEntry(word);
    const entry = normalizeEntry(data);
    await db.putEntry(entry);
    // Land the entry remotely BEFORE the lookup: the lookup row carries a
    // foreign key to entries(id), so pushing them in parallel can race and
    // get the lookup rejected. Awaiting here keeps the search log healthy.
    await pushEntry(entry);
    await logLookup(entry.word, entry.id);
    showEntry(entry);
    setStatus("Saved offline.");
  } catch (err) {
    setStatus(err.message || "Something went wrong.", true);
    emptyEl.hidden = !!container.children.length;
  } finally {
    btn.disabled = false;
  }
}

function normalizeEntry(d) {
  return {
    id: uuid(),
    word: d.word, pronunciation: d.pronunciation || "", part_of_speech: d.part_of_speech || "",
    senses: d.senses || [], example: d.example || {}, paragraph: d.paragraph || "",
    roots: d.roots || [], affixes: d.affixes || [], related_words: d.related_words || [],
    semantic_field: d.semantic_field || "uncategorised", quiz: d.quiz || {},
    srs_due: nowISO(), srs_interval: 0, srs_ease: 2.5, srs_reps: 0, srs_lapses: 0,
    created_at: nowISO(), updated_at: nowISO(),
  };
}

function showEntry(entry) {
  container.innerHTML = "";
  container.appendChild(renderEntry(entry));
  container.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function logLookup(word, entryId) {
  const l = { id: uuid(), word, entry_id: entryId, searched_at: nowISO() };
  await db.putLookup(l);
  pushLookup(l);
}

// open an entry from history/roots: switch to Search and render it
async function openEntryFromAnywhere(entryId) {
  if (!entryId) return;
  const e = await db.getEntry(entryId);
  if (!e) return;
  showView("search");
  input.value = e.word;
  setStatus("From your saved collection.");
  showEntry(e);
}

const historyList = document.getElementById("history-list");
const historyEditToggle = document.getElementById("history-edit-toggle");

historyEditToggle.addEventListener("click", () => {
  const editing = historyList.classList.toggle("editing");
  historyEditToggle.setAttribute("aria-pressed", String(editing));
  historyEditToggle.textContent = editing ? "Done" : "Edit";
});

historyList.addEventListener("click", async (e) => {
  const delBtn = e.target.closest(".history-del");
  if (delBtn) {
    const item = delBtn.closest(".history-item");
    const word = item?.dataset.word || "";
    const entryId = item?.dataset.entry || "";
    if (!confirm(`Delete “${word}” everywhere — its entry, all history, root listing, and quiz material? This cannot be undone.`)) return;
    await deleteWordEverywhere(word, entryId);
    toast(`Deleted “${word}”.`);
    renderHistory(document.getElementById("history-filter").value);
    return;
  }
  // Not in edit mode: tapping a row opens the word.
  if (historyList.classList.contains("editing")) return;
  const item = e.target.closest(".history-item");
  if (item && item.dataset.entry) openEntryFromAnywhere(item.dataset.entry);
});
document.getElementById("history-filter").addEventListener("input", (e) => renderHistory(e.target.value));

// ---------- practice home ----------
async function renderPracticeHome() {
  const entries = await db.allEntries();
  const stats = srsStats(entries);
  const summary = document.getElementById("srs-summary");
  summary.innerHTML = entries.length
    ? `You have <b>${stats.total}</b> words — <b>${stats.due}</b> due for review, ${stats.mature} well-learned.`
    : `Look up some words first; practice unlocks once you have a few.`;

  document.getElementById("due-count-sub").textContent =
    stats.due ? `${stats.due} due now` : "Nothing due — get ahead";

  document.querySelector('[data-mode="due"]').disabled = stats.due === 0;
  document.querySelector('[data-mode="all"]').disabled = entries.length === 0;

  // per-field quick quizzes
  const byField = new Map();
  for (const e of entries) {
    const f = e.semantic_field || "uncategorised";
    byField.set(f, (byField.get(f) || 0) + 1);
  }
  const list = document.getElementById("field-quiz-list");
  list.innerHTML = [...byField.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([f, n]) => `<div class="field-quiz-row">
      <span style="text-transform:capitalize">${f} <span class="muted">· ${n}</span></span>
      <button data-field="${f}">Quiz</button></div>`).join("");
  list.querySelectorAll("button[data-field]").forEach((b) =>
    b.addEventListener("click", async () => {
      const all = await db.allEntries();
      const set = all.filter((e) => (e.semantic_field || "uncategorised") === b.dataset.field);
      startQuiz({ entries: set, allEntries: all, srs: false, onExit: renderPracticeHome });
    }));
}

document.querySelector('[data-mode="due"]').addEventListener("click", async () => {
  const all = await db.allEntries();
  startQuiz({ entries: dueEntries(all), allEntries: all, srs: true, onExit: renderPracticeHome });
});
document.querySelector('[data-mode="all"]').addEventListener("click", async () => {
  const all = await db.allEntries();
  startQuiz({ entries: all, allEntries: all, srs: false, onExit: renderPracticeHome });
});

// ---------- settings + backup ----------
const modal = document.getElementById("settings-modal");
document.getElementById("settings-btn").addEventListener("click", openSettings);
document.getElementById("cfg-close").addEventListener("click", () => (modal.hidden = true));
// Click the dark backdrop (outside the card) to dismiss.
modal.addEventListener("click", (e) => { if (e.target === modal) modal.hidden = true; });
function openSettings() {
  document.getElementById("cfg-url").value = config.url;
  document.getElementById("cfg-key").value = config.key;
  document.getElementById("cfg-status").hidden = true;
  modal.hidden = false;
}
document.getElementById("cfg-save").addEventListener("click", async () => {
  config.set(document.getElementById("cfg-url").value, document.getElementById("cfg-key").value);
  const st = document.getElementById("cfg-status");
  st.hidden = false;
  if (config.isConfigured) {
    st.className = "status-line"; st.textContent = "Connected. Syncing…";
    refreshIndicator();
    await fullSync();
    refreshAll();
    modal.hidden = true;            // close the window now that we're connected
    toast("Connected and synced.");
  } else {
    st.className = "status-line error"; st.textContent = "Please fill in both fields.";
  }
});

// backup export
document.getElementById("cfg-export").addEventListener("click", async () => {
  const data = {
    exported_at: nowISO(), version: 1,
    entries: await db.allEntries(),
    lookups: await db.allLookups(),
    quiz_results: await db.allQuizResults(),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `lexicon-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click(); URL.revokeObjectURL(a.href);
});
// backup import
document.getElementById("cfg-import").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.entries) await db.bulkPut("entries", data.entries);
    if (data.lookups) await db.bulkPut("lookups", data.lookups);
    if (data.quiz_results) await db.bulkPut("quiz_results", data.quiz_results);
    toast(`Imported ${data.entries?.length || 0} words.`);
    if (config.isConfigured && navigator.onLine) await fullSync();
    refreshAll();
  } catch { toast("Could not read that backup file."); }
  e.target.value = "";
});

function refreshAll() {
  const active = views.find((v) => document.getElementById(`view-${v}`).classList.contains("active"));
  showView(active || "search");
}

// ---------- startup ----------
async function init() {
  refreshIndicator();
  if (config.isConfigured && navigator.onLine) {
    await fullSync();
    refreshAll();
  }
  // first-run hint
  const entries = await db.allEntries();
  if (!config.isConfigured && !entries.length) {
    setTimeout(() => toast("Open Settings (⚙) to connect your Supabase project.", 4500), 700);
  }
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("./service-worker.js").catch(() => {}));
}

init();
