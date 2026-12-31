import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-6 px-6 py-16 text-center">
      <h1 className="text-4xl font-bold tracking-tight">Treinador e Treinados</h1>
      <p className="text-lg text-zinc-600">
        A vitrine e a agenda do personal trainer, num só lugar.
      </p>
      <Link
        href="/cadastro"
        className="rounded-lg bg-zinc-900 px-6 py-3 font-medium text-white hover:bg-zinc-700"
      >
        Sou personal
      </Link>
    </main>
  );
}
