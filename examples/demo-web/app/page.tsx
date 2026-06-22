import VoiceChat from "./VoiceChat";

export default function Home() {
  return (
    <div className="flex flex-col flex-1 items-center bg-zinc-50 font-sans dark:bg-black">
      <main className="flex flex-1 w-full max-w-xl flex-col items-center py-10 px-6">
        <h1 className="text-2xl font-semibold text-center mb-1">Wolof Voice AI</h1>
        <p className="text-sm text-zinc-500 text-center mb-8">
          Démo speech-to-speech — appuie, parle en wolof ou en français, écoute la réponse.
        </p>
        <VoiceChat />
      </main>
    </div>
  );
}
