// ============================================================
//  Network calls: the Edge Function (entry generation) and
//  Supabase PostgREST (sync). No SDK — plain fetch keeps the
//  app build-less and easy to host anywhere.
// ============================================================
import { config } from "./config.js";

// ---- generate one entry via the Edge Function --------------
export async function generateEntry(word) {
  if (!config.isConfigured) {
    throw new Error("Not connected yet. Open Settings (⚙) and add your Supabase URL and anon key.");
  }
  const resp = await fetch(config.functionUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // Edge Functions accept the anon key for invocation.
      "Authorization": `Bearer ${config.key}`,
      "apikey": config.key,
    },
    body: JSON.stringify({ word }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `Lookup failed (HTTP ${resp.status}).`);
  }
  if (!data.entry) throw new Error("The server returned no entry.");
  return data.entry;
}

// ---- PostgREST helpers for sync ----------------------------
function restHeaders(extra = {}) {
  return {
    "Content-Type": "application/json",
    "apikey": config.key,
    "Authorization": `Bearer ${config.key}`,
    ...extra,
  };
}

export const rest = {
  async upsert(table, rows) {
    if (!rows.length) return;
    const resp = await fetch(`${config.url}/rest/v1/${table}`, {
      method: "POST",
      headers: restHeaders({ "Prefer": "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify(rows),
    });
    if (!resp.ok) throw new Error(`Sync push (${table}) failed: ${resp.status} ${await resp.text()}`);
  },

  async fetchSince(table, column, sinceISO) {
    const q = sinceISO ? `?${column}=gt.${encodeURIComponent(sinceISO)}` : "";
    const resp = await fetch(`${config.url}/rest/v1/${table}${q}`, { headers: restHeaders() });
    if (!resp.ok) throw new Error(`Sync pull (${table}) failed: ${resp.status}`);
    return resp.json();
  },

  async fetchAll(table) {
    const resp = await fetch(`${config.url}/rest/v1/${table}?select=*`, { headers: restHeaders() });
    if (!resp.ok) throw new Error(`Fetch (${table}) failed: ${resp.status}`);
    return resp.json();
  },

  // Delete rows by id list, e.g. DELETE /lookups?id=in.(a,b,c)
  async removeByIds(table, ids, idCol = "id") {
    if (!ids.length) return;
    const list = ids.map((i) => `"${i}"`).join(",");
    const resp = await fetch(`${config.url}/rest/v1/${table}?${idCol}=in.(${list})`, {
      method: "DELETE",
      headers: restHeaders({ "Prefer": "return=minimal" }),
    });
    if (!resp.ok) throw new Error(`Delete (${table}) failed: ${resp.status} ${await resp.text()}`);
  },
};
