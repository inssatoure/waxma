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

type GeminiAsrResult = {
  original: string;
  french: string;
  lang: "fr" | "wo";
  topic: string;
  keyFacts: string[];
};

/**
 * Transcribe + analyze a voice message via Gemini multimodal in one call:
 * original (spoken language, verbatim), french (faithful translation), lang,
 * topic, keyFacts. The prompt is explicitly anti-drift — Gemini must not
 * "correct" or reinterpret what was said, only transcribe and translate it
 * faithfully. This is what makes the breakdown (transcript -> topic -> reply)
 * reliable instead of garbled.
 */
async function transcribeWithGemini(
  base64Audio: string,
  mimeType: string,
): Promise<GeminiAsrResult | null> {
  const ai = getGemini();
  const prompt = `Tu reçois un message vocal d'une personne qui parle wolof et/ou français. Analyse-le en profondeur, comme une transcription professionnelle.

Tâches :
1. **lang** : "wo" si wolof (même mélangé avec du français), "fr" si français uniquement.
2. **original** : transcription FIDÈLE, mot pour mot, dans la langue réellement parlée. Ne corrige rien, ne reformule rien, ne "nettoie" pas les hésitations ou répétitions si elles existent vraiment — mais ne les invente pas non plus. Si un mot est ambigu, choisis l'interprétation la plus probable dans le contexte d'une phrase normale, jamais une suite de syllabes sans sens.
3. **french** : traduction française FIDÈLE AU SENS RÉEL de ce qui a été dit. Préserve l'intention exacte — ne change pas le sujet, ne brode pas, ne complète pas avec des informations non dites.
4. **topic** : le sujet du message en 3-7 mots français (ex: "présentation personnelle", "question sur les horaires", "réclamation livraison").
5. **keyFacts** : 0-4 faits concrets extraits, en français, phrases courtes (noms propres, lieux, chiffres mentionnés).

Si l'audio est inintelligible, du bruit, ou ne contient pas de parole claire : tous les champs vides ("" ou []), lang="fr". NE TENTE PAS de deviner un texte à partir de bruit — un champ vide est préférable à une transcription inventée.

Réponds UNIQUEMENT en JSON strict, sans markdown, sans commentaire :
{"lang":"wo"|"fr","original":"...","french":"...","topic":"...","keyFacts":["...","..."]}`;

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
    const obj = JSON.parse(cleaned) as {
      original?: string; french?: string; lang?: string; topic?: string; keyFacts?: string[];
    };
    if (!obj.original && !obj.french) return null;
    const lang: "fr" | "wo" = obj.lang === "fr" ? "fr" : "wo";
    return {
      lang,
      original: (obj.original || "").trim(),
      french: (obj.french || obj.original || "").trim(),
      topic: (obj.topic || "").trim(),
      keyFacts: Array.isArray(obj.keyFacts) ? obj.keyFacts.filter(Boolean) : [],
    };
  } catch {
    console.warn("[ASR] JSON parse failed, raw:", cleaned.slice(0, 150));
    return null; // don't guess — better to fall through to Whisper than show garbage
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
        return { text: g.original || g.french, language: "fr", topic: g.topic, keyFacts: g.keyFacts };
      }
      return {
        text: g.french || g.original,
        language: "wo",
        original: g.original,
        topic: g.topic,
        keyFacts: g.keyFacts,
      };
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
