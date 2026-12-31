"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica, Erro } from "@/components/ui";
import { reduzirImagem } from "@/lib/imagem/reduzir";
import { criarClienteNavegador } from "@/lib/supabase/browser";
import { apagarFoto, desfazerFoto, moverFoto, reservarFoto, salvarLegenda } from "./actions";
import { useHidratado } from "@/lib/hidratado";

export type FotoDaLista = { id: string; url: string; legenda: string; liberado: boolean };

const MSG_NAO_IMAGEM = "Escolha um arquivo de imagem.";

export default function ListaFotos({ fotos, noLimite }: { fotos: FotoDaLista[]; noLimite: boolean }) {
  const hidratado = useHidratado();
  const router = useRouter();
  const entrada = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [, comecar] = useTransition();

  async function enviar(arquivo: File): Promise<boolean> {
    let imagem: Blob;
    try {
      imagem = await reduzirImagem(arquivo);
    } catch {
      setErro(MSG_NAO_IMAGEM);
      return false;
    }
    const webp = imagem.type === "image/webp";
    // 1) reserva a vaga (o banco confere o limite); 2) envia o arquivo; 3) se falhar, desfaz a reserva.
    const reserva = await reservarFoto(webp ? "webp" : "jpg");
    if (!reserva.id || !reserva.caminho) {
      setErro(reserva.erro ?? "Não deu para enviar a foto. Tente de novo.");
      return false;
    }
    const { error } = await criarClienteNavegador()
      .storage.from("portfolio")
      .upload(reserva.caminho, imagem, { contentType: webp ? "image/webp" : "image/jpeg", cacheControl: "3600" });
    if (error) {
      await desfazerFoto(reserva.id);
      setErro("Não deu para enviar a foto. Tente de novo.");
      return false;
    }
    return true;
  }

  async function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivos = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (arquivos.length === 0) return;
    setErro("");
    setEnviando(true);
    for (const arquivo of arquivos) {
      if (!(await enviar(arquivo))) break;
    }
    setEnviando(false);
    router.refresh();
  }

  function rodar(acao: () => Promise<{ erro?: string }>) {
    setErro("");
    comecar(async () => {
      const r = await acao();
      if (r.erro) setErro(r.erro);
      router.refresh();
    });
  }

  const desativado = noLimite || enviando;

  return (
    <div data-hidratado={String(hidratado)} className="space-y-6">
      <div className="space-y-2">
        <label className={`${classeBotao} inline-block cursor-pointer text-center ${desativado ? "pointer-events-none opacity-60" : ""}`}>
          {enviando ? "Enviando..." : "Enviar fotos"}
          <input
            ref={entrada} type="file" accept="image/*" multiple onChange={escolher}
            disabled={desativado} aria-label="Enviar fotos" className="sr-only"
          />
        </label>
        <Dica>JPG, PNG ou WebP. A foto é reduzida antes de enviar.</Dica>
        <Erro texto={erro} />
      </div>

      {fotos.length === 0 ? (
        <p className="text-zinc-600">Você ainda não enviou fotos.</p>
      ) : (
        <ul className="space-y-4">
          {fotos.map((f, i) => (
            <CartaoFoto
              key={`${f.id}-${f.legenda}`} foto={f} primeira={i === 0} ultima={i === fotos.length - 1}
              aoMover={(s) => rodar(() => moverFoto(f.id, s))}
              aoApagar={() => rodar(() => apagarFoto(f.id))}
              aoSalvar={(l) => rodar(() => salvarLegenda(f.id, l))}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function CartaoFoto({
  foto, primeira, ultima, aoMover, aoApagar, aoSalvar,
}: {
  foto: FotoDaLista; primeira: boolean; ultima: boolean;
  aoMover: (s: "subir" | "descer") => void; aoApagar: () => void; aoSalvar: (l: string) => void;
}) {
  const [legenda, setLegenda] = useState(foto.legenda);
  const [confirmando, setConfirmando] = useState(false);
  const idCampo = `legenda-${foto.id}`;

  return (
    <li data-testid="foto" className="space-y-3 rounded-xl border border-zinc-300 p-3 sm:flex sm:gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={foto.url} alt={foto.legenda || "Foto do portfólio"}
        className={`aspect-4/3 w-full rounded-lg border border-zinc-200 object-cover sm:w-48 ${foto.liberado ? "" : "opacity-50"}`}
      />
      <div className="flex-1 space-y-3">
        {!foto.liberado && (
          <p className="inline-block rounded bg-red-100 px-2 py-1 text-sm font-medium text-red-800">
            Bloqueada: acima do limite do plano
          </p>
        )}
        <div className="space-y-1">
          <label htmlFor={idCampo} className="text-sm font-medium">Legenda</label>
          <div className="flex gap-2">
            <input
              id={idCampo} className={classeCampo} value={legenda} maxLength={200}
              onChange={(e) => setLegenda(e.target.value)} placeholder="Ex.: Aula de funcional ao ar livre"
            />
            <button type="button" className={classeBotaoSecundario} onClick={() => aoSalvar(legenda)} disabled={legenda.trim() === foto.legenda}>
              Salvar
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={classeBotaoSecundario} disabled={primeira} onClick={() => aoMover("subir")} aria-label="Subir foto">Subir</button>
          <button type="button" className={classeBotaoSecundario} disabled={ultima} onClick={() => aoMover("descer")} aria-label="Descer foto">Descer</button>
          {confirmando ? (
            <>
              <button type="button" className={classeBotao} onClick={aoApagar}>Confirmar</button>
              <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmando(false)}>Cancelar</button>
            </>
          ) : (
            <button type="button" className={classeBotaoSecundario} onClick={() => setConfirmando(true)} aria-label="Apagar foto">Apagar</button>
          )}
        </div>
      </div>
    </li>
  );
}
