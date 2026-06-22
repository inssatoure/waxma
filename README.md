# Wolof Voice AI

Open-source speech-to-speech voice AI for **Wolof and French**. Speak, get
transcribed, get answered, hear the answer spoken back — in Wolof or French,
automatically detected.

This is the production architecture behind [SAMADROIT](https://samadroit.com)
(a Senegalese legal assistant) and ADEPME (an SME support bot), stripped of
business logic and packaged so any developer can plug it into their own
application.

## What this is for

There is no production-grade open-source Wolof voice assistant. This repo
fixes that. It gives you a working, tested pipeline — transcription,
language-aware chat, and Wolof/French text-to-speech — as a small SDK with
no framework lock-in.

**It is designed to be embedded into anything that already exists**: an
ERP, a CRM, a government portal, a mobile app, a customer-support widget. You
add one server route, you get a voice feature. You don't rebuild your app
around it.

## Architecture

![Wolof Voice AI architecture](docs/architecture.svg)

```
 Audio in (mic / file)
   │
   ├─ Transcription (cascade)
   │    1. Gemini 2.5-flash multimodal (primary) — detects wo/fr, transcribes
   │       faithfully, extracts topic + key facts (anti-drift breakdown).
   │    2. Groq Whisper Large v3 (fallback) — used if Gemini fails/rate-limits.
   │
   ├─ Understanding & reply
   │    - Voice  → Gemini direct, reads the full breakdown (original + topic +
   │      key facts) and replies natively in the spoken language.
   │    - Typed  → Groq (Llama 3.3 70B, with a model fallback chain).
   │
   └─ Text-to-speech (routed by language)
        - Wolof  → Gemini TTS, "Autonoe" voice (PCM → MP3 via lamejs)
        - French → Microsoft Edge TTS (free, no API key)
```

Everything in `packages/core` runs **server-side only**. No client ever talks
to Gemini/Groq directly — your server holds the keys, the browser only talks
to your own API route.

## Repo layout

```
packages/core/        The SDK: transcribe.ts, llm.ts, tts.ts — provider calls, no UI.
examples/demo-web/     Working speech-to-speech chatbot (Next.js), chat-style UI
                       (text + voice input, voice output). No business logic —
                       pure demo of the pipeline.
docs/architecture.svg  The diagram above.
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

Open `http://localhost:3000` — type a message or press the mic button, speak
in Wolof or French, get a written + spoken answer.

### Where to get the two keys

| Key | Used for | Get it at |
|---|---|---|
| `GOOGLE_API_KEY` | Gemini transcription + Wolof TTS | https://aistudio.google.com/app/apikey — **restrict the key to "Generative Language API"** in Google Cloud Console, unrestricted keys get rate-limited |
| `GROQ_API_KEY` | Chat (Llama 3.3) + Whisper fallback | https://console.groq.com/keys (free tier) |

French TTS (Microsoft Edge TTS) needs no key.

## Integrating into an existing web app, ERP, or CRM

Don't call Gemini/Groq from your frontend. Add one server-side route that
calls `packages/core`:

```ts
import { transcribeAudio, answerVoiceWithGemini, synthesize, prepareForTts, stripMarkdown } from "@wolof-voice-ai/core";

// in your own API route (Express, Next.js, etc.)
const transcription = await transcribeAudio(base64Audio, mimeType);
const lang = transcription.language === "wo" ? "wo" : "fr";
const answer = stripMarkdown(await answerVoiceWithGemini({
  lang,
  wolofOriginal: transcription.original,
  frenchText: transcription.text,
  topic: transcription.topic,
  keyFacts: transcription.keyFacts,
  history: [],
}));
const tts = await synthesize(prepareForTts(answer), lang);
// tts.mp3 is a Buffer — send it back to your client as base64 or a stream.
```

Your existing app's button/UI just records audio, POSTs it to that route, and
plays back the returned MP3. The browser never sees an API key — this is true
whether you embed it in a PHP backend, a mobile app, or any framework: the
contract is just "send audio or text to your own server, get back text +
an MP3."

See `docs/SECURITY.md` for the full reasoning.

## About

Built by **Issa Touré** — AI & Digital Transformation expert based in Dakar,
Senegal. This repo packages the voice pipeline originally built for
SAMADROIT, a Wolof/French legal assistant deployed in production, and ADEPME,
an SME support bot — both built to make public and administrative information
genuinely accessible to Wolof speakers, voice-first.

More at [www.issatoure.com](https://www.issatoure.com).

## License

MIT.
