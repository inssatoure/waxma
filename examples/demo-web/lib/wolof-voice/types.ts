export type Lang = "fr" | "wo" | "unknown";

export type TranscriptionResult = {
  /** Text to use downstream for chat/RAG — French if language is "wo" (translated), original text if "fr". */
  text: string;
  language: Lang;
  /** If language === "wo", the original Wolof transcription before translation. */
  original?: string;
  /** Topic of the message in 3-7 French words, e.g. "présentation personnelle". */
  topic?: string;
  /** 0-4 short factual statements extracted from the message, in French. */
  keyFacts?: string[];
};

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type TtsResult = {
  mp3: Buffer;
  voice: string;
  /** Which engine produced the audio. */
  engine: "gemini-autonoe" | "edge-tts";
};
