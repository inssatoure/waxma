"use client";

import { useRef, useState, useEffect } from "react";

type Turn = {
  id: number;
  role: "user" | "assistant";
  content: string;
  viaVoice?: boolean;
  topic?: string;
};

type ApiResponse = {
  error?: string;
  transcript?: string;
  language?: string;
  topic?: string;
  answer?: string;
  audioBase64?: string | null;
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      resolve(result.split(",")[1] || "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

let nextId = 1;

export default function VoiceChat() {
  const [status, setStatus] = useState<"idle" | "recording" | "thinking" | "speaking" | "error">("idle");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [draft, setDraft] = useState("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, status]);

  async function playAnswer(audioBase64: string | null) {
    if (!audioBase64) {
      setStatus("idle");
      return;
    }
    setStatus("speaking");
    const audio = new Audio(`data:audio/mpeg;base64,${audioBase64}`);
    audio.onended = () => setStatus("idle");
    audio.onerror = () => setStatus("idle");
    try {
      await audio.play();
    } catch {
      setStatus("idle");
    }
  }

  function historyPayload() {
    return turns.slice(-6).map((t) => ({ role: t.role, content: t.content }));
  }

  async function sendVoice(blob: Blob, mimeType: string) {
    setStatus("thinking");
    setErrorMsg("");
    try {
      const base64 = await blobToBase64(blob);
      const res = await fetch("/api/voice/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "voice", audio: base64, mimeType, history: historyPayload() }),
      });
      const data: ApiResponse = await res.json();
      await handleResponse(data, true);
    } catch {
      setErrorMsg("Erreur réseau. Réessayez.");
      setStatus("error");
    }
  }

  async function sendText(text: string) {
    setStatus("thinking");
    setErrorMsg("");
    setTurns((prev) => [...prev, { id: nextId++, role: "user", content: text }]);
    try {
      const res = await fetch("/api/voice/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "text", text, history: historyPayload() }),
      });
      const data: ApiResponse = await res.json();
      await handleResponse(data, false);
    } catch {
      setErrorMsg("Erreur réseau. Réessayez.");
      setStatus("error");
    }
  }

  async function handleResponse(data: ApiResponse, addUserTurnFromTranscript: boolean) {
    if (data.error === "inaudible") {
      setErrorMsg("Je n'ai pas bien entendu, réessayez.");
      setStatus("idle");
      return;
    }
    if (data.error || !data.answer) {
      setErrorMsg("Erreur du serveur. Réessayez.");
      setStatus("error");
      return;
    }
    setTurns((prev) => [
      ...prev,
      ...(addUserTurnFromTranscript
        ? [
            {
              id: nextId++,
              role: "user" as const,
              content: data.transcript || "",
              viaVoice: true,
              topic: data.topic,
            },
          ]
        : []),
      { id: nextId++, role: "assistant" as const, content: data.answer || "" },
    ]);
    await playAnswer(data.audioBase64 ?? null);
  }

  async function startRecording() {
    setErrorMsg("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/ogg";
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        void sendVoice(new Blob(chunksRef.current, { type: mimeType }), mimeType);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setStatus("recording");
    } catch {
      setErrorMsg("Micro refusé ou indisponible.");
      setStatus("error");
    }
  }

  function stopRecording() {
    mediaRecorderRef.current?.stop();
  }

  function handleMicClick() {
    if (status === "recording") stopRecording();
    else if (status === "idle" || status === "error") startRecording();
  }

  function handleSend() {
    const text = draft.trim();
    if (!text || status === "thinking" || status === "speaking") return;
    setDraft("");
    void sendText(text);
  }

  const isBusy = status === "thinking" || status === "speaking";
  const isRecording = status === "recording";

  return (
    <div className="w-full max-w-xl flex flex-col h-[calc(100vh-180px)] min-h-[420px] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
        <div className="w-9 h-9 rounded-full bg-emerald-600 flex items-center justify-center text-white text-sm font-semibold">
          WV
        </div>
        <div>
          <div className="text-sm font-medium">Wolof Voice AI</div>
          <div className="text-xs text-zinc-500">
            {status === "recording" && "Enregistrement…"}
            {status === "thinking" && "En train d'écrire…"}
            {status === "speaking" && "🔊 en train de répondre"}
            {(status === "idle" || status === "error") && "en ligne"}
          </div>
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-2 bg-zinc-50/50 dark:bg-black">
        {turns.length === 0 && (
          <p className="text-sm text-zinc-400 text-center mt-10">
            Écris un message ou appuie sur 🎙️ pour parler en wolof ou en français.
          </p>
        )}
        {turns.map((t) => (
          <div
            key={t.id}
            className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm leading-snug ${
              t.role === "user"
                ? "self-end bg-emerald-600 text-white rounded-br-sm"
                : "self-start bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-bl-sm"
            }`}
          >
            {t.viaVoice && <span className="opacity-70 mr-1">🎙️</span>}
            {t.content}
            {t.topic && (
              <div className="mt-1.5 pt-1.5 border-t border-white/20 text-xs opacity-80 flex items-center gap-1">
                📌 {t.topic}
              </div>
            )}
          </div>
        ))}
        {status === "thinking" && (
          <div className="self-start bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-2xl rounded-bl-sm px-3.5 py-2 text-sm text-zinc-400">
            ···
          </div>
        )}
        {errorMsg && <p className="text-xs text-red-500 text-center mt-1">{errorMsg}</p>}
      </div>

      {/* Input bar */}
      <div className="flex items-end gap-2 px-3 py-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder="Écris un message…"
          rows={1}
          disabled={isRecording || isBusy}
          className="flex-1 resize-none rounded-full px-4 py-2 text-sm bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50 max-h-24"
        />
        <button
          onClick={handleMicClick}
          disabled={status === "thinking" || status === "speaking"}
          aria-label="Enregistrer un message vocal"
          className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-white transition-colors disabled:opacity-40 ${
            isRecording ? "bg-red-500 animate-pulse" : "bg-zinc-700 hover:bg-zinc-600 dark:bg-zinc-700"
          }`}
        >
          {isRecording ? "■" : "🎙️"}
        </button>
        <button
          onClick={handleSend}
          disabled={!draft.trim() || isRecording || isBusy}
          aria-label="Envoyer"
          className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center bg-emerald-600 text-white disabled:opacity-30 hover:bg-emerald-500 transition-colors"
        >
          ➤
        </button>
      </div>
    </div>
  );
}
