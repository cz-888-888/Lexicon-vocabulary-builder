// ============================================================
//  Spaced repetition — a compact SM-2 scheduler.
//  grade: "again" (0) | "hard" (1) | "good" (2) | "easy" (3)
// ============================================================
import { db } from "./db.js";
import { nowISO } from "./util.js";
import { pushEntry } from "./sync.js";

const DAY = 86400000;

export function dueEntries(entries) {
  const now = Date.now();
  return entries.filter((e) => new Date(e.srs_due || 0).getTime() <= now);
}

export function srsStats(entries) {
  const due = dueEntries(entries).length;
  const learning = entries.filter((e) => (e.srs_reps || 0) > 0 && (e.srs_reps || 0) < 3).length;
  const mature = entries.filter((e) => (e.srs_reps || 0) >= 3).length;
  return { total: entries.length, due, learning, mature };
}

// Apply a review grade and persist the new schedule.
export async function grade(entry, g) {
  let ease = entry.srs_ease || 2.5;
  let interval = entry.srs_interval || 0;
  let reps = entry.srs_reps || 0;
  let lapses = entry.srs_lapses || 0;

  if (g === "again") {
    reps = 0; interval = 0; lapses += 1; ease = Math.max(1.3, ease - 0.2);
  } else {
    const q = g === "hard" ? 3 : g === "easy" ? 5 : 4;
    ease = Math.max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
    reps += 1;
    if (reps === 1) interval = g === "easy" ? 3 : 1;
    else if (reps === 2) interval = g === "hard" ? 3 : 6;
    else interval = Math.round((interval || 1) * ease * (g === "hard" ? 0.8 : 1));
    if (g === "easy") interval = Math.round(interval * 1.3);
  }
  interval = Math.max(0, interval);

  const due = new Date(Date.now() + (interval === 0 ? 10 * 60 * 1000 : interval * DAY));
  const updated = {
    ...entry,
    srs_ease: ease, srs_interval: interval, srs_reps: reps, srs_lapses: lapses,
    srs_due: due.toISOString(), updated_at: nowISO(),
  };
  await db.putEntry(updated);
  pushEntry(updated);
  return updated;
}

export function nextDueLabel(interval) {
  if (!interval) return "in 10 min";
  if (interval === 1) return "tomorrow";
  if (interval < 30) return `in ${interval} days`;
  const m = Math.round(interval / 30);
  return m < 12 ? `in ${m} month${m > 1 ? "s" : ""}` : `in ${Math.round(interval / 365)} year(s)`;
}
