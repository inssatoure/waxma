"use client";

import { useRef, useState } from "react";

type Turn = { role: "user" | "assistant"; content: string; lang?: string };

type ApiResponse = {
  error?: string;
  transcript?: string;
  language?: string;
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

export default function VoiceChat() {
  const [state, setState] = useState<"idle" | "recording" | "thinking" | "speaking" | "error">("idle");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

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
        void handleRecordedAudio(new Blob(chunksRef.current, { type: mimeType }), mimeType);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setState("recording");
    } catch {
      setErrorMsg("Micro refusé ou indisponible. Autorisez l'accès au micro.");
      setState("error");
    }
  }

  function stopRecording() {
    mediaRecorderRef.current?.stop();
  }

  async function handleRecordedAudio(blob: Blob, mimeType: string) {
    setState("thinking");
    try {
      const base64 = await blobToBase64(blob);
      const history = turns.slice(-6).map((t) => ({ role: t.role, content: t.content }));
      const res = await fetch("/api/voice/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio: base64, mimeType, history }),
      });
      const data: ApiResponse = await res.json();

      if (data.error === "inaudible") {
        setErrorMsg("Je n'ai pas bien entendu, réessayez.");
        setState("idle");
        return;
      }
      if (data.error || !data.answer) {
        setErrorMsg("Erreur du serveur. Réessayez.");
        setState("error");
        return;
      }

      setTurns((prev) => [
        ...prev,
        { role: "user", content: data.transcript || "", lang: data.language },
        { role: "assistant", content: data.answer || "", lang: data.language },
      ]);

      if (data.audioBase64) {
        setState("speaking");
        const audio = new Audio(`data:audio/mpeg;base64,${data.audioBase64}`);
        audio.onended = () => setState("idle");
        audio.onerror = () => setState("idle");
        await audio.play();
      } else {
        setState("idle");
      }
    } catch {
      setErrorMsg("Erreur réseau. Réessayez.");
      setState("error");
    }
  }

  const isRecording = state === "recording";
  const isBusy = state === "thinking" || state === "speaking";

  return (
    <div className="w-full flex flex-col items-center gap-6">
      <button
        onClick={isRecording ? stopRecording : startRecording}
        disabled={isBusy}
        className={`w-28 h-28 rounded-full flex items-center justify-center text-white font-medium transition-all disabled:opacity-40 ${
          isRecording
            ? "bg-red-500 scale-110 shadow-lg"
            : state === "speaking"
              ? "bg-emerald-500 animate-pulse"
              : state === "thinking"
                ? "bg-amber-500 animate-pulse"
                : "bg-zinc-800 hover:bg-zinc-700 dark:bg-zinc-200 dark:text-black"
        }`}
      >
        {isRecording ? "Stop" : state === "thinking" ? "..." : state === "speaking" ? "🔊" : "🎙️"}
      </button>
      <p className="text-sm text-zinc-500">
        {isRecording
          ? "Enregistrement... appuie pour arrêter"
          : state === "thinking"
            ? "Réflexion..."
            : state === "speaking"
              ? "Réponse en cours..."
              : "Appuie pour parler"}
      </p>
      {errorMsg && <p className="text-sm text-red-500">{errorMsg}</p>}

      <div className="w-full flex flex-col gap-3 mt-4">
        {turns.map((t, i) => (
          <div
            key={i}
            className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm ${
              t.role === "user"
                ? "self-end bg-zinc-800 text-white dark:bg-zinc-200 dark:text-black"
                : "self-start bg-white border border-zinc-200 dark:bg-zinc-900 dark:border-zinc-800"
            }`}
            style={{ alignSelf: t.role === "user" ? "flex-end" : "flex-start" }}
          >
            {t.content}
          </div>
        ))}
      </div>
    </div>
  );
}
