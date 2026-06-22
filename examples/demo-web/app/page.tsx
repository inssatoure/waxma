import VoiceChat from "./VoiceChat";

export default function Home() {
  return (
    <div className="flex flex-col flex-1 items-center bg-zinc-50 font-sans dark:bg-black">
      <main className="flex flex-1 w-full max-w-xl flex-col items-center py-6 px-4">
        <VoiceChat />
      </main>
    </div>
  );
}
