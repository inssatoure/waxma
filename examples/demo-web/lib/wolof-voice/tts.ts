// Text-to-speech — routed by language.
//   Wolof  -> Gemini TTS (Autonoe voice), raw PCM -> MP3 via lamejs.
//   French -> Microsoft Edge TTS (free, no API key, no quota).
// Requires env: GOOGLE_API_KEY (Wolof only). French needs no key.

import { GoogleGenAI, Modality } from "@google/genai";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { Readable } from "node:stream";
import type { TtsResult } from "./types";

const GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts";
const DEFAULT_WOLOF_VOICE = "Autonoe"; // validated Wolof-capable voices: Autonoe, Kore, Sulafat, Vindemiatrix
const DEFAULT_FRENCH_VOICE = "fr-FR-HenriNeural";

let cachedGemini: GoogleGenAI | null = null;

function getGemini(): GoogleGenAI {
  if (cachedGemini) return cachedGemini;
  const apiKey = process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error("GOOGLE_API_KEY environment variable is missing");
  cachedGemini = new GoogleGenAI({ apiKey });
  return cachedGemini;
}

async function pcmToMp3(pcm: Buffer, sampleRate = 24000): Promise<Buffer> {
  const lame = (await import("@breezystack/lamejs")).default;
  const enc = new lame.Mp3Encoder(1, sampleRate, 128);
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  const chunks: Buffer[] = [];
  const BLOCK = 1152;
  for (let i = 0; i < samples.length; i += BLOCK) {
    const slice = samples.subarray(i, i + BLOCK);
    const mp3 = enc.encodeBuffer(slice);
    if (mp3.length) chunks.push(Buffer.from(mp3));
  }
  const end = enc.flush();
  if (end.length) chunks.push(Buffer.from(end));
  return Buffer.concat(chunks);
}

async function synthWolof(text: string, voiceName: string): Promise<Buffer> {
  const ai = getGemini();
  const response = await ai.models.generateContent({
    model: GEMINI_TTS_MODEL,
    contents: { parts: [{ text }] },
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
    },
  });
  const audioData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!audioData) {
    const reason = response.promptFeedback?.blockReason || "no_audio";
    throw new Error(`Gemini TTS returned no audio (${reason})`);
  }
  return pcmToMp3(Buffer.from(audioData, "base64"), 24000);
}

async function synthFrenchOnce(text: string, voice: string, timeoutMs: number): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = await tts.toStream(text);
  const stream = audioStream as Readable;
  const chunks: Buffer[] = [];

  return await new Promise<Buffer>((resolve, reject) => {
    const timer = setTimeout(() => {
      stream.destroy();
      reject(new Error(`edge-tts timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    const finish = () => {
      clearTimeout(timer);
      const buf = Buffer.concat(chunks);
      if (buf.length === 0) reject(new Error("edge-tts produced 0 bytes"));
      else resolve(buf);
    };
    stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    stream.on("end", finish);
    stream.on("close", finish);
    stream.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

async function synthFrench(text: string, voice: string): Promise<Buffer> {
  let lastErr: Error | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await synthFrenchOnce(text, voice, 10000);
    } catch (e) {
      lastErr = e as Error;
      console.warn(`[edge-tts] attempt ${attempt} failed: ${lastErr.message}`);
    }
  }
  throw lastErr ?? new Error("edge-tts failed");
}

/**
 * Synthesize speech, routed by language.
 * - "wo" -> Gemini Autonoe (requires GOOGLE_API_KEY)
 * - "fr" -> Microsoft Edge TTS (no key required)
 */
export async function synthesize(
  text: string,
  lang: "fr" | "wo",
  opts?: { wolofVoice?: string; frenchVoice?: string },
): Promise<TtsResult> {
  if (lang === "wo") {
    const voice = opts?.wolofVoice || DEFAULT_WOLOF_VOICE;
    const mp3 = await synthWolof(text, voice);
    return { mp3, voice, engine: "gemini-autonoe" };
  }
  const voice = opts?.frenchVoice || DEFAULT_FRENCH_VOICE;
  const mp3 = await synthFrench(text, voice);
  return { mp3, voice, engine: "edge-tts" };
}

/** Truncate + clean text before TTS: strips markdown, cuts at a sentence boundary. */
export function prepareForTts(text: string, maxChars = 600): string {
  const clean = text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastDot = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
  return lastDot > maxChars / 2 ? slice.slice(0, lastDot + 1) : slice;
}
