// ============================================================
//  generate-entry  —  Supabase Edge Function (Deno)
//
//  Holds your Anthropic API key server-side and asks Claude
//  to produce one structured dictionary entry in the
//  required format. The browser never sees the key.
//
//  Secrets it needs (set via `supabase secrets set …`):
//    ANTHROPIC_API_KEY   (required)
//    ENTRY_MODEL         (optional, default below)
//    ALLOW_ORIGIN        (optional, default "*")
// ============================================================

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
// If this model name is ever retired, change it here (or set the
// ENTRY_MODEL secret) — see SETUP.md.
const MODEL = Deno.env.get("ENTRY_MODEL") ?? "claude-opus-4-6";
const ALLOW_ORIGIN = Deno.env.get("ALLOW_ORIGIN") ?? "*";

const cors = {
  "Access-Control-Allow-Origin": ALLOW_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

// The controlled list of semantic fields the dashboard groups by.
const SEMANTIC_FIELDS = [
  "conflict", "movement", "emotion", "perception", "mind & thought",
  "communication", "society & order", "creation & destruction", "body & life",
  "time", "quantity & measure", "value & judgment", "knowledge & truth",
  "power & control", "space & place",
];

const SYSTEM = `You are a lexicographer and etymologist writing entries for an advanced (C1) English learner who studies vocabulary through its classical Greek and Latin roots. Your job is to produce ONE entry for the requested word, returned through the "emit_entry" tool.

Follow this house style EXACTLY.

1. PRONUNCIATION — a clear phonetic respelling, e.g. \\'lü-mə-nəs\\. Wrap in backslashes as shown.

2. SENSES — one or at most two senses. Keep them SHORT and in plain, everyday language a learner can memorise fast — but preserve the essence so related meanings remain guessable. NEVER use terse one-word synonyms as the definition. For the word "luminous", good senses are: "Giving off or full of light; glowing." / "Clear and easily understood."

3. EXAMPLE — exactly ONE sentence. The word (or a clear inflected form) must sit in a PROMINENT position so it can be felt and remembered. Draw the sentence toward a literary, humane register from politically even-handed sources — major essayists, classic literature, mythology, sober journalism, and fine opinion writing. You MAY quote a real sentence when you are confident it is accurate, OR compose an original sentence in that register. Provide an honest "source": a genuine attribution when quoting (Author, Work), or "original" when you wrote it. NEVER invent a fake quotation or misattribute. Avoid politically partisan or inflammatory content.

4. PARAGRAPH — a cultured explanatory paragraph. Explain how to USE the word well, add a glimpse of history or culture, and naturally fold in closely RELATED words. Do not use overly advanced vocabulary; you are explaining to a cultivated but still-learning reader. Mark each related word you weave in by also listing it in "related_words".

5. ROOTS — identify the prominent classical root(s). If there are two, give BOTH. For each, give the root form (e.g. "LUC/LUMEN"), its core meaning (e.g. "light"), and a short explanation that includes one or two other English words built on it.

6. AFFIXES — explain any meaningful prefix or suffix. For example, for "luminous": affix "-ous", type "suffix", meaning "an adjective-forming suffix meaning 'full of' or 'having the quality of'". Include prefixes too when relevant. Use an empty list only if there genuinely is no meaningful affix.

7. SEMANTIC_FIELD — choose the single best fit from this fixed list: ${SEMANTIC_FIELDS.join(", ")}. Pick the one that best captures the word's core sense.

8. QUIZ — generate offline practice material:
   • fill_blank: a NEW sentence (not the example above) with the target word replaced by "____", plus the answer. Same literary register.
   • synonyms: 2–4 true synonyms.
   • antonyms: 1–3 antonyms (empty list if the word has none).
   • analogy: a four-term analogy of the form "a : b :: c : ?". Set "a" and "b" to a pair whose relationship (synonym, antonym, or part/degree) mirrors the pair "c"/answer. Provide "c", the correct "answer", a "relation" label, and FOUR plausible "options" (including the answer). Keep options single words.

Be precise, warm, and economical. Return ONLY through the tool.`;

const ENTRY_TOOL = {
  name: "emit_entry",
  description: "Return the finished dictionary entry in the required structure.",
  input_schema: {
    type: "object",
    properties: {
      word: { type: "string" },
      pronunciation: { type: "string" },
      part_of_speech: { type: "string" },
      senses: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 2 },
      example: {
        type: "object",
        properties: {
          sentence: { type: "string" },
          source: { type: "string", description: "Author, Work — or 'original'." },
        },
        required: ["sentence", "source"],
      },
      paragraph: { type: "string" },
      roots: {
        type: "array",
        items: {
          type: "object",
          properties: {
            root: { type: "string" },
            meaning: { type: "string" },
            explanation: { type: "string" },
          },
          required: ["root", "meaning", "explanation"],
        },
      },
      affixes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            affix: { type: "string" },
            type: { type: "string", enum: ["prefix", "suffix", "infix"] },
            meaning: { type: "string" },
          },
          required: ["affix", "type", "meaning"],
        },
      },
      related_words: { type: "array", items: { type: "string" } },
      semantic_field: { type: "string", enum: SEMANTIC_FIELDS },
      quiz: {
        type: "object",
        properties: {
          fill_blank: {
            type: "object",
            properties: {
              sentence: { type: "string" },
              answer: { type: "string" },
            },
            required: ["sentence", "answer"],
          },
          synonyms: { type: "array", items: { type: "string" } },
          antonyms: { type: "array", items: { type: "string" } },
          analogy: {
            type: "object",
            properties: {
              a: { type: "string" },
              b: { type: "string" },
              c: { type: "string" },
              answer: { type: "string" },
              relation: { type: "string" },
              options: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 4 },
            },
            required: ["a", "b", "c", "answer", "options"],
          },
        },
        required: ["fill_blank", "synonyms", "analogy"],
      },
    },
    required: [
      "word", "pronunciation", "senses", "example",
      "paragraph", "roots", "affixes", "related_words",
      "semantic_field", "quiz",
    ],
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  if (!ANTHROPIC_API_KEY) return json({ error: "Server missing ANTHROPIC_API_KEY." }, 500);

  let word = "";
  try {
    const body = await req.json();
    word = String(body?.word ?? "").trim();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }
  if (!word) return json({ error: "Provide a 'word'." }, 400);
  if (word.length > 60) return json({ error: "That doesn't look like a single word." }, 400);

  try {
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 2000,
        system: SYSTEM,
        tools: [ENTRY_TOOL],
        tool_choice: { type: "tool", name: "emit_entry" },
        messages: [
          { role: "user", content: `Write the dictionary entry for the word: "${word}".` },
        ],
      }),
    });

    if (!resp.ok) {
      const detail = await resp.text();
      return json({ error: `Anthropic API error (${resp.status}).`, detail }, 502);
    }

    const data = await resp.json();
    const toolUse = (data.content ?? []).find(
      (b: any) => b.type === "tool_use" && b.name === "emit_entry",
    );
    if (!toolUse?.input) {
      return json({ error: "Model did not return a structured entry.", raw: data }, 502);
    }

    return json({ entry: toolUse.input });
  } catch (e) {
    return json({ error: "Unexpected server error.", detail: String(e) }, 500);
  }
});
