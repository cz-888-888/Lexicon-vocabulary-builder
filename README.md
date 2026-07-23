# Lexicon — a literary dictionary

A literary dictionary for advanced (C1) English learners. You look up a word; Claude writes an entry — a short definition, one well-chosen literary sentence, a cultured explanatory paragraph, and the classical Greek/Latin roots **and** suffixes. Every entry is saved offline, organised by semantic field and root, and turned into spaced-repetition quizzes. (See *Credits & inspiration* at the bottom.)

This README doubles as the setup guide.

This guide takes about 20–30 minutes the first time. You only do it once.

---

## What you'll end up with

- A web app that **installs to your Mac and your Android phone** from one codebase.
- A free **Supabase** database that **syncs both devices automatically**.
- Your **Anthropic API key kept server-side** (the app never sees it).
- Everything you've looked up available **offline**; only brand-new lookups need a connection.

You'll need three free things: a Supabase account, an Anthropic API key, and somewhere to host the static files (instructions below — Netlify's free tier is easiest).

---

## Step 1 — Create the Supabase project

1. Go to <https://supabase.com>, sign up, and create a new project. Pick any name and region; the free tier is plenty.
2. Wait for it to finish provisioning (a minute or two).

## Step 2 — Create the database tables

1. In your project, open **SQL Editor** (left sidebar) → **New query**.
2. Open `supabase/schema.sql` from this folder, copy its entire contents, paste into the editor, and click **Run**.
3. You should see "Success." This creates the `entries`, `lookups`, and `quiz_results` tables.

## Step 3 — Get your Anthropic API key

1. Go to <https://console.anthropic.com>, sign in, and open **API Keys**.
2. Create a key and copy it (starts with `sk-ant-…`). Keep it somewhere safe — you'll paste it into Supabase, not into the app.
3. Make sure the account has a little credit; Opus lookups cost roughly a cent or two each.

## Step 4 — Deploy the Edge Function (holds your key)

The Edge Function is the small server that calls Claude so your key never lives in the browser. Deploy it with the Supabase CLI.

1. Install the CLI (see <https://supabase.com/docs/guides/cli> — `brew install supabase/tap/supabase` on a Mac).
2. In a terminal, from inside this `vocab-builder` folder:

   ```bash
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF      # the ref is in your project's URL/settings
   supabase secrets set ANTHROPIC_API_KEY=sk-ant-your-key-here
   supabase functions deploy generate-entry --no-verify-jwt=false
   ```

   > **Model name:** the function defaults to `claude-opus-4-6`. If Anthropic has released a newer Opus and you want it, set it without redeploying code:
   > ```bash
   > supabase secrets set ENTRY_MODEL=claude-opus-4-7
   > ```
   > You can confirm current model names in the Anthropic docs at <https://docs.claude.com>.

3. After deploy, the function lives at `https://YOUR_PROJECT_REF.supabase.co/functions/v1/generate-entry`. You don't need to copy this — the app builds it from your project URL.

## Step 5 — Find your project URL and anon key

In Supabase, open **Project Settings → API**:

- **Project URL** — looks like `https://abcdxyz.supabase.co`
- **anon public key** — a long string starting `eyJ…` (this one is safe to put in the app; it's the public client key, not your service key)

## Step 6 — Host the app

The app is plain static files. A service worker (needed for offline + phone install) requires `https://` or `localhost`.

**Easiest — Netlify Drop (free, gives you an HTTPS link that works on your phone):**

1. Go to <https://app.netlify.com/drop>.
2. Drag this entire `vocab-builder` folder onto the page.
3. You get a URL like `https://your-app.netlify.app`. Open it.

**Or run locally on your Mac (no phone install, good for trying it):**

```bash
cd vocab-builder
python3 -m http.server 8000
# then open http://localhost:8000
```

(Other free options that work the same way: Vercel, Cloudflare Pages, GitHub Pages.)

## Step 7 — Connect the app

1. Open the app and tap the **⚙ Settings** button (bottom-right).
2. Paste your **Project URL** and **anon key**, then **Save & connect**.
3. These are stored only on that device. Do the same on each device the first time.

## Step 8 — Install it as an app

- **Android (Chrome):** open the Netlify URL → menu → **Add to Home screen**. It launches full-screen like a native app.
- **Mac (Chrome/Edge):** open the URL → the **install** icon in the address bar (or menu → *Install Lexicon*).

That's it. Look up a word and you're off.

---

## How it behaves

- **Looking up a new word** needs internet (it asks Claude). The result is then saved locally and to Supabase.
- **Everything already saved works fully offline** — reading, history, the roots dashboard, and quizzes.
- **Sync** happens automatically on launch and whenever you come back online. The indicator dot at top-right is green when synced, amber when local-only.
- **Search** — a short definition, one literary sentence drawn from even-handed literary and journalistic sources, a cultured paragraph, and the roots + suffixes. Tap **►** to hear the word. (You can tune the style by editing the system prompt in `supabase/functions/generate-entry/index.ts`.)
- **History** — your word-book: one row per word, grouped by the day you first looked it up (revisiting a word never moves it). Tap any word to reopen it. Tap **Edit** (top-right) to reveal a 🗑 on each row; deleting a row erases that word *everywhere* — its entry, all its history, its place in the Roots dashboard, and its quiz material — and the deletion propagates to your other device on the next sync.
- **Roots** — your words grouped by **semantic field** (conflict, movement, emotion…), then by root. Tap a root to expand its words.
- **Practice** — *Review due words* runs spaced repetition (rate yourself Again/Hard/Good/Easy to schedule the next review); *Quiz me on everything* and per-field quizzes run fill-in-the-blank, synonym/antonym, and analogy questions, all offline.

## Updating an existing install (deletions feature)

If you already created your Supabase tables before this version, run this once in the **SQL Editor** to add the deletion-tracking table (running the full `schema.sql` again is also safe — it uses `if not exists`):

```sql
create table if not exists public.deletions (
  row_id text primary key,
  table_name text not null,
  deleted_at timestamptz not null default now()
);
alter table public.deletions enable row level security;
drop policy if exists "anon full access deletions" on public.deletions;
create policy "anon full access deletions"
  on public.deletions for all to anon using (true) with check (true);
```

Then redeploy the app files (the local database upgrades itself automatically). No Edge Function change is needed.

## Backups

In **⚙ Settings** you can **Export backup (JSON)** at any time and **Import** it on another device — handy as a safety net even with cloud sync on.

## A note on privacy / security

This is built as a **single-user personal tool**, so the database lets the public `anon` key read and write your tables. Anyone who has both your project URL and anon key could reach your word list. That's fine for personal use, but **don't post those values publicly**. If you ever want to lock it down further, the clean upgrade is to add Supabase email auth and change the table policies from `to anon` to `to authenticated` — ask and that can be wired in.

## Troubleshooting

- **"Not connected yet"** — open ⚙ Settings and add the URL + anon key.
- **Lookup fails with a server error** — usually the `ANTHROPIC_API_KEY` secret isn't set, or the account is out of credit. Re-run `supabase secrets set ANTHROPIC_API_KEY=…`.
- **"Model not found"** — Anthropic retired that model name; set `ENTRY_MODEL` to a current one (Step 4 note).
- **Phone won't install / no offline** — make sure you're on the `https://` Netlify URL, not a raw file path.
- **Changes to the app files don't show up** — bump the `CACHE` version string in `service-worker.js` and redeploy; the service worker caches aggressively.

## What's new in this version

**Few-shot prompting via the assistant-turn technique.** The Edge Function no longer relies on system-prompt rules alone. It now sends Claude three complete demonstration entries as prior conversation turns, each one a real `tool_use` block invoking the `emit_entry` tool with a fully populated entry. Why: prose rules *describe* the output, but the model still has to translate description into a tool call, and that translation is where format drift and inconsistent register creep in. Assistant-turn demonstrations sit in the exact position and format the model's own reply will occupy, so it pattern-matches structure and tone far more reliably than XML examples embedded in the system prompt. As a bonus, the system prompt and demo turns are identical on every request, which makes them prompt-cache friendly. The demonstration entries (`luminous`, `evoke`, `candor`) are original content written for this project — edit them to steer the house style; they influence output more than the prose rules do.

**History is now a word-book.** The History tab previously rendered from the `lookups` log table. Because each lookup row carries a foreign key to its entry, pushing both at the same moment could race: if the lookup reached the database before its parent entry, it was rejected, and words silently went missing from History on other devices. History now renders from `entries` — the same reliably-synced store that powers Roots and Practice — showing one row per word, anchored to the day it was first looked up (revisiting a word never reorders it). The push ordering was also fixed (`await` the entry push before logging the lookup) so the underlying log stays healthy too.

**Model verification.** The function now logs and echoes which model actually served each request (`model` field in the response, visible in your browser's Network tab) so you can confirm an `ENTRY_MODEL` change took effect. Note for newer Anthropic models (the Fable/Mythos tier): they reject the `temperature` parameter, so the function does not send one — style consistency comes from the few-shot examples instead.

## Credits & inspiration

The learning approach here — teaching words through their Greek and Latin roots, pairing a short definition with one memorable example sentence and a brief explanatory note — is inspired by the pedagogy of *Merriam-Webster's Vocabulary Builder* (Mary W. Cornog). This project is an independent, original work: it is **not affiliated with, authorized by, or endorsed by Merriam-Webster**, and it contains **none of the book's text, definitions, word lists, example sentences, or quizzes**. All entries are generated fresh by a language model at lookup time. "Merriam-Webster" is a trademark of its respective owner and is named here only to credit the inspiration.

## License

Released under the MIT License — see [`LICENSE`](./LICENSE).
