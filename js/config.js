// ============================================================
//  Configuration. Supabase URL + anon key are entered once in
//  the in-app Settings panel and persisted on the device. You
//  may also hard-code defaults below if you prefer.
// ============================================================
const LS_URL = "lexicon.supabase.url";
const LS_KEY = "lexicon.supabase.key";

// Optional hard-coded defaults (leave blank to use Settings panel):
const DEFAULT_URL = "";
const DEFAULT_KEY = "";

export const config = {
  get url()  { return localStorage.getItem(LS_URL) || DEFAULT_URL; },
  get key()  { return localStorage.getItem(LS_KEY) || DEFAULT_KEY; },
  set(url, key) {
    localStorage.setItem(LS_URL, (url || "").trim().replace(/\/+$/, ""));
    localStorage.setItem(LS_KEY, (key || "").trim());
  },
  get isConfigured() { return !!(this.url && this.key); },
  // The Edge Function endpoint derived from the project URL.
  get functionUrl() {
    return this.url ? `${this.url}/functions/v1/generate-entry` : "";
  },
};
