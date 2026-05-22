// ============================================================
//  Quiz engine — builds questions from each entry's stored
//  quiz material (so it works fully offline) in the book's
//  formats: fill-in-the-blank, synonym, antonym, analogy.
//  In SRS mode it also schedules the word after each answer.
// ============================================================
import { esc, shuffle, uuid, nowISO, toast } from "./util.js";
import { db } from "./db.js";
import { pushQuizResult } from "./sync.js";
import { grade, nextDueLabel } from "./srs.js";

// Build a pool of distractor words from the whole collection.
function distractorPool(allEntries) {
  const pool = new Set();
  for (const e of allEntries) {
    if (e.word) pool.add(e.word.toLowerCase());
    (e.quiz?.synonyms || []).forEach((s) => pool.add(String(s).toLowerCase()));
  }
  return [...pool];
}

function pickDistractors(pool, exclude, n) {
  const ex = new Set(exclude.map((x) => String(x).toLowerCase()));
  const choices = shuffle(pool.filter((w) => !ex.has(w)));
  return choices.slice(0, n);
}

// Make one question of a given type for an entry. Returns null if not possible.
function makeQuestion(type, entry, pool) {
  const q = entry.quiz || {};
  if (type === "fill_blank" && q.fill_blank?.sentence && q.fill_blank?.answer) {
    const answer = q.fill_blank.answer;
    const opts = shuffle([answer, ...pickDistractors(pool, [answer], 3)]);
    if (opts.length < 2) return null;
    return {
      entry, type, label: "Fill in the blank",
      prompt: esc(q.fill_blank.sentence).replace(/_{2,}/, '<span class="blank">______</span>'),
      options: opts, answer,
    };
  }
  if (type === "synonym" && (q.synonyms || []).length) {
    const answer = q.synonyms[Math.floor(Math.random() * q.synonyms.length)];
    const opts = shuffle([answer, ...pickDistractors(pool, [answer, entry.word, ...q.synonyms], 3)]);
    if (opts.length < 2) return null;
    return {
      entry, type, label: "Choose the synonym",
      prompt: `Which word means most nearly the same as <b>${esc(entry.word)}</b>?`,
      options: opts, answer,
    };
  }
  if (type === "antonym" && (q.antonyms || []).length) {
    const answer = q.antonyms[Math.floor(Math.random() * q.antonyms.length)];
    const opts = shuffle([answer, ...pickDistractors(pool, [answer, entry.word, ...q.antonyms], 3)]);
    if (opts.length < 2) return null;
    return {
      entry, type, label: "Choose the antonym",
      prompt: `Which word is most nearly opposite to <b>${esc(entry.word)}</b>?`,
      options: opts, answer,
    };
  }
  if (type === "analogy" && q.analogy?.a && q.analogy?.answer && (q.analogy.options || []).length >= 2) {
    const a = q.analogy;
    return {
      entry, type, label: "Complete the analogy",
      prompt: `<b>${esc(a.a)}</b> : <b>${esc(a.b)}</b> &nbsp;::&nbsp; <b>${esc(a.c)}</b> : <span class="blank">?</span>`,
      options: shuffle(a.options.slice(0, 4)), answer: a.answer,
    };
  }
  return null;
}

// Build the full question set.
function buildQuestions(entries, allEntries, types, max = 20) {
  const pool = distractorPool(allEntries);
  const out = [];
  for (const e of shuffle(entries)) {
    const usable = shuffle(types.filter((t) => makeQuestion(t, e, pool)));
    if (!usable.length) continue;
    const qq = makeQuestion(usable[0], e, pool);
    if (qq) out.push(qq);
  }
  return out.slice(0, max);
}

const ENABLED_TYPES = ["fill_blank", "synonym", "antonym", "analogy"];

export function startQuiz({ entries, allEntries, srs = false, onExit }) {
  const host = document.getElementById("quiz-runner");
  const home = document.getElementById("practice-home");
  const questions = buildQuestions(entries, allEntries, ENABLED_TYPES, srs ? 30 : 20);

  if (!questions.length) {
    toast("No quiz material available yet — look up a few words first.");
    return;
  }
  home.hidden = true; host.hidden = false;

  let i = 0, correctCount = 0;

  function exit() {
    host.hidden = true; host.innerHTML = ""; home.hidden = false;
    onExit && onExit();
  }

  function recordResult(qq, correct) {
    const r = {
      id: uuid(), entry_id: qq.entry.id, word: qq.entry.word,
      quiz_type: qq.type, correct, answered_at: nowISO(),
    };
    db.putQuizResult(r); pushQuizResult(r);
  }

  function renderQuestion() {
    if (i >= questions.length) return renderResult();
    const qq = questions[i];
    const pct = Math.round((i / questions.length) * 100);
    host.innerHTML = `
      <div class="quiz-progress">Question ${i + 1} of ${questions.length}${srs ? " · review" : ""}</div>
      <div class="quiz-progress-bar"><div style="width:${pct}%"></div></div>
      <div class="quiz-type-label">${qq.label}</div>
      <div class="quiz-question">${qq.prompt}</div>
      <div class="quiz-options">
        ${qq.options.map((o) => `<button class="quiz-option" data-val="${esc(o)}">${esc(o)}</button>`).join("")}
      </div>
      <div class="quiz-feedback" id="quiz-feedback"></div>
      <div class="quiz-actions" id="quiz-actions"></div>
    `;

    const optionEls = [...host.querySelectorAll(".quiz-option")];
    let answered = false;
    optionEls.forEach((btn) => btn.addEventListener("click", () => {
      if (answered) return;
      answered = true;
      const chosen = btn.dataset.val;
      const correct = chosen.toLowerCase() === String(qq.answer).toLowerCase();
      if (correct) correctCount++;
      recordResult(qq, correct);

      optionEls.forEach((b) => {
        b.disabled = true;
        if (b.dataset.val.toLowerCase() === String(qq.answer).toLowerCase()) b.classList.add("correct");
        else if (b === btn) b.classList.add("wrong");
      });

      const fb = host.querySelector("#quiz-feedback");
      const sense = (qq.entry.senses || [])[0] || "";
      fb.innerHTML = `${correct ? "✓ Correct." : "✕ The answer is <b>" + esc(qq.answer) + "</b>."}
        <span class="muted"> &nbsp;${esc(qq.entry.word)} — ${esc(sense)}</span>`;

      const actions = host.querySelector("#quiz-actions");
      if (srs) {
        // SRS: self-rate to schedule the word. Pre-suggest based on correctness.
        actions.innerHTML = `
          <button class="grade-btn again" data-g="again">Again</button>
          <button class="grade-btn" data-g="hard">Hard</button>
          <button class="grade-btn good ${correct ? "primary" : ""}" data-g="good">Good</button>
          <button class="grade-btn" data-g="easy">Easy</button>`;
        actions.querySelectorAll(".grade-btn").forEach((g) =>
          g.addEventListener("click", async () => {
            const updated = await grade(qq.entry, g.dataset.g);
            toast(`Next review ${nextDueLabel(updated.srs_interval)}.`);
            i++; renderQuestion();
          }));
      } else {
        actions.innerHTML = `<button class="primary" id="next-q">${i + 1 >= questions.length ? "See results" : "Next"}</button>`;
        actions.querySelector("#next-q").addEventListener("click", () => { i++; renderQuestion(); });
      }
    }));
  }

  function renderResult() {
    const pct = Math.round((correctCount / questions.length) * 100);
    const remark = pct >= 90 ? "Astonish your friends." : pct >= 70 ? "Solid work." : pct >= 50 ? "Coming along." : "Worth another pass.";
    host.innerHTML = `
      <div class="quiz-result">
        <div class="score">${correctCount}/${questions.length}</div>
        <p>${pct}% — ${remark}</p>
        <div class="quiz-actions" style="justify-content:center">
          <button class="primary" id="quiz-done">Done</button>
        </div>
      </div>`;
    host.querySelector("#quiz-done").addEventListener("click", exit);
  }

  renderQuestion();
}
