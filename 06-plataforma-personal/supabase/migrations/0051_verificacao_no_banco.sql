-- 0051_verificacao_no_banco.sql
-- Verificação em duas etapas garantida também no banco, para toda conta com a verificação ligada
--, e limites de envio e de erros ao longo do tempo.
--
-- * Barreira da verificação, no mesmo molde da barreira de conta encerrada (0043): em toda tabela do
--   schema public com RLS, uma policy RESTRICTIVE `verificacao_exigida` (para authenticated) com
--   `not public.verificacao_pendente()`, e um gatilho por comando `zz_exigir_verificacao`, que barra
--   também as escritas feitas dentro de RPCs SECURITY DEFINER (VERIFICACAO_PENDENTE). Storage: a mesma
--   policy em storage.objects. Quem tem a sessão pendente (senha certa, código ainda não digitado) não lê
--   nem grava nada pela API, mesmo com um JWT pego direto do Auth.
--   Exceção: em contas, a própria linha continua legível (o servidor precisa dela no proxy e no login).
--   A leitura pública (anon) não muda. service_role e o servidor (sem usuário) não são afetados.
--   O fluxo da verificação grava só pela service_role (códigos, sessões, aparelhos, eventos).
-- * TABELA NOVA COM RLS PRECISA RECEBER AS DUAS BARREIRAS: a policy encerrada_sem_acesso + o gatilho
--   zz_bloquear_conta_encerrada (0043) E a policy verificacao_exigida + o gatilho zz_exigir_verificacao
--   (esta migração).
-- * eventos_verificacao: cada código enviado ('envio') e cada código errado ('falha'), por conta. O
--   servidor limita a 5 envios por hora e 15 erros em 24 horas (janelas móveis); passado um dos dois,
--   não envia nem confere até a janela passar. Só a service_role lê e grava.
-- * admin_desligar_segundo_fator também limpa os eventos (tira o bloqueio de quem perdeu o acesso).
-- * Limite conhecido: RPCs SECURITY DEFINER só de leitura que o personal chama (contadores e limites do
--   plano: meus_limites, faixa_plano, perfil_faltando, alteracoes_usadas...) passam por cima da RLS e não
--   têm a checagem; não devolvem dados de alunos nem da agenda.

-- ---------------------------------------------------------------------------
-- 1. Eventos para os limites de envio e de erros
-- ---------------------------------------------------------------------------
create table if not exists public.eventos_verificacao (
  id bigint generated always as identity primary key,
  conta_id uuid not null references public.contas (id) on delete cascade,
  tipo text not null check (tipo in ('envio', 'falha')),
  em timestamptz not null default now()
);
create index if not exists eventos_verificacao_conta_idx on public.eventos_verificacao (conta_id, tipo, em desc);

alter table public.eventos_verificacao enable row level security;
revoke all on public.eventos_verificacao from public, anon, authenticated;
grant all on public.eventos_verificacao to service_role;

drop policy if exists encerrada_sem_acesso on public.eventos_verificacao;
create policy encerrada_sem_acesso on public.eventos_verificacao
  as restrictive for all to authenticated
  using (not (select public.eu_encerrado())) with check (not (select public.eu_encerrado()));
drop trigger if exists zz_bloquear_conta_encerrada on public.eventos_verificacao;
create trigger zz_bloquear_conta_encerrada
  before insert or update or delete on public.eventos_verificacao
  for each statement execute function public.bloquear_conta_encerrada();

-- ---------------------------------------------------------------------------
-- 2. Barreira da verificação
-- ---------------------------------------------------------------------------
create or replace function public.bloquear_verificacao_pendente()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and public.verificacao_pendente() then
    raise exception 'VERIFICACAO_PENDENTE' using errcode = '42501';
  end if;
  return null;
end;
$$;
revoke all on function public.bloquear_verificacao_pendente() from public, anon, authenticated;

do $$
declare
  t text;
begin
  for t in
    select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  loop
    execute format('drop trigger if exists zz_exigir_verificacao on public.%I', t);
    execute format(
      'create trigger zz_exigir_verificacao before insert or update or delete on public.%I '
      'for each statement execute function public.bloquear_verificacao_pendente()', t);
    execute format('drop policy if exists verificacao_exigida on public.%I', t);
    if t = 'contas' then
      execute format(
        'create policy verificacao_exigida on public.%I as restrictive for all to authenticated '
        'using (id = (select auth.uid()) or not (select public.verificacao_pendente())) '
        'with check (not (select public.verificacao_pendente()))', t);
    else
      execute format(
        'create policy verificacao_exigida on public.%I as restrictive for all to authenticated '
        'using (not (select public.verificacao_pendente())) with check (not (select public.verificacao_pendente()))', t);
    end if;
  end loop;
end;
$$;

drop policy if exists verificacao_exigida on storage.objects;
create policy verificacao_exigida on storage.objects
  as restrictive for all to authenticated
  using (not (select public.verificacao_pendente()))
  with check (not (select public.verificacao_pendente()));

-- ---------------------------------------------------------------------------
-- 3. Admin desliga: também tira o bloqueio por excesso de tentativas
-- ---------------------------------------------------------------------------
create or replace function public.admin_desligar_segundo_fator(p_conta uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if v_motivo is null or length(v_motivo) > 500 then
    raise exception 'MOTIVO_INVALIDO' using errcode = '22023';
  end if;
  update public.segundo_fator
     set ligado = false, ligado_em = null, atualizado_em = now()
   where conta_id = p_conta and ligado;
  if not found then
    raise exception 'SEGUNDO_FATOR_DESLIGADO' using errcode = '22023';
  end if;
  delete from public.aparelhos_confiaveis where conta_id = p_conta;
  delete from public.codigos_verificacao where conta_id = p_conta;
  delete from public.eventos_verificacao where conta_id = p_conta;
  if exists (select 1 from public.personais where id = p_conta) then
    insert into public.historico_personal (personal_id, tipo, de, para, motivo, por)
    values (p_conta, 'segundo_fator', 'ligado', 'desligado', v_motivo, auth.uid());
  end if;
end;
$$;
revoke all on function public.admin_desligar_segundo_fator(uuid, text) from public, anon;
grant execute on function public.admin_desligar_segundo_fator(uuid, text) to authenticated;
