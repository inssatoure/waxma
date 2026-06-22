export const runtime = "nodejs";
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { transcribeAudio } from "../../../../lib/wolof-voice/transcribe";
import { chat, answerVoiceWithGemini, stripMarkdown } from "../../../../lib/wolof-voice/llm";
import { synthesize, prepareForTts } from "../../../../lib/wolof-voice/tts";
import { detectTypedLang } from "../../../../lib/wolof-voice/detect-lang";
import type { ChatMessage } from "../../../../lib/wolof-voice/types";

type Body =
  | { mode: "voice"; audio: string; mimeType: string; history?: ChatMessage[] }
  | { mode: "text"; text: string; history?: ChatMessage[] };

export async function POST(request: Request) {
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  let text: string;
  let original: string | undefined;
  let language: "fr" | "wo" | "unknown";
  let topic: string | undefined;
  let keyFacts: string[] | undefined;
  const viaVoice = body.mode === "voice";

  if (body.mode === "voice") {
    if (!body.audio || !body.mimeType) {
      return NextResponse.json({ error: "missing_audio" }, { status: 400 });
    }
    const transcription = await transcribeAudio(body.audio, body.mimeType);
    if (!transcription.text) {
      return NextResponse.json({ error: "inaudible" }, { status: 200 });
    }
    text = transcription.text;
    original = transcription.original;
    language = transcription.language;
    topic = transcription.topic;
    keyFacts = transcription.keyFacts;
  } else if (body.mode === "text") {
    if (!body.text || !body.text.trim()) {
      return NextResponse.json({ error: "missing_text" }, { status: 400 });
    }
    text = body.text.trim();
    language = detectTypedLang(text);
  } else {
    return NextResponse.json({ error: "invalid_mode" }, { status: 400 });
  }

  const lang = language === "wo" ? "wo" : "fr";
  const history = (body.history || []).slice(-6);

  let answer: string;
  try {
    const raw = viaVoice
      ? await answerVoiceWithGemini({
          lang,
          wolofOriginal: original,
          frenchText: text,
          topic,
          keyFacts,
          history,
        })
      : await chat(text, lang, history);
    answer = stripMarkdown(raw);
  } catch (err) {
    console.error("[chat] failed:", (err as Error).message);
    return NextResponse.json({ error: "chat_failed" }, { status: 200 });
  }

  let audioBase64: string | null = null;
  try {
    const tts = await synthesize(prepareForTts(answer), lang);
    audioBase64 = tts.mp3.toString("base64");
  } catch (err) {
    console.warn("[tts] failed, returning text only:", (err as Error).message);
  }

  return NextResponse.json({
    transcript: original || text,
    language,
    topic,
    answer,
    audioBase64,
  });
}
