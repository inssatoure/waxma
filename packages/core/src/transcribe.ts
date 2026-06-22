// Speech-to-text — GEMINI PRIMARY, GROQ WHISPER FALLBACK.
// Gemini multimodal detects Wolof/French natively and handles code-switching.
// Whisper is the fallback if Gemini is down or rate-limited (forces French —
// Whisper does not reliably transcribe Wolof).
//
// Requires env: GOOGLE_API_KEY (Gemini), GROQ_API_KEY (Whisper fallback).

import { GoogleGenAI } from "@google/genai";
import type { TranscriptionResult } from "./types";

const GROQ_BASE = "https://api.groq.com/openai/v1";
const WHISPER_MODEL = "whisper-large-v3";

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

async function transcribeWithGemini(
  base64Audio: string,
  mimeType: string,
): Promise<{ original: string; french: string; lang: "fr" | "wo" } | null> {
  const ai = getGemini();
  const prompt = `Tu reçois un message vocal en wolof et/ou en français. Analyse-le.

Tâches :
1. **lang** : "wo" si wolof (même mélangé avec du français), "fr" si français uniquement.
2. **original** : transcription mot pour mot dans la langue parlée, sans reformulation.
3. **french** : traduction française fidèle au sens réel (si lang="fr", identique à "original").

Si tu n'entends rien d'intelligible : tous les champs vides, lang="fr".

Réponds UNIQUEMENT en JSON strict, sans markdown :
{"lang":"wo"|"fr","original":"...","french":"..."}`;

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: {
      parts: [
        { inlineData: { mimeType: mimeType || "audio/ogg", data: base64Audio } },
        { text: prompt },
      ],
    },
    config: { temperature: 0.1 },
  });

  const raw = (response.text || "").trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();

  try {
    const obj = JSON.parse(cleaned) as { original?: string; french?: string; lang?: string };
    if (!obj.original && !obj.french) return null;
    const lang: "fr" | "wo" = obj.lang === "fr" ? "fr" : "wo";
    return {
      lang,
      original: (obj.original || "").trim(),
      french: (obj.french || obj.original || "").trim(),
    };
  } catch {
    return { lang: "wo", original: cleaned, french: cleaned };
  }
}

async function whisperFallback(audioBuffer: Buffer, mimeType: string): Promise<string> {
  const ext = mimeType.includes("webm")
    ? "webm"
    : mimeType.includes("ogg")
      ? "ogg"
      : mimeType.includes("wav")
        ? "wav"
        : "mp3";
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audioBuffer)], { type: mimeType }), `audio.${ext}`);
  form.append("model", WHISPER_MODEL);
  form.append("response_format", "text");
  form.append("language", "fr"); // Whisper can't reliably detect Wolof — force French.

  const res = await fetch(`${GROQ_BASE}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${getGroqKey()}` },
    body: form,
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Whisper ${res.status}: ${errText}`);
  }
  return (await res.text()).trim();
}

/**
 * Transcribe audio to text. Tries Gemini multimodal first (native Wolof
 * support + language detection), falls back to Groq Whisper (French only)
 * if Gemini fails or is rate-limited.
 */
export async function transcribeAudio(
  base64Audio: string,
  mimeType: string,
): Promise<TranscriptionResult> {
  try {
    const g = await transcribeWithGemini(base64Audio, mimeType);
    if (g && (g.original || g.french)) {
      if (g.lang === "fr") {
        return { text: g.original || g.french, language: "fr" };
      }
      return { text: g.french || g.original, language: "wo", original: g.original };
    }
  } catch (err) {
    console.warn("[ASR] Gemini failed, falling back to Whisper:", (err as Error).message);
  }

  const audioBuffer = Buffer.from(base64Audio, "base64");
  try {
    const frenchAttempt = await whisperFallback(audioBuffer, mimeType);
    if (frenchAttempt) return { text: frenchAttempt, language: "fr" };
  } catch (err) {
    console.warn("[ASR] Whisper fallback failed:", (err as Error).message);
  }

  return { text: "", language: "unknown" };
}
