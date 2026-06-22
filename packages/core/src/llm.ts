// Chat — GROQ (llama-3.3-70b-versatile, with fallback chain).
// Requires env: GROQ_API_KEY.

import type { ChatMessage } from "./types";

const GROQ_BASE = "https://api.groq.com/openai/v1";

const CHAT_MODEL_FALLBACKS = [
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "openai/gpt-oss-20b",
];

function getGroqKey(): string {
  const k = process.env.GROQ_API_KEY;
  if (!k) throw new Error("GROQ_API_KEY environment variable is missing");
  return k;
}

async function tryGroqChat(
  model: string,
  messages: Array<{ role: string; content: string }>,
  temperature: number,
): Promise<{ ok: true; content: string } | { ok: false; status: number; error: string }> {
  const res = await fetch(`${GROQ_BASE}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getGroqKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, temperature, messages }),
  });
  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, status: res.status, error: errText };
  }
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return { ok: true, content: data.choices?.[0]?.message?.content || "" };
}

/**
 * Default system prompt for the speech-to-speech demo: pure Wolof or French,
 * conversational, no markdown (this gets read aloud by TTS).
 */
export function defaultSystemPrompt(lang: "fr" | "wo"): string {
  if (lang === "wo") {
    return `Yow nga di benn assistant bu jëfandikoo wolof bu Senegaal (style Dakar). Tontu ci wolof bu sell rekk — bul jëlaayel ay mot français su fekkee mën nga ko wax ci wolof. Tontu gàtt (3-6 sàrt), bu yomb a dégg, bu amul ay "**", ay "*", ay tiitar walla ay liste. Bu amul "Bonjour" walla "Salaam" ci ngantenam.`;
  }
  return `Tu es un assistant vocal conversationnel en français. Réponds de façon naturelle et concise (3-6 phrases), sans markdown (pas de **, pas de listes à puces, pas de titres) — ta réponse sera lue à voix haute. Pas de formule de politesse en début ou fin de réponse.`;
}

/**
 * Generate a conversational reply. `lang` controls the response language
 * (Wolof or French) — pass the language detected by transcribeAudio().
 */
export async function chat(
  question: string,
  lang: "fr" | "wo",
  history: ChatMessage[] = [],
  systemInstruction?: string,
): Promise<string> {
  const system = systemInstruction || defaultSystemPrompt(lang);
  const messages = [
    { role: "system", content: system },
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: question },
  ];

  for (const model of CHAT_MODEL_FALLBACKS) {
    try {
      const r = await tryGroqChat(model, messages, 0.4);
      if (r.ok && r.content) return r.content;
      if (!r.ok && r.status === 429) continue; // rate-limited, try next model
      if (!r.ok) console.error(`Groq ${model} error ${r.status}:`, r.error);
    } catch (err) {
      console.error(`Groq ${model} fetch error:`, (err as Error).message);
    }
  }
  return lang === "wo"
    ? "Am na problem ci connection. Jéema bu yagg."
    : "Erreur de connexion à l'assistant. Réessayez dans un instant.";
}

/** Strip markdown artifacts that would otherwise be read aloud by TTS. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/_(.+?)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[-*]\s+/gm, "")
    .trim();
}
