"use client";

import { useActionState, useState } from "react";
import CampoCep, { type EnderecoCampo } from "@/components/perfil/campo-cep";
import CampoFoto from "@/components/perfil/campo-foto";
import CampoSlug from "@/components/perfil/campo-slug";
import { classeBotao, classeBotaoSecundario, classeCampo, Dica, Erro } from "@/components/ui";
import { telefoneValido } from "@/lib/validacao/telefone";
import { normalizarSlug } from "@/lib/validacao/slug";
import { concluirBoasVindas, type EstadoBoasVindas } from "./actions";
import { useHidratado } from "@/lib/hidratado";

function mascararTelefone(s: string): string {
  const d = s.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d;
  const meio = d.length > 10 ? 7 : 6;
  const base = `(${d.slice(0, 2)}) ${d.slice(2, meio)}`;
  return d.length > meio ? `${base}-${d.slice(meio)}` : base;
}

const TITULOS = ["Quem é você?", "Como os alunos chamam você?", "Seu link na internet"];

export default function Assistente({
  personalId, nomeInicial, host,
}: { personalId: string; nomeInicial: string; host: string }) {
  const hidratado = useHidratado();
  const [estado, acao, pendente] = useActionState<EstadoBoasVindas, FormData>(concluirBoasVindas, {});
  const [passo, setPasso] = useState(0);
  const [nome, setNome] = useState(nomeInicial);
  const [temFoto, setTemFoto] = useState(false);
  const [whatsapp, setWhatsapp] = useState("");
  const [endereco, setEndereco] = useState<EnderecoCampo>({ cep: "", cidade: "", uf: "", bairro: "", lat: "", lng: "" });
  const [slug, setSlug] = useState("");
  const [slugEditado, setSlugEditado] = useState(false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const campos = { ...erros, ...(estado.campos ?? {}) };

  function validar(p: number): Record<string, string> {
    const e: Record<string, string> = {};
    if (p === 0) {
      if (!nome.trim()) e.nome = "Informe seu nome.";
      if (!temFoto) e.foto_url = "Envie uma foto de perfil.";
    }
    if (p === 1) {
      if (!telefoneValido(whatsapp)) e.whatsapp = "WhatsApp inválido. Use o DDD e o número, por exemplo (11) 98765-4321.";
      if (endereco.cep.replace(/\D/g, "").length !== 8) e.cep = "Informe um CEP com 8 números.";
      else if (!endereco.cidade.trim() || endereco.uf.trim().length !== 2) e.cidade = "Informe a cidade e o estado.";
    }
    return e;
  }

  function avancar() {
    const e = validar(passo);
    setErros(e);
    if (Object.keys(e).length > 0) return;
    if (passo === 1 && !slugEditado && slug === "") setSlug(normalizarSlug(nome));
    setPasso(passo + 1);
  }

  const ultimo = passo === TITULOS.length - 1;

  return (
    <form
      action={acao}
      data-hidratado={String(hidratado)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement && !ultimo) {
          e.preventDefault();
          avancar();
        }
      }}
      className="space-y-6"
    >
      <p className="text-sm text-zinc-600" aria-live="polite">Passo {passo + 1} de {TITULOS.length}</p>
      <h2 className="text-2xl font-semibold">{TITULOS[passo]}</h2>

      <div hidden={passo !== 0} className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="nome" className="font-medium">Nome</label>
          <input id="nome" name="nome" value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="name" className={classeCampo} />
          <Dica>Como você quer aparecer para os alunos.</Dica>
          <Erro texto={campos.nome} />
        </div>
        <div>
          <CampoFoto personalId={personalId} valorInicial={null} aoMudar={(url) => setTemFoto(url !== "")} />
          <Erro texto={campos.foto_url} />
        </div>
      </div>

      <div hidden={passo !== 1} className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="whatsapp" className="font-medium">WhatsApp</label>
          <input
            id="whatsapp" name="whatsapp" type="tel" inputMode="tel" autoComplete="tel-national" value={whatsapp}
            onChange={(e) => setWhatsapp(mascararTelefone(e.target.value))} className={classeCampo}
          />
          <Dica>É por aqui que os alunos vão chamar você.</Dica>
          <Erro texto={campos.whatsapp} />
        </div>
        <CampoCep valor={endereco} aoMudar={setEndereco} erros={campos} />
      </div>

      <div hidden={passo !== 2} className="space-y-4">
        <CampoSlug
          valor={slug} aoMudar={(v) => { setSlug(v); setSlugEditado(true); }}
          slugSalvo={null} erro={campos.slug} host={host}
        />
      </div>

      <Erro texto={estado.erro} />

      <div className="flex gap-3">
        {passo > 0 && (
          <button type="button" onClick={() => setPasso(passo - 1)} className={classeBotaoSecundario}>Voltar</button>
        )}
        {/* keys diferentes: se o mesmo botão virasse "submit" no meio do clique, o formulário seria enviado sozinho */}
        {ultimo ? (
          <button key="concluir" type="submit" disabled={pendente} className={`${classeBotao} flex-1`}>
            {pendente ? "Salvando..." : "Concluir"}
          </button>
        ) : (
          <button key="continuar" type="button" onClick={avancar} className={`${classeBotao} flex-1`}>Continuar</button>
        )}
      </div>
    </form>
  );
}

