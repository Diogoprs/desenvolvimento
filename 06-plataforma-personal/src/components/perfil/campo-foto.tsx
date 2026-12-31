"use client";

import { useState } from "react";
import { classeBotaoSecundario, Dica, Erro } from "@/components/ui";
import { reduzirImagem } from "@/lib/imagem/reduzir";
import { criarClienteNavegador } from "@/lib/supabase/browser";

/** Escolhe a foto, reduz no navegador e envia para avatares/{id}/perfil.webp. Devolve a URL no campo foto_url. */
export default function CampoFoto({
  personalId, valorInicial, aoMudar,
}: { personalId: string; valorInicial: string | null; aoMudar?: (url: string) => void }) {
  const [url, setUrl] = useState(valorInicial ?? "");
  const [estado, setEstado] = useState<"parado" | "enviando" | "enviada">("parado");
  const [erro, setErro] = useState("");

  async function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    if (!arquivo) return;
    setErro("");
    setEstado("enviando");
    try {
      const imagem = await reduzirImagem(arquivo, 800);
      const webp = imagem.type === "image/webp";
      const caminho = `${personalId}/perfil.${webp ? "webp" : "jpg"}`;
      const supabase = criarClienteNavegador();
      const { error } = await supabase.storage
        .from("avatares")
        .upload(caminho, imagem, { upsert: true, contentType: webp ? "image/webp" : "image/jpeg", cacheControl: "3600" });
      if (error) throw error;
      const { data } = supabase.storage.from("avatares").getPublicUrl(caminho);
      const nova = `${data.publicUrl}?v=${Date.now()}`;
      setUrl(nova);
      aoMudar?.(nova);
      setEstado("enviada");
    } catch (err) {
      setEstado("parado");
      setErro(
        err instanceof Error && err.message === "NAO_E_IMAGEM"
          ? "Esse arquivo não é uma imagem. Escolha uma foto (JPG, PNG ou WebP)."
          : "Não deu para enviar a foto. Tente de novo.",
      );
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor="foto" className="font-medium">Foto de perfil</label>
      <div className="flex items-center gap-4">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="Sua foto de perfil" className="size-20 rounded-full border border-zinc-300 object-cover" />
        ) : (
          <div aria-hidden className="size-20 rounded-full border border-dashed border-zinc-400 bg-zinc-100" />
        )}
        <label className={`${classeBotaoSecundario} cursor-pointer text-center`}>
          {url ? "Trocar foto" : "Escolher foto"}
          <input
            id="foto" type="file" accept="image/*" onChange={escolher}
            disabled={estado === "enviando"} className="sr-only"
          />
        </label>
      </div>
      <input type="hidden" name="foto_url" value={url} />
      {estado === "enviando" && <Dica>Enviando a foto...</Dica>}
      {estado === "enviada" && <Dica>Foto enviada.</Dica>}
      <Erro texto={erro} />
    </div>
  );
}
