// Sorting logic. Keyword sorting runs fully offline.
// Smart sorting (optional) calls the Claude API with the user's own key.

import { blobToDataUrl } from "./store.js";

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Returns { db, scores, matched } using whole-word keyword matches.
export function keywordSort(text, databases, fallbackDb) {
  const hay = " " + (text || "").toLowerCase() + " ";
  const scores = {};
  const matched = {};
  for (const d of databases) {
    let score = 0;
    const hits = [];
    for (const kw of d.keywords || []) {
      const k = kw.trim().toLowerCase();
      if (!k) continue;
      const re = new RegExp("(^|[^a-z0-9])" + escapeRe(k) + "(?=$|[^a-z0-9])", "g");
      const n = (hay.match(re) || []).length;
      if (n) {
        // Multi-word phrases are stronger signals than single words.
        const weight = k.includes(" ") ? 2 : 1;
        score += Math.min(n, 3) * weight;
        hits.push(k);
      }
    }
    scores[d.id] = score;
    matched[d.id] = hits;
  }
  let best = null;
  for (const d of databases) {
    if (scores[d.id] > 0 && (!best || scores[d.id] > scores[best])) best = d.id;
  }
  const exists = databases.some((d) => d.id === fallbackDb);
  return {
    db: best || (exists ? fallbackDb : databases[databases.length - 1].id),
    scores,
    matched
  };
}

export function makeTitle(text, sourceTitle, hasImages) {
  const firstLine = (text || "")
    .split(/\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (firstLine) return firstLine.length > 70 ? firstLine.slice(0, 67).trimEnd() + "..." : firstLine;
  if (sourceTitle) return sourceTitle.slice(0, 70);
  const when = new Date().toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (hasImages ? "Screenshot " : "Note ") + when;
}

function extractJson(s) {
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : s;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Claude's reply had no JSON in it.");
  return JSON.parse(body.slice(start, end + 1));
}

// Smart sort through the Claude API. Returns
// { db, title, summary, tags, imageText } or throws with a readable message.
export async function smartSort({ text, images, source, databases, settings }) {
  if (!settings.apiKey) throw new Error("Add your Claude API key in Settings to use smart sort.");

  const dbList = databases
    .map((d) => `- "${d.id}" (${d.name})${d.keywords?.length ? ": topics like " + d.keywords.slice(0, 12).join(", ") : ""}`)
    .join("\n");

  const content = [];
  for (const blob of images.slice(0, 5)) {
    const dataUrl = await blobToDataUrl(blob);
    const [meta, data] = dataUrl.split(",");
    const mediaType = (meta.match(/data:([^;]+)/) || [])[1] || "image/png";
    content.push({ type: "image", source: { type: "base64", media_type: mediaType, data } });
  }

  const prompt = `You file notes into a personal note-taking system.

Pick the single best database for this note:
${dbList}
Use "${settings.fallbackDb}" if nothing fits.

${images.length ? `There ${images.length === 1 ? "is 1 screenshot" : `are ${images.length} screenshots`} attached. Transcribe the important text from them into "image_text" (keep structure, skip UI chrome like menus and buttons).` : ""}
${source?.url ? `Captured from: ${source.title || ""} ${source.url}` : ""}

Pasted text:
"""
${(text || "(none)").slice(0, 20000)}
"""

Reply with only JSON in this shape:
{"db": "<database id>", "title": "<short title, max 8 words>", "summary": "<1-2 sentence summary>", "tags": ["<up to 4 short lowercase tags>"], "image_text": "<text read from the screenshots, or empty string>"}`;

  content.push({ type: "text", text: prompt });

  let res;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": settings.apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true"
      },
      body: JSON.stringify({
        model: settings.model || "claude-haiku-5-5",
        max_tokens: 4096,
        messages: [{ role: "user", content }]
      })
    });
  } catch (e) {
    throw new Error("Couldn't reach the Claude API. Check your connection.");
  }

  if (!res.ok) {
    let msg = `Claude API error ${res.status}`;
    try {
      const j = await res.json();
      if (j?.error?.message) msg += ": " + j.error.message;
    } catch {}
    if (res.status === 401) msg = "Your API key was rejected. Check it in Settings.";
    throw new Error(msg);
  }

  const data = await res.json();
  const out = (data.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  const parsed = extractJson(out);

  const ids = databases.map((d) => d.id);
  return {
    db: ids.includes(parsed.db) ? parsed.db : settings.fallbackDb,
    title: String(parsed.title || "").slice(0, 120),
    summary: String(parsed.summary || ""),
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(String).slice(0, 6) : [],
    imageText: typeof parsed.image_text === "string" ? parsed.image_text.trim() : ""
  };
}
