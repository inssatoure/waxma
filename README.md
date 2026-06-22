# Wolof Voice AI

Open-source speech-to-speech voice AI for **Wolof and French**. Speak, get
transcribed, get answered, hear the answer spoken back — in Wolof or French,
automatically detected.

This is the architecture behind [SAMADROIT](https://samadroit.com) (legal
assistant) and ADEPME (SME support bot), stripped of business logic and
packaged so anyone can plug it into their own app.

## Why this exists

There is no production-grade open Wolof voice assistant. This repo gives you
the working pipeline — transcription, chat, and Wolof text-to-speech — as a
small, dependency-light SDK you drop into an existing web app, or run as a
standalone demo.

## Architecture

```
 Audio in (mic / file)
   │
   ├─ Transcription (cascade)
   │    1. Gemini 2.5-flash multimodal (primary) — detects wo/fr, transcribes,
   │       handles Wolof/French code-switching natively.
   │    2. Groq Whisper Large v3 (fallback) — used if Gemini fails/rate-limits.
   │
   ├─ Chat (Groq — Llama 3.3 70B, with model fallback chain)
   │    Responds in the detected language. No markdown (gets read aloud).
   │
   └─ Text-to-speech (routed by language)
        - Wolof  → Gemini TTS, "Autonoe" voice (PCM → MP3 via lamejs)
        - French → Microsoft Edge TTS (free, no API key)
```

Everything in `packages/core` runs **server-side only**. No client ever talks
to Gemini/Groq directly — your server holds the keys.

## Repo layout

```
packages/core/        The SDK: transcribe.ts, llm.ts, tts.ts — provider calls, no UI.
examples/demo-web/     Working speech-to-speech chatbot (Next.js). Push-to-talk,
                       no business knowledge base — pure demo of the pipeline.
docs/SECURITY.md       Why keys must never reach the browser, and how to wire
                       this into an app you already have (ERP, CRM, etc).
```

There is intentionally **no Telegram or WhatsApp integration** here — this repo
is the voice engine only. Wire it into your own channel.

## Quick start — run the demo

```bash
cd examples/demo-web
npm install
cp .env.local.example .env.local
# fill in GOOGLE_API_KEY and GROQ_API_KEY in .env.local
npm run dev
```

Open `http://localhost:3000`, press the mic button, speak in Wolof or
French, listen to the answer.

### Where to get the two keys

| Key | Used for | Get it at |
|---|---|---|
| `GOOGLE_API_KEY` | Gemini transcription + Wolof TTS | https://aistudio.google.com/app/apikey |
| `GROQ_API_KEY` | Chat (Llama 3.3) + Whisper fallback | https://console.groq.com/keys (free tier) |

French TTS (Microsoft Edge TTS) needs no key.

## Integrating into an existing web app (ERP, CRM, ...)

Don't call Gemini/Groq from your frontend. Add one server-side route that
calls `packages/core`:

```ts
import { transcribeAudio, chat, synthesize, prepareForTts, stripMarkdown } from "@wolof-voice-ai/core";

// in your own API route (Express, Next.js, etc.)
const transcription = await transcribeAudio(base64Audio, mimeType);
const lang = transcription.language === "wo" ? "wo" : "fr";
const answer = stripMarkdown(await chat(transcription.text, lang));
const tts = await synthesize(prepareForTts(answer), lang);
// tts.mp3 is a Buffer — send it back to your client as base64 or a stream.
```

Your existing app's button/UI just records audio, POSTs it to that route, and
plays back the returned MP3. The browser never sees an API key.

See `docs/SECURITY.md` for the full reasoning and a widget-embed pattern.

## License

MIT.
