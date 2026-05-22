// ---- small shared helpers ----------------------------------
export const uuid = () =>
  (crypto.randomUUID ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      }));

export const nowISO = () => new Date().toISOString();

// Escape text for safe insertion into HTML.
export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Render *italics* markdown the model may emit inside the paragraph.
export function emphasize(s) {
  return esc(s).replace(/\*([^*]+)\*/g, "<em>$1</em>")
               .replace(/_([^_]+)_/g, "<em>$1</em>");
}

// Highlight the keyword (and simple inflections) inside an example sentence.
export function highlightWord(sentence, word) {
  if (!word) return esc(sentence);
  const stem = word.replace(/(e|y)$/i, "");
  const re = new RegExp(`\\b(${escapeRe(word)}|${escapeRe(stem)}[a-z]*)\\b`, "i");
  const safe = esc(sentence);
  // Re-run on escaped text using the same word boundaries.
  return safe.replace(re, (m) => `<em class="kw">${m}</em>`);
}
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

export const toast = (() => {
  let t;
  return (msg, ms = 2600) => {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg; el.hidden = false;
    clearTimeout(t);
    t = setTimeout(() => (el.hidden = true), ms);
  };
})();

export function fmtDateHeading(d) {
  const date = new Date(d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const that = new Date(date); that.setHours(0, 0, 0, 0);
  const diff = Math.round((today - that) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
}

export function fmtTime(d) {
  return new Date(d).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Browser text-to-speech for the tap-to-hear button.
export function speak(word) {
  if (!("speechSynthesis" in window)) { toast("Audio not supported on this device."); return; }
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(word);
    u.lang = "en-US"; u.rate = 0.92;
    speechSynthesis.speak(u);
  } catch { toast("Could not play audio."); }
}
