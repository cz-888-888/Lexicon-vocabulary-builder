// ============================================================
//  History view — every lookup, grouped by day.
// ============================================================
import { db } from "./db.js";
import { esc, fmtDateHeading, fmtTime } from "./util.js";

export async function renderHistory(filter = "") {
  const listEl = document.getElementById("history-list");
  const emptyEl = document.getElementById("history-empty");
  const [lookups, entries] = await Promise.all([db.allLookups(), db.allEntries()]);
  const byId = new Map(entries.map((e) => [e.id, e]));

  let rows = lookups.slice().sort((a, b) => new Date(b.searched_at) - new Date(a.searched_at));
  const f = filter.trim().toLowerCase();
  if (f) rows = rows.filter((r) => (r.word || "").toLowerCase().includes(f));

  if (!rows.length) {
    listEl.innerHTML = "";
    emptyEl.hidden = false;
    emptyEl.querySelector("p").textContent = f
      ? "No lookups match that filter."
      : "Words you look up will appear here, grouped by day.";
    return;
  }
  emptyEl.hidden = true;

  // group by calendar day
  const groups = new Map();
  for (const r of rows) {
    const day = new Date(r.searched_at); day.setHours(0, 0, 0, 0);
    const key = day.getTime();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }

  listEl.innerHTML = [...groups.entries()].map(([key, items]) => {
    const inner = items.map((r) => {
      const e = byId.get(r.entry_id);
      const gloss = e ? esc((e.senses || [])[0] || "") : "";
      return `<div class="history-item" data-entry="${esc(r.entry_id || "")}" data-word="${esc(r.word)}">
        <span class="history-word">${esc(r.word)}</span>
        <span class="history-gloss">${gloss}</span>
        <span class="history-time">${fmtTime(r.searched_at)}</span>
        <button class="history-del" title="Delete this word everywhere" aria-label="Delete ${esc(r.word)}">🗑</button>
      </div>`;
    }).join("");
    return `<div class="history-day">
      <h3 class="history-date">${fmtDateHeading(key)}</h3>${inner}
    </div>`;
  }).join("");
}
