// ============================================================
//  History view — your word-book. One row per word, grouped by
//  the day you first looked it up.
//
//  This reads from `entries` (the same synced store that powers
//  Roots and Practice), NOT the separate `lookups` log. That way
//  every word that reaches a device's collection also appears
//  here, so the word-book stays in lock-step across devices.
//  Each word is anchored to its first-search time (created_at),
//  so revisiting a word never moves it in the list.
// ============================================================
import { db } from "./db.js";
import { esc, fmtDateHeading, fmtTime } from "./util.js";

export async function renderHistory(filter = "") {
  const listEl = document.getElementById("history-list");
  const emptyEl = document.getElementById("history-empty");
  const entries = await db.allEntries();

  // Newest first, anchored to when each word was first looked up.
  let rows = entries.slice().sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at)
  );
  const f = filter.trim().toLowerCase();
  if (f) rows = rows.filter((e) => (e.word || "").toLowerCase().includes(f));

  if (!rows.length) {
    listEl.innerHTML = "";
    emptyEl.hidden = false;
    emptyEl.querySelector("p").textContent = f
      ? "No words match that filter."
      : "Words you look up will appear here, grouped by day.";
    return;
  }
  emptyEl.hidden = true;

  // group by the calendar day the word was first looked up
  const groups = new Map();
  for (const e of rows) {
    const day = new Date(e.created_at); day.setHours(0, 0, 0, 0);
    const key = day.getTime();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }

  listEl.innerHTML = [...groups.entries()].map(([key, items]) => {
    const inner = items.map((e) => {
      const gloss = esc((e.senses || [])[0] || "");
      return `<div class="history-item" data-entry="${esc(e.id)}" data-word="${esc(e.word)}">
        <span class="history-word">${esc(e.word)}</span>
        <span class="history-gloss">${gloss}</span>
        <span class="history-time">${fmtTime(e.created_at)}</span>
        <button class="history-del" title="Delete this word everywhere" aria-label="Delete ${esc(e.word)}">🗑</button>
      </div>`;
    }).join("");
    return `<div class="history-day">
      <h3 class="history-date">${fmtDateHeading(key)}</h3>${inner}
    </div>`;
  }).join("");
}
