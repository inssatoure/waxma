# Security model

## Rule: API keys never leave your server

`packages/core` (`transcribe.ts`, `llm.ts`, `tts.ts`) calls Gemini and Groq
directly using `process.env.GOOGLE_API_KEY` / `process.env.GROQ_API_KEY`.
These modules are designed to run **only** in a Node.js server context
(Next.js route handler, Express endpoint, serverless function — anything
that isn't a browser).

Never:
- import `packages/core` from client-side React/Vue/etc. code
- expose `GOOGLE_API_KEY` or `GROQ_API_KEY` as `NEXT_PUBLIC_*` or any
  client-bundled env var
- return raw provider responses to the browser if they could leak quota/key
  metadata

Always:
- keep `.env.local` (or your platform's secret store) out of git — already
  covered by `.gitignore` (`.env*`)
- put one thin server route between your UI and `packages/core`:
  browser → your server route → Gemini/Groq → your server route → browser

## Embedding in an existing web app

Pattern: a single POST endpoint that accepts `{ audio: base64, mimeType }`
and returns `{ transcript, answer, audioBase64 }`. Your existing app's
frontend (ERP, CRM, whatever) only needs:

1. A button that records audio (`MediaRecorder` in the browser)
2. A `fetch()` to your own `/api/voice/turn` endpoint — not to Gemini/Groq
3. Code to play the returned `audioBase64` MP3

This means the voice feature can be dropped into any existing authenticated
app without touching its existing auth or exposing new secrets to it — the
new endpoint just needs the same two env vars as the demo.

## Rate limiting

`examples/demo-web` ships without rate limiting (it's a local demo). If you
deploy a public-facing version, add a per-IP or per-session limit on the
`/api/voice/turn` route — both Gemini and Groq have token quotas, and an
unthrottled public page can exhaust them quickly.
