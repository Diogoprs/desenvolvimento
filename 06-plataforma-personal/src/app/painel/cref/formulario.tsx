"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { classeBotao, classeCampo, Dica, Erro } from "@/components/ui";
import { useHidratado } from "@/lib/hidratado";
import { reduzirImagem } from "@/lib/imagem/reduzir";
import { criarClienteNavegador } from "@/lib/supabase/browser";
import { UFS } from "@/lib/validacao/cref";
import { enviarCref } from "./actions";

export default function FormularioCref({
  personalId, numeroInicial, ufInicial, verificado,
}: { personalId: string; numeroInicial: string; ufInicial: string; verificado: boolean }) {
  const hidratado = useHidratado();
  const router = useRouter();
  const [numero, setNumero] = useState(numeroInicial);
  const [uf, setUf] = useState(ufInicial);
  const [foto, setFoto] = useState<File | null>(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    if (!numero.trim()) return setErro("Informe o número do CREF.");
    if (!foto) return setErro("Escolha a foto da carteira do CREF.");
    setEnviando(true);
    try {
      let imagem: Blob;
      try {
        imagem = await reduzirImagem(foto);
      } catch {
        return setErro("Escolha um arquivo de imagem.");
      }
      const webp = imagem.type === "image/webp";
      const caminho = `${personalId}/${crypto.randomUUID()}.${webp ? "webp" : "jpg"}`;
      const { error } = await criarClienteNavegador()
        .storage.from("cref")
        .upload(caminho, imagem, { contentType: webp ? "image/webp" : "image/jpeg" });
      if (error) return setErro("Não deu para enviar a foto. Tente de novo.");
      const r = await enviarCref(numero, uf, caminho);
      if (r.erro) return setErro(r.erro);
      setFoto(null);
      router.refresh();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form data-hidratado={String(hidratado)} onSubmit={enviar} noValidate className="space-y-4 rounded-xl border border-zinc-300 p-4">
      <h2 className="text-xl font-semibold">{numeroInicial ? "Enviar de novo" : "Enviar CREF"}</h2>
      {verificado && <Dica>Se você enviar de novo, o CREF volta para análise e o selo some até a nova conferência.</Dica>}
      <div className="space-y-1">
        <label htmlFor="cref-numero" className="block font-medium">Número do CREF</label>
        <input
          id="cref-numero" value={numero} onChange={(e) => setNumero(e.target.value)}
          placeholder="123456-G" autoComplete="off" aria-describedby="dica-numero" className={classeCampo}
        />
        <Dica id="dica-numero">Até 6 números, com a letra G ou P se tiver. Exemplo: 123456-G.</Dica>
      </div>
      <div className="space-y-1">
        <label htmlFor="cref-uf" className="block font-medium">Estado do CREF (opcional)</label>
        <select id="cref-uf" value={uf} onChange={(e) => setUf(e.target.value)} aria-describedby="dica-uf" className={classeCampo}>
          <option value="">Não informar</option>
          {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
        <Dica id="dica-uf">Ajuda o administrador a conferir mais rápido.</Dica>
      </div>
      <div className="space-y-1">
        <label htmlFor="cref-foto" className="block font-medium">Foto da carteira do CREF (frente)</label>
        <input
          id="cref-foto" type="file" accept="image/*" aria-describedby="dica-foto"
          onChange={(e) => setFoto(e.target.files?.[0] ?? null)} className={classeCampo}
        />
        <Dica id="dica-foto">Só você e a equipe da plataforma veem esta foto. Ela nunca vai para a página pública.</Dica>
      </div>
      <Erro texto={erro} />
      <button type="submit" disabled={enviando} className={`${classeBotao} w-full sm:w-auto`}>
        {enviando ? "Enviando..." : "Enviar para conferência"}
      </button>
    </form>
  );
}
