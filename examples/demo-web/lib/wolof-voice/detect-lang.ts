// Lightweight language hint for TYPED text (no audio to analyze).
// Heuristic only — good enough to pick "wo" vs "fr" for TTS routing on typed
// messages. Looks for common Wolof function words/diacritics.
const WOLOF_MARKERS = [
  "nga", "naa", "dafa", "lañu", "ñu", "moo", "dégg", "jàmm", "jamm", "wax",
  "lekk", "dem", "ndax", "ndaxte", "yow", "man", "bul", "buy", "ñoo", "rekk",
  "baax", "bën", "déet",
];

export function detectTypedLang(text: string): "fr" | "wo" {
  const lower = text.toLowerCase();
  const hits = WOLOF_MARKERS.filter((w) => lower.includes(w)).length;
  return hits >= 1 ? "wo" : "fr";
}
