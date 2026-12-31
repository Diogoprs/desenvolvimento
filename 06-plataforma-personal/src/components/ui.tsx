// Estilos e peças pequenas compartilhados pelas telas (alvos de toque de pelo menos 44 px).
export const classeCampo =
  "min-h-11 w-full rounded-lg border border-zinc-400 px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900";
export const classeBotao =
  "min-h-11 rounded-lg bg-zinc-900 px-6 py-3 font-medium text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900";
export const classeBotaoSecundario =
  "min-h-11 rounded-lg border border-zinc-400 px-6 py-3 font-medium hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900";

export function Erro({ texto }: { texto?: string }) {
  return texto ? <p role="alert" className="text-sm text-red-700">{texto}</p> : null;
}

export function Dica({ children, id }: { children: React.ReactNode; id?: string }) {
  return <p id={id} className="text-sm text-zinc-600">{children}</p>;
}
