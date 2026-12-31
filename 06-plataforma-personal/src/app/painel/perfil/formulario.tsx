"use client";

import { useActionState, useState } from "react";
import CampoCep, { type EnderecoCampo } from "@/components/perfil/campo-cep";
import CampoEspecialidades from "@/components/perfil/campo-especialidades";
import CampoFoto from "@/components/perfil/campo-foto";
import CampoSlug from "@/components/perfil/campo-slug";
import { classeBotao, classeCampo, Dica, Erro } from "@/components/ui";
import type { PerfilPersonal } from "@/lib/perfil/tipos";
import { salvarPerfil, type EstadoPerfil } from "./actions";
import { useHidratado } from "@/lib/hidratado";

function mascararTelefone(s: string): string {
  const d = s.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d;
  const meio = d.length > 10 ? 7 : 6;
  const base = `(${d.slice(0, 2)}) ${d.slice(2, meio)}`;
  return d.length > meio ? `${base}-${d.slice(meio)}` : base;
}

const OPCOES_ATENDIMENTO = [
  { valor: "presencial", rotulo: "Presencial" },
  { valor: "online", rotulo: "Online" },
  { valor: "academia", rotulo: "Em academia" },
] as const;

export default function FormularioPerfil({ perfil, host }: { perfil: PerfilPersonal; host: string }) {
  const hidratado = useHidratado();
  const [estado, acao, pendente] = useActionState<EstadoPerfil, FormData>(salvarPerfil, {});
  const [whatsapp, setWhatsapp] = useState(mascararTelefone(perfil.whatsapp ?? ""));
  const [slug, setSlug] = useState(perfil.slug ?? "");
  const [endereco, setEndereco] = useState<EnderecoCampo>({
    cep: perfil.cep ? `${perfil.cep.slice(0, 5)}-${perfil.cep.slice(5)}` : "",
    cidade: perfil.cidade ?? "", uf: perfil.uf ?? "", bairro: perfil.bairro ?? "",
    lat: perfil.lat === null ? "" : String(perfil.lat), lng: perfil.lng === null ? "" : String(perfil.lng),
  });
  const campos = estado.campos ?? {};

  return (
    <form action={acao} data-hidratado={String(hidratado)} className="space-y-6">
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Sobre você</h2>
        <div className="space-y-1">
          <label htmlFor="nome" className="font-medium">Nome</label>
          <input id="nome" name="nome" defaultValue={perfil.nome ?? ""} autoComplete="name" className={classeCampo} />
          <Erro texto={campos.nome} />
        </div>
        <CampoFoto personalId={perfil.id} valorInicial={perfil.foto_url} />
        <Erro texto={campos.foto_url} />
        <CampoSlug valor={slug} aoMudar={setSlug} slugSalvo={perfil.slug} erro={campos.slug} host={host} />
        <div className="space-y-1">
          <label htmlFor="sobre" className="font-medium">Sobre mim</label>
          <textarea id="sobre" name="sobre" rows={4} defaultValue={perfil.sobre ?? ""} className={classeCampo} />
          <Dica>Conte sua experiência e como você ajuda os alunos.</Dica>
          <Erro texto={campos.sobre} />
        </div>
        <div className="space-y-1">
          <label htmlFor="como_treino" className="font-medium">Como eu treino</label>
          <textarea id="como_treino" name="como_treino" rows={3} defaultValue={perfil.como_treino ?? ""} className={classeCampo} />
          <Dica>Opcional. Explique seu método em poucas linhas.</Dica>
        </div>
        <CampoEspecialidades inicial={perfil.especialidades} erro={campos.especialidades} />
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Contato e local</h2>
        <div className="space-y-1">
          <label htmlFor="whatsapp" className="font-medium">WhatsApp</label>
          <input
            id="whatsapp" name="whatsapp" type="tel" inputMode="tel" autoComplete="tel-national" value={whatsapp}
            onChange={(e) => setWhatsapp(mascararTelefone(e.target.value))} className={classeCampo}
          />
          <Erro texto={campos.whatsapp} />
        </div>
        <div className="space-y-1">
          <label htmlFor="instagram" className="font-medium">Instagram</label>
          <input id="instagram" name="instagram" defaultValue={perfil.instagram ?? ""} placeholder="@seuperfil" autoCapitalize="none" className={classeCampo} />
          <Dica>Opcional.</Dica>
        </div>
        <CampoCep valor={endereco} aoMudar={setEndereco} erros={campos} />
        <div className="space-y-1">
          <label htmlFor="regiao" className="font-medium">Região onde atende</label>
          <input id="regiao" name="regiao" defaultValue={perfil.regiao ?? ""} placeholder="Ex.: Zona Sul e Centro" className={classeCampo} />
          <Dica>Opcional.</Dica>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Atendimento e preço</h2>
        <fieldset className="space-y-2">
          <legend className="font-medium">Formas de atendimento</legend>
          {OPCOES_ATENDIMENTO.map((o) => (
            <label key={o.valor} className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox" name="atendimento" value={o.valor} className="size-5"
                defaultChecked={perfil.atendimento.includes(o.valor)}
              />
              {o.rotulo}
            </label>
          ))}
        </fieldset>
        <div className="space-y-1">
          <label htmlFor="preco_aula" className="font-medium">Preço da aula (R$)</label>
          <input
            id="preco_aula" name="preco_aula" inputMode="decimal" className={classeCampo}
            defaultValue={perfil.preco_aula === null ? "" : String(perfil.preco_aula).replace(".", ",")}
          />
          <Erro texto={campos.preco_aula} />
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" name="preco_a_partir" className="size-5" defaultChecked={perfil.preco_a_partir} />
            Mostrar como &quot;a partir de&quot;
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="duracao_padrao_min" className="font-medium">Duração da aula (min)</label>
            <input id="duracao_padrao_min" name="duracao_padrao_min" inputMode="numeric" defaultValue={perfil.duracao_padrao_min} className={classeCampo} />
            <Erro texto={campos.duracao_padrao_min} />
          </div>
          <div className="space-y-1">
            <label htmlFor="cancelamento_horas" className="font-medium">Cancelar com (horas)</label>
            <input id="cancelamento_horas" name="cancelamento_horas" inputMode="numeric" defaultValue={perfil.cancelamento_horas} className={classeCampo} />
            <Erro texto={campos.cancelamento_horas} />
          </div>
        </div>
      </section>

      <div className="space-y-2">
        <Erro texto={estado.erro} />
        {estado.ok && <p role="status" className="text-sm text-green-800">Perfil salvo.</p>}
        <button type="submit" disabled={pendente} className={`${classeBotao} w-full sm:w-auto`}>
          {pendente ? "Salvando..." : "Salvar perfil"}
        </button>
      </div>
    </form>
  );
}
