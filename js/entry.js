// ============================================================
//  Render a dictionary entry (definition, example, paragraph, roots, affixes).
// ============================================================
import { esc, emphasize, highlightWord, speak } from "./util.js";

export function renderEntry(e) {
  const senses = (e.senses || []).map((s, i) =>
    `<li><span class="sense-num">(${i + 1})</span> ${esc(s)}</li>`).join("");

  const ex = e.example || {};
  const exampleHTML = ex.sentence ? `
    <div class="entry-example">
      ${highlightWord(ex.sentence, e.word)}
      ${ex.source ? `<span class="src">${ex.source.toLowerCase() === "original" ? "— an original sentence" : "— " + esc(ex.source)}</span>` : ""}
    </div>` : "";

  const roots = (e.roots || []).map((r) => `
    <div class="root-item">
      <span class="root-key">${esc(r.root)}</span>
      <span class="root-gloss"> — ${esc(r.meaning)}.</span>
      ${r.explanation ? ` ${emphasize(r.explanation)}` : ""}
    </div>`).join("");

  const affixes = (e.affixes || []).map((a) => `
    <div class="affix-item">
      <span class="affix-key">${esc(a.affix)}</span>
      <span class="root-gloss"> (${esc(a.type || "affix")})</span> — ${esc(a.meaning)}
    </div>`).join("");

  const related = (e.related_words || []).length
    ? `<div class="related"><b>Related</b> &nbsp;${e.related_words.map((w) => `<em>${esc(w)}</em>`).join(", ")}</div>`
    : "";

  const rootTags = (e.roots || []).map((r) => `<span class="tag root">${esc(r.root)}</span>`).join("");
  const fieldTag = e.semantic_field ? `<span class="tag field">${esc(e.semantic_field)}</span>` : "";

  const el = document.createElement("article");
  el.className = "entry";
  el.dataset.id = e.id || "";
  el.innerHTML = `
    <div class="entry-head">
      <span class="entry-word">${esc(e.word)}</span>
      <button class="speak-btn" title="Hear it" aria-label="Pronounce ${esc(e.word)}">►</button>
      ${e.pronunciation ? `<span class="entry-pron">${esc(e.pronunciation)}</span>` : ""}
      ${e.part_of_speech ? `<span class="entry-pos">${esc(e.part_of_speech)}</span>` : ""}
    </div>

    <div class="entry-senses"><ol>${senses}</ol></div>
    ${exampleHTML}
    ${e.paragraph ? `<p class="entry-paragraph">${emphasize(e.paragraph)}</p>` : ""}

    ${roots ? `<div class="entry-section"><h4>Roots</h4>${roots}</div>` : ""}
    ${affixes ? `<div class="entry-section"><h4>Affixes</h4>${affixes}</div>` : ""}

    <div class="tags">${fieldTag}${rootTags}</div>
    ${related}
  `;

  el.querySelector(".speak-btn")?.addEventListener("click", () => speak(e.word));
  return el;
}
