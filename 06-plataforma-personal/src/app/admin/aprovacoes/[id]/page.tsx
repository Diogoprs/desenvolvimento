import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Erro } from "@/components/ui";
import { exigirAdmin } from "@/lib/auth";
import { mensagemDeErro } from "@/lib/erros";
import type { SituacaoCadastro } from "@/lib/perfil/tipos";
import type { PerfilPublico } from "@/lib/publico/carregar";
import { criarClienteServidor } from "@/lib/supabase/server";
import { mascararCpf } from "@/lib/validacao/cadastro";
import { rotuloCref } from "@/lib/validacao/cref";
import PerfilView from "../../../[slug]/perfil-view";
import { BlocoCref, Decisao, type DadosCref } from "./decisao";

export const metadata = { title: "Cadastro em análise | Administração" };

type Detalhe = {
  situacao_cadastro: SituacaoCadastro; situacao_motivo: string | null; analise_pedida_em: string | null;
  faltando: string[]; cpf: string; cref_numero: string | null; cref_uf: string | null;
  cref_status: DadosCref["status"]; cref_motivo: string | null; cref_foto_path: string | null; cref_enviado_em: string | null;
  previa: PerfilPublico;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
const ROTULO_SITUACAO: Record<SituacaoCadastro, string> = { em_analise: "Em análise", ativo: "Ativo", desativado: "Desativado", encerrado: "Encerrado" };

async function Conteudo({ id }: { id: string }) {
  await exigirAdmin();
  if (!UUID.test(id)) notFound();
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("admin_cadastro_detalhe", { p_personal: id });
  if (error) return <Erro texto={mensagemDeErro(error)} />;
  if (!data) notFound();
  const d = data as Detalhe;
  const p = d.previa;

  // URL assinada de 10 minutos com a sessão do admin (a política do bucket libera a leitura).
  const fotoUrl = d.cref_foto_path
    ? (await supabase.storage.from("cref").createSignedUrl(d.cref_foto_path, 600)).data?.signedUrl ?? null
    : null;
  const cref: DadosCref = {
    rotulo: d.cref_numero ? rotuloCref(d.cref_numero, d.cref_uf) : null,
    status: d.cref_status, motivo: d.cref_motivo, fotoUrl, enviadoEmIso: d.cref_enviado_em,
  };
  const emAnalise = d.situacao_cadastro === "em_analise";

  return (
    <>
      <div>
        <h1 className="text-3xl font-bold break-words">{p.nome}</h1>
        <p className="text-sm text-zinc-600">
          {p.slug ? `/${p.slug}` : "Sem link"} · <span data-testid="situacao-detalhe">{ROTULO_SITUACAO[d.situacao_cadastro]}</span>
          {d.analise_pedida_em ? ` · pedido em ${quando(d.analise_pedida_em)}` : ""}
        </p>
      </div>

      {emAnalise ? <Decisao personalId={id} /> : (
        <p role="status" className="rounded-xl border border-zinc-300 bg-zinc-50 p-4">
          Este cadastro não está mais em análise ({ROTULO_SITUACAO[d.situacao_cadastro].toLowerCase()}).{" "}
          <Link href="/admin/aprovacoes" className="underline">Voltar à fila</Link>
        </p>
      )}

      <section aria-labelledby="t-dados" className="space-y-2 rounded-xl border border-zinc-300 p-4">
        <h2 id="t-dados" className="text-xl font-semibold">Dados do cadastro</h2>
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr]">
          <dt className="font-medium">CPF</dt><dd>{mascararCpf(d.cpf)}</dd>
          <dt className="font-medium">WhatsApp</dt><dd>{p.whatsapp ?? "Não informado"}</dd>
          <dt className="font-medium">Instagram</dt><dd>{p.instagram ?? "Não informado"}</dd>
          <dt className="font-medium">Local</dt><dd>{[p.bairro, p.cidade, p.uf].filter(Boolean).join(", ") || "Não informado"}</dd>
        </dl>
        <p data-testid="faltando-aprovacao">
          {d.faltando.length > 0
            ? <><span className="font-medium">Falta no perfil:</span> {d.faltando.join(", ")}</>
            : "Perfil completo."}
        </p>
        {d.situacao_motivo && <p className="break-words"><span className="font-medium">Motivo anterior:</span> {d.situacao_motivo}</p>}
        <p className="text-sm text-zinc-600">
          Cadastrados: {p.fotos.length} {p.fotos.length === 1 ? "foto" : "fotos"}, {p.tipos_treino.length} tipos de treino, {p.treinos.length} treinos prontos, {p.academias.length} {p.academias.length === 1 ? "academia" : "academias"}.
        </p>
      </section>

      <BlocoCref personalId={id} nome={p.nome} cref={cref} />

      <section aria-labelledby="t-previa" className="space-y-3">
        <h2 id="t-previa" className="text-xl font-semibold">Prévia da página pública</h2>
        <p className="text-sm text-zinc-600">É assim que a página vai ficar depois de aprovada. Só o administrador vê esta prévia.</p>
        <div data-testid="previa-pagina" className="rounded-xl border border-dashed border-zinc-400">
          <PerfilView p={p} previa />
        </div>
      </section>
    </>
  );
}

export default function PaginaAprovacao({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <Link href="/admin/aprovacoes" className="inline-flex min-h-11 items-center text-sm underline">Voltar à fila</Link>
      <Suspense fallback={<p>Carregando...</p>}>
        <Resolve params={params} />
      </Suspense>
    </main>
  );
}

async function Resolve({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Conteudo id={id} />;
}
