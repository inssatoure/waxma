export const runtime = "nodejs";
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { transcribeAudio } from "../../../../lib/wolof-voice/transcribe";
import { chat, stripMarkdown } from "../../../../lib/wolof-voice/llm";
import { synthesize, prepareForTts } from "../../../../lib/wolof-voice/tts";
import type { ChatMessage } from "../../../../lib/wolof-voice/types";

type Body = {
  audio: string; // base64
  mimeType: string;
  history?: ChatMessage[];
};

export async function POST(request: Request) {
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  if (!body.audio || !body.mimeType) {
    return NextResponse.json({ error: "missing_audio" }, { status: 400 });
  }

  const transcription = await transcribeAudio(body.audio, body.mimeType);
  if (!transcription.text) {
    return NextResponse.json({ error: "inaudible" }, { status: 200 });
  }

  const lang = transcription.language === "wo" ? "wo" : "fr";
  const history = (body.history || []).slice(-6);

  let answer: string;
  try {
    const raw = await chat(transcription.text, lang, history);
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
    transcript: transcription.original || transcription.text,
    language: transcription.language,
    answer,
    audioBase64,
  });
}
