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

Follow this house style EXACTLY. The example entries shown in the conversation demonstrate the required shape and register.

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

// ---------------------------------------------------------------
//  Few-shot examples, delivered via the "assistant-turn" technique.
//
//  Why: prose rules in a system prompt describe the output, but the
//  model still has to translate description into a tool call, and
//  that translation step is where format drift and inconsistent
//  register creep in. Showing complete prior assistant turns that
//  each contain a tool_use block invoking emit_entry puts the
//  demonstration in the exact position and format the model's own
//  reply will occupy, so it pattern-matches structure and tone far
//  more reliably. It also plays well with prompt caching: the
//  system prompt and demo turns are stable across requests, only
//  the final user turn changes.
//
//  The entries below are original demonstration content written
//  for this project.
// ---------------------------------------------------------------
const FEW_SHOT_EXAMPLES: Array<{ word: string; id: string; input: unknown }> = [
  {
    word: "luminous",
    id: "toolu_ex_luminous_01",
    input: {
      word: "luminous",
      pronunciation: "\\'lü-mə-nəs\\",
      part_of_speech: "adjective",
      senses: [
        "Giving off or full of light; glowing.",
        "Clear and easily understood.",
      ],
      example: {
        sentence: "The harbor at dusk turned luminous, every window holding its own small fire.",
        source: "original",
      },
      paragraph: "Luminous describes things that seem to hold light inside them rather than merely reflect it: a luminous moon, a luminous watch dial, a luminous complexion. The Latin root lumen means light, and it glows through a whole family of English words. A luminary is a person who shines in their field. To illuminate a room, or a difficult subject, is to fill it with light. Writers earn the word when their prose is luminous, meaning so clear it seems lit from within.",
      roots: [
        {
          root: "LUC/LUMEN",
          meaning: "light",
          explanation: "Latin lumen (light) and lucere (to shine). The same root gives lucid (clear-minded), translucent (letting light through), and luminary (a shining figure).",
        },
      ],
      affixes: [
        {
          affix: "-ous",
          type: "suffix",
          meaning: "an adjective-forming suffix meaning 'full of' or 'having the quality of'.",
        },
      ],
      related_words: ["luminary", "illuminate", "lucid", "translucent"],
      semantic_field: "perception",
      quiz: {
        fill_blank: {
          sentence: "Her explanation was so ____ that even the newcomers followed every step.",
          answer: "luminous",
        },
        synonyms: ["glowing", "radiant", "lucid", "brilliant"],
        antonyms: ["dim", "murky", "obscure"],
        analogy: {
          a: "luminous",
          b: "dark",
          c: "audible",
          answer: "silent",
          relation: "adjective : its opposite condition",
          options: ["silent", "loud", "bright", "clear"],
        },
      },
    },
  },
  {
    word: "evoke",
    id: "toolu_ex_evoke_01",
    input: {
      word: "evoke",
      pronunciation: "\\i-'vōk\\",
      part_of_speech: "verb",
      senses: [
        "To call a memory, feeling, or image into the mind.",
      ],
      example: {
        sentence: "A single bar of the old song could evoke the whole summer: the heat, the road, the friends now scattered.",
        source: "original",
      },
      paragraph: "Evoke is built on the Latin vocare, to call, so to evoke something is literally to call it out of hiding. Smells are famous for it: bread baking, chalk dust, a certain perfume. Notice that evoke is gentler than its cousins. To invoke a law or a god is to call on it deliberately; to provoke someone is to call out their anger. What you evoke arrives on its own, summoned but not commanded. The adjective evocative praises anything, a photograph, a phrase, a chord, that does this calling especially well.",
      roots: [
        {
          root: "VOC/VOK",
          meaning: "voice; to call",
          explanation: "Latin vocare (to call) and vox (voice). It sounds through vocal, vocation (a calling), invoke, provoke, and advocate (one who speaks for another).",
        },
      ],
      affixes: [
        {
          affix: "e-",
          type: "prefix",
          meaning: "a form of Latin ex-, meaning 'out of' or 'from'; to evoke is to call something out.",
        },
      ],
      related_words: ["evocative", "invoke", "provoke", "vocation", "advocate"],
      semantic_field: "mind & thought",
      quiz: {
        fill_blank: {
          sentence: "The museum's single room of photographs managed to ____ an entire vanished city.",
          answer: "evoke",
        },
        synonyms: ["summon", "conjure", "elicit"],
        antonyms: ["suppress", "stifle"],
        analogy: {
          a: "evoke",
          b: "memory",
          c: "kindle",
          answer: "flame",
          relation: "verb : what it brings into being",
          options: ["flame", "ash", "wood", "smoke"],
        },
      },
    },
  },
  {
    word: "candor",
    id: "toolu_ex_candor_01",
    input: {
      word: "candor",
      pronunciation: "\\'kan-dər\\",
      part_of_speech: "noun",
      senses: [
        "Honest, open, and sincere expression; frankness.",
      ],
      example: {
        sentence: "With unusual candor, the minister admitted that the policy had failed and that he had known it for a year.",
        source: "original",
      },
      paragraph: "Candor comes from the Latin candere, to shine or glow white, and the idea of whiteness as purity still sits inside the word: speech with candor is speech with nothing hidden. The same root gives candid, as in a candid answer or a candid photograph, one that catches people as they really are. It also gives candidate, because office-seekers in ancient Rome wore togas whitened with chalk to signal their supposed honesty. Use candor for openness that carries a little courage: we admire a friend's candor precisely because the truth was not the easy thing to say.",
      roots: [
        {
          root: "CAND",
          meaning: "to shine, glow white",
          explanation: "Latin candere. It gives candid (frank), candidate (from the whitened togas of Roman office-seekers), and incandescent (glowing with heat).",
        },
      ],
      affixes: [
        {
          affix: "-or",
          type: "suffix",
          meaning: "a noun-forming suffix naming a quality or state, as in valor and fervor.",
        },
      ],
      related_words: ["candid", "candidate", "incandescent", "frankness"],
      semantic_field: "communication",
      quiz: {
        fill_blank: {
          sentence: "The report's ____ surprised everyone who expected the usual careful evasions.",
          answer: "candor",
        },
        synonyms: ["frankness", "openness", "honesty", "directness"],
        antonyms: ["evasiveness", "dissembling", "guardedness"],
        analogy: {
          a: "candor",
          b: "evasiveness",
          c: "courage",
          answer: "cowardice",
          relation: "virtue : its opposing vice",
          options: ["cowardice", "bravery", "honesty", "fear"],
        },
      },
    },
  },
];

// Build the messages array. Each demo is: [user asks about demo word]
// → [assistant tool_use with the completed entry] → [user tool_result +
// next request]. The final user turn asks about the real word. The
// tool_result acknowledgements are required by the Messages API when
// an assistant turn contains a tool_use block.
function buildMessages(word: string) {
  const msgs: any[] = [];
  for (let i = 0; i < FEW_SHOT_EXAMPLES.length; i++) {
    const ex = FEW_SHOT_EXAMPLES[i];
    if (i === 0) {
      msgs.push({
        role: "user",
        content: `Write the dictionary entry for the word: "${ex.word}".`,
      });
    }
    msgs.push({
      role: "assistant",
      content: [
        { type: "tool_use", id: ex.id, name: "emit_entry", input: ex.input },
      ],
    });
    const isLast = i === FEW_SHOT_EXAMPLES.length - 1;
    const nextText = isLast
      ? `Write the dictionary entry for the word: "${word}".`
      : `Write the dictionary entry for the word: "${FEW_SHOT_EXAMPLES[i + 1].word}".`;
    msgs.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: ex.id,
          content: [{ type: "text", text: "OK." }],
        },
        { type: "text", text: nextText },
      ],
    });
  }
  return msgs;
}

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
        // Note: do not add `temperature` here — newer Anthropic models
        // (e.g. the Fable/Mythos tier) reject it with a 400. Style
        // consistency comes from the few-shot examples instead.
        system: SYSTEM,
        tools: [ENTRY_TOOL],
        tool_choice: { type: "tool", name: "emit_entry" },
        messages: buildMessages(word),
      }),
    });

    if (!resp.ok) {
      const detail = await resp.text();
      return json({ error: `Anthropic API error (${resp.status}).`, detail }, 502);
    }

    const data = await resp.json();
    // Log + echo which model actually ran, so you can verify an
    // ENTRY_MODEL change took effect (check the function logs, or the
    // "model" field of the response in your browser's Network tab).
    console.log(`[lexicon] configured=${MODEL} anthropic-returned=${data.model}`);
    const toolUse = (data.content ?? []).find(
      (b: any) => b.type === "tool_use" && b.name === "emit_entry",
    );
    if (!toolUse?.input) {
      return json({ error: "Model did not return a structured entry.", raw: data }, 502);
    }

    return json({ entry: toolUse.input, model: data.model });
  } catch (e) {
    return json({ error: "Unexpected server error.", detail: String(e) }, 500);
  }
});
