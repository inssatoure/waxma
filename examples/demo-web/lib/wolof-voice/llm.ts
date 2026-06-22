// Chat — two paths:
//   answerVoiceWithGemini() — used for VOICE turns. Reads the full breakdown
//     (original Wolof + French translation + topic + keyFacts) from Gemini's
//     transcription pass and answers natively in the spoken language. This
//     avoids the "translate then re-translate" drift that garbles meaning.
//   chat() — used for TYPED text. Plain Groq (Llama 3.3) chat, no breakdown
//     needed since there's no ASR ambiguity to resolve.
// Requires env: GOOGLE_API_KEY (Gemini), GROQ_API_KEY (Groq).

import { GoogleGenAI } from "@google/genai";
import type { ChatMessage } from "./types";

const GROQ_BASE = "https://api.groq.com/openai/v1";
const CHAT_MODEL_FALLBACKS = [
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "openai/gpt-oss-20b",
];

let cachedGemini: GoogleGenAI | null = null;
function getGemini(): GoogleGenAI {
  if (cachedGemini) return cachedGemini;
  const apiKey = process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error("GOOGLE_API_KEY environment variable is missing");
  cachedGemini = new GoogleGenAI({ apiKey });
  return cachedGemini;
}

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

export function defaultSystemPrompt(lang: "fr" | "wo"): string {
  if (lang === "wo") {
    return `Yow nga di benn assistant bu jëfandikoo wolof bu Senegaal (style Dakar). Tontu ci wolof bu sell rekk — bul jëlaayel ay mot français su fekkee mën nga ko wax ci wolof. Tontu gàtt (3-6 sàrt), bu yomb a dégg, bu amul ay "**", ay "*", ay tiitar walla ay liste. Bu amul "Bonjour" walla "Salaam" ci ngantenam.`;
  }
  return `Tu es un assistant vocal conversationnel en français. Réponds de façon naturelle et concise (3-6 phrases), sans markdown (pas de **, pas de listes à puces, pas de titres) — ta réponse sera lue à voix haute. Pas de formule de politesse en début ou fin de réponse.`;
}

/** Generate a reply for a TYPED message via Groq. No breakdown needed — the text is already unambiguous. */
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
      if (!r.ok && r.status === 429) continue;
      if (!r.ok) console.error(`Groq ${model} error ${r.status}:`, r.error);
    } catch (err) {
      console.error(`Groq ${model} fetch error:`, (err as Error).message);
    }
  }
  return lang === "wo"
    ? "Am na problem ci connection. Jéema bu yagg."
    : "Erreur de connexion à l'assistant. Réessayez dans un instant.";
}

/**
 * Generate a reply for a VOICE message via Gemini directly — reads the
 * Wolof original + French translation + topic + keyFacts together (no
 * meaning loss from re-translating) and replies natively in the spoken
 * language. This is the "breakdown" path: transcript -> topic -> answer.
 */
export async function answerVoiceWithGemini(args: {
  lang: "fr" | "wo";
  wolofOriginal?: string;
  frenchText: string;
  topic?: string;
  keyFacts?: string[];
  history: ChatMessage[];
  systemInstruction?: string;
}): Promise<string> {
  const ai = getGemini();

  const histBlock = args.history.length
    ? `\n\nHistorique récent de conversation :\n${args.history
        .map((m) => `${m.role === "user" ? "Utilisateur" : "Toi"}: ${m.content}`)
        .join("\n")}\n`
    : "";

  const factsBlock = args.keyFacts?.length
    ? `\nFAITS CLÉS extraits :\n- ${args.keyFacts.join("\n- ")}`
    : "";

  const langInstr =
    args.lang === "wo"
      ? `RÉPONDS EN WOLOF SÉNÉGALAIS PARLÉ (style Dakar). Naturel, court (3-6 phrases), rythme oral. Garde tels quels les noms propres et chiffres mentionnés. PAS de "Bonjour"/"Salaam" en début. PAS de markdown.`
      : `Réponds EN FRANÇAIS, naturel et court (3-6 phrases). PAS de markdown, PAS de formule de politesse en début ou fin.`;

  const userMsg = `SUJET DU MESSAGE : ${args.topic || "non identifié"}${factsBlock}

${args.wolofOriginal ? `Message original en wolof :\n"${args.wolofOriginal}"\n\n` : ""}Message (en français) : ${args.frenchText}

INSTRUCTIONS :
- ${langInstr}
- Réponds EXACTEMENT au sujet "${args.topic || args.frenchText}". Ne dérive pas vers un autre sujet.${histBlock}`;

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: { parts: [{ text: userMsg }] },
    config: {
      systemInstruction: args.systemInstruction || defaultSystemPrompt(args.lang),
      temperature: 0.4,
    },
  });
  return (response.text || "").trim();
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
