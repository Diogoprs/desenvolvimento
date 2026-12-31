"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Erro } from "@/components/ui";
import { apagarTreino, criarTreino } from "./actions";
import { useHidratado } from "@/lib/hidratado";

export type TreinoDaLista = { id: string; titulo: string; rascunho: boolean; nivel: string; liberado: boolean };

const NIVEIS: Record<string, string> = { iniciante: "Iniciante", intermediario: "Intermediário", avancado: "Avançado" };

export default function ListaTreinos({ treinos, noLimite }: { treinos: TreinoDaLista[]; noLimite: boolean }) {
  const hidratado = useHidratado();
  const router = useRouter();
  const [titulo, setTitulo] = useState("");
  const [erro, setErro] = useState("");
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [pendente, comecar] = useTransition();

  function criar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    comecar(async () => {
      const r = await criarTreino(titulo);
      if (r.erro || !r.id) { setErro(r.erro ?? "Não deu para criar o treino."); return; }
      router.push(`/painel/treinos/${r.id}`);
    });
  }

  function apagar(id: string) {
    setErro("");
    comecar(async () => {
      const r = await apagarTreino(id);
      if (r.erro) setErro(r.erro);
      setConfirmando(null);
      router.refresh();
    });
  }

  return (
    <div data-hidratado={String(hidratado)} className="space-y-6">
      {!noLimite && (
        <form onSubmit={criar} className="space-y-3 rounded-xl border border-zinc-300 p-4" noValidate>
          <h3 className="text-lg font-semibold">Novo treino pronto</h3>
          <div className="space-y-1">
            <label htmlFor="titulo-novo" className="font-medium">Título do treino</label>
            <input id="titulo-novo" className={classeCampo} value={titulo} maxLength={160}
              onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Iniciante em casa" />
          </div>
          <button type="submit" className={classeBotao} disabled={pendente}>Criar treino</button>
        </form>
      )}
      <Erro texto={erro} />
      {treinos.length === 0 ? (
        <p className="text-zinc-600">Você ainda não criou treinos prontos.</p>
      ) : (
        <ul className="space-y-3">
          {treinos.map((t) => (
            <li key={t.id} data-testid="treino" className="space-y-2 rounded-xl border border-zinc-300 p-4">
              {!t.liberado && (
                <p className="inline-block rounded bg-red-100 px-2 py-1 text-sm font-medium text-red-800">
                  Bloqueado: acima do limite do plano
                </p>
              )}
              <p className="text-lg font-semibold">{t.titulo}</p>
              <p className="text-sm text-zinc-600">
                {[t.rascunho ? "Rascunho" : "Publicado", NIVEIS[t.nivel]].filter(Boolean).join(" · ")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Link href={`/painel/treinos/${t.id}`} className={`${classeBotaoSecundario} inline-block`}
                  aria-label={`Editar ${t.titulo}`}>Editar</Link>
                {confirmando === t.id ? (
                  <>
                    <button type="button" className={classeBotao} onClick={() => apagar(t.id)}>Confirmar</button>
                    <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmando(null)}>Cancelar</button>
                  </>
                ) : (
                  <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmando(t.id)}
                    aria-label={`Apagar ${t.titulo}`}>Apagar</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
