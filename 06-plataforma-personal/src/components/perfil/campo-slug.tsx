"use client";

import { useEffect, useRef, useState } from "react";
import { verificarSlug, type EstadoSlug } from "@/app/painel/perfil/actions";
import { classeCampo, Dica, Erro } from "@/components/ui";
import { normalizarSlug } from "@/lib/validacao/slug";

/** Limpa enquanto digita, mas deixa o hífen no fim para dar para escrever "maria-silva". */
function limparDigitacao(s: string): string {
  return s
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-{2,}/g, "-").replace(/^-+/, "");
}

export default function CampoSlug({
  valor, aoMudar, slugSalvo, erro, host,
}: {
  valor: string;
  aoMudar: (v: string) => void;
  /** Link que já está gravado (para avisar quando a pessoa troca). */
  slugSalvo: string | null;
  erro?: string;
  host: string;
}) {
  const [resultado, setResultado] = useState<{ para: string; r: EstadoSlug } | null>(null);
  const ultima = useRef(0);
  const normalizado = normalizarSlug(valor);

  useEffect(() => {
    if (normalizado === "") return;
    const chamada = ++ultima.current;
    const espera = setTimeout(async () => {
      const r = await verificarSlug(normalizado).catch(
        (): EstadoSlug => ({ estado: "invalido", mensagem: "Não deu para verificar o link agora. Tente de novo." }),
      );
      if (chamada === ultima.current) setResultado({ para: normalizado, r });
    }, 400);
    return () => clearTimeout(espera);
  }, [normalizado]);

  const atual = resultado && resultado.para === normalizado ? resultado.r : null;
  const trocando = slugSalvo !== null && slugSalvo !== "" && normalizado !== slugSalvo;

  return (
    <div className="space-y-1">
      <label htmlFor="slug" className="font-medium">Link do perfil</label>
      <div className="flex min-w-0 items-center gap-1">
        <span className="shrink-0 text-sm text-zinc-600">{host}/</span>
        <input
          id="slug" name="slug" value={valor} autoComplete="off" autoCapitalize="none" spellCheck={false}
          onChange={(e) => aoMudar(limparDigitacao(e.target.value))}
          onBlur={() => aoMudar(normalizado)}
          aria-describedby="slug-dica" className={`${classeCampo} min-w-0`}
        />
      </div>
      <div id="slug-dica" aria-live="polite" className="space-y-1">
        {normalizado === "" ? <Dica>Esse é o endereço que você divulga, por exemplo no Instagram.</Dica> : null}
        {atual?.estado === "disponivel" && <p className="text-sm text-green-800">Link disponível.</p>}
        {atual?.estado === "em_uso" && <p className="text-sm text-red-700">Esse link já está em uso. Escolha outro.</p>}
        {atual?.estado === "invalido" && <p className="text-sm text-red-700">{atual.mensagem}</p>}
        {trocando && (
          <p className="text-sm text-amber-800">
            Atenção: se você salvar, o link antigo vai parar de funcionar. Quem já recebeu
            {" "}<strong>{host}/{slugSalvo}</strong> não vai conseguir abrir.
          </p>
        )}
      </div>
      <Erro texto={erro} />
    </div>
  );
}
