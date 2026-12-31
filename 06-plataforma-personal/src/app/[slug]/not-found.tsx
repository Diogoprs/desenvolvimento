import Link from "next/link";

export default function NaoEncontrado() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <h1 className="text-3xl font-bold">Perfil não encontrado</h1>
      <p className="text-zinc-700">
        Não achamos nenhum personal com este link. Ele pode ter mudado ou ainda não estar publicado.
      </p>
      <Link href="/" className="min-h-11 rounded-lg bg-zinc-900 px-6 py-3 font-medium text-white hover:bg-zinc-700">
        Ir para o início
      </Link>
    </main>
  );
}
