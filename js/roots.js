// ============================================================
//  Roots dashboard — words organised BY SEMANTIC FIELD, then
//  by classical root within each field. Roots act as tags that
//  expand into their words.
// ============================================================
import { db } from "./db.js";
import { esc } from "./util.js";

export async function renderRoots(onOpenWord) {
  const dash = document.getElementById("roots-dashboard");
  const empty = document.getElementById("roots-empty");
  const countEl = document.getElementById("roots-count");
  const entries = await db.allEntries();

  if (!entries.length) {
    dash.innerHTML = ""; empty.hidden = false; countEl.textContent = "";
    return;
  }
  empty.hidden = true;
  countEl.textContent = `${entries.length} word${entries.length === 1 ? "" : "s"}`;

  // field -> root -> [ {word, sense, id, rootMeaning} ]
  const fields = new Map();
  for (const e of entries) {
    const field = e.semantic_field || "uncategorised";
    if (!fields.has(field)) fields.set(field, new Map());
    const rootMap = fields.get(field);
    const roots = (e.roots && e.roots.length) ? e.roots : [{ root: "—", meaning: "" }];
    for (const r of roots) {
      const key = r.root || "—";
      if (!rootMap.has(key)) rootMap.set(key, { meaning: r.meaning || "", words: [] });
      rootMap.get(key).words.push({
        id: e.id, word: e.word, sense: (e.senses || [])[0] || "",
      });
    }
  }

  const fieldNames = [...fields.keys()].sort((a, b) => a.localeCompare(b));
  dash.innerHTML = fieldNames.map((field) => {
    const rootMap = fields.get(field);
    const rootKeys = [...rootMap.keys()].sort((a, b) => b !== "—" && a === "—" ? 1 : a.localeCompare(b));
    const groups = rootKeys.map((rk) => {
      const g = rootMap.get(rk);
      const words = g.words
        .sort((x, y) => x.word.localeCompare(y.word))
        .map((w) => `<div class="root-word-link" data-entry="${esc(w.id)}">
          <b>${esc(w.word)}</b> <span>— ${esc(w.sense)}</span></div>`).join("");
      return `<div class="root-group">
        <div class="root-header">
          <span class="root-badge">${esc(rk)}</span>
          <span class="root-meaning">${esc(g.meaning)}</span>
          <span class="root-pill">${g.words.length}</span>
        </div>
        <div class="root-words">${words}</div>
      </div>`;
    }).join("");
    return `<div class="field-block">
      <div class="field-title">${esc(field)}</div>
      <div class="field-rule"></div>
      ${groups}
    </div>`;
  }).join("");

  // toggle expand
  dash.querySelectorAll(".root-header").forEach((h) =>
    h.addEventListener("click", () => h.parentElement.classList.toggle("open")));
  // open a word
  dash.querySelectorAll(".root-word-link").forEach((w) =>
    w.addEventListener("click", () => onOpenWord(w.dataset.entry)));
}
