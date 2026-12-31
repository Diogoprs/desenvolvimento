-- 0054_pendencias_asaas.sql
-- Endurecimento das cobranças (revisão final da Parte 1: I1, I3 e 16e m3).
--
-- * assinaturas.troca_reservada_em: trava curta da taxa de troca. Só um pedido de troca por vez cria
--   cobrança no Asaas (clique duplo, duas abas). A trava vence em 2 minutos (pedido que caiu no meio).
-- * cobrancas.plano_origem: plano que valia quando a taxa de troca foi criada. A taxa foi calculada a
--   partir dele; se, ao ser paga, o plano já é outro (outra taxa foi aplicada antes), ela não muda nada e
--   vira PAGA_FORA_DO_CICLO (estorno manual). Nula nas cobranças antigas.
-- * pendencias_asaas: ação no Asaas que falhou e precisa ser refeita ou conferida pelo admin:
--     cancelar_assinatura  assinatura de conta encerrada (ou expurgada) que o Asaas não cancelou;
--     cancelar_cobranca    cobrança avulsa órfã (sem linha local) que o Asaas não cancelou;
--     valor_assinatura     valor da assinatura que não voltou ao preço de antes ao desfazer uma troca;
--     estornar_pagamento   pagamento recebido de conta já apagada (devolver pelo painel do Asaas).
--   A rotina diária do expurgo (npm run expurgo / /api/expurgo) refaz as três primeiras; o admin vê todas
--   em /admin/assinaturas. Só a service_role lê e grava (sem grant para authenticated); o admin lê pela
--   RPC admin_pendencias_asaas. personal_id sem FK: a pendência sobrevive ao expurgo da conta (a
--   assinatura no Asaas pode continuar viva). Guarda só ids técnicos e códigos de erro.
--   TABELA NOVA COM RLS: recebe as duas barreiras (0043 e 0051).
-- * expurgos.pendencias_resolvidas: quantas pendências a execução resolveu.
-- * assinaturas_de_contas_encerradas(): contas encerradas que ainda têm assinatura no Asaas (só service_role).
-- * tabelas_sem_barreira(): tabelas do schema public com RLS às quais falta alguma das quatro peças das
--   barreiras (só service_role; usada pelos testes de banco para que uma tabela nova nunca fique de fora).

-- ---------------------------------------------------------------------------
-- 1. Colunas
-- ---------------------------------------------------------------------------
alter table public.assinaturas add column if not exists troca_reservada_em timestamptz;
comment on column public.assinaturas.troca_reservada_em is
  'Trava da taxa de troca: um pedido de troca por vez cria cobrança no Asaas. Vence em 2 minutos.';

alter table public.cobrancas add column if not exists plano_origem text;
comment on column public.cobrancas.plano_origem is
  'Taxa de troca: plano que valia quando ela foi criada. Paga com outro plano valendo, vira PAGA_FORA_DO_CICLO.';

alter table public.expurgos add column if not exists pendencias_resolvidas int not null default 0;

-- ---------------------------------------------------------------------------
-- 2. Pendências no Asaas
-- ---------------------------------------------------------------------------
create table if not exists public.pendencias_asaas (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('cancelar_assinatura', 'cancelar_cobranca', 'valor_assinatura', 'estornar_pagamento')),
  asaas_id text not null check (length(asaas_id) between 1 and 100),
  personal_id uuid,
  valor numeric(10, 2) check (valor is null or valor >= 0),
  tentativas int not null default 1 check (tentativas >= 0),
  ultimo_erro text check (ultimo_erro is null or length(ultimo_erro) <= 60),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  resolvido_em timestamptz
);

-- Uma pendência aberta por (tipo, id no Asaas): registrar de novo só soma a tentativa.
create unique index if not exists pendencias_asaas_aberta_uidx
  on public.pendencias_asaas (tipo, asaas_id) where resolvido_em is null;

alter table public.pendencias_asaas enable row level security;
revoke all on public.pendencias_asaas from public, anon, authenticated;
grant all on public.pendencias_asaas to service_role;

-- Barreira da conta encerrada (0043).
drop policy if exists encerrada_sem_acesso on public.pendencias_asaas;
create policy encerrada_sem_acesso on public.pendencias_asaas
  as restrictive for all to authenticated
  using (not (select public.eu_encerrado())) with check (not (select public.eu_encerrado()));
drop trigger if exists zz_bloquear_conta_encerrada on public.pendencias_asaas;
create trigger zz_bloquear_conta_encerrada
  before insert or update or delete on public.pendencias_asaas
  for each statement execute function public.bloquear_conta_encerrada();

-- Barreira da verificação em duas etapas (0051).
drop policy if exists verificacao_exigida on public.pendencias_asaas;
create policy verificacao_exigida on public.pendencias_asaas
  as restrictive for all to authenticated
  using (not (select public.verificacao_pendente())) with check (not (select public.verificacao_pendente()));
drop trigger if exists zz_exigir_verificacao on public.pendencias_asaas;
create trigger zz_exigir_verificacao
  before insert or update or delete on public.pendencias_asaas
  for each statement execute function public.bloquear_verificacao_pendente();

-- Registra (ou soma uma tentativa a) uma pendência aberta. Só service_role.
create or replace function public.registrar_pendencia_asaas(
  p_tipo text, p_asaas_id text, p_personal uuid, p_valor numeric, p_erro text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  insert into public.pendencias_asaas as pa (tipo, asaas_id, personal_id, valor, ultimo_erro)
  values (p_tipo, p_asaas_id, p_personal, p_valor, left(p_erro, 60))
  on conflict (tipo, asaas_id) where resolvido_em is null
  do update set tentativas = pa.tentativas + 1,
                ultimo_erro = left(excluded.ultimo_erro, 60),
                valor = coalesce(excluded.valor, pa.valor),
                personal_id = coalesce(pa.personal_id, excluded.personal_id),
                atualizado_em = now()
  returning pa.id into v_id;
  return v_id;
end;
$$;
revoke all on function public.registrar_pendencia_asaas(text, text, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.registrar_pendencia_asaas(text, text, uuid, numeric, text) to service_role;

-- Pendências abertas para a tela do admin (nome da conta, se ela ainda existir).
create or replace function public.admin_pendencias_asaas()
returns table (
  id bigint, tipo text, asaas_id text, personal_id uuid, nome text, valor numeric,
  tentativas int, ultimo_erro text, criado_em timestamptz, atualizado_em timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  return query
    select pa.id, pa.tipo, pa.asaas_id, pa.personal_id, c.nome, pa.valor,
           pa.tentativas, pa.ultimo_erro, pa.criado_em, pa.atualizado_em
      from public.pendencias_asaas pa
      left join public.contas c on c.id = pa.personal_id
     where pa.resolvido_em is null
     order by pa.criado_em, pa.id
     limit 300;
end;
$$;
revoke all on function public.admin_pendencias_asaas() from public, anon;
grant execute on function public.admin_pendencias_asaas() to authenticated;

-- Contas encerradas que ainda têm assinatura no Asaas (o cancelamento no encerramento falhou). Só service_role.
create or replace function public.assinaturas_de_contas_encerradas()
returns table (personal_id uuid, asaas_subscription_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.personal_id, a.asaas_subscription_id
    from public.assinaturas a
    join public.contas c on c.id = a.personal_id
   where c.encerrada_em is not null
     and a.asaas_subscription_id is not null
   order by a.personal_id
   limit 500;
$$;
revoke all on function public.assinaturas_de_contas_encerradas() from public, anon, authenticated;
grant execute on function public.assinaturas_de_contas_encerradas() to service_role;

-- ---------------------------------------------------------------------------
-- 3. Conferência das barreiras (para os testes de banco)
-- ---------------------------------------------------------------------------
create or replace function public.tabelas_sem_barreira()
returns table (tabela text, falta text)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select c.oid, c.relname::text as tabela
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  ),
  pecas(peca, eh_policy) as (
    values ('encerrada_sem_acesso', true), ('verificacao_exigida', true),
           ('zz_bloquear_conta_encerrada', false), ('zz_exigir_verificacao', false)
  )
  select t.tabela, p.peca
    from t cross join pecas p
   where (p.eh_policy and not exists (
            select 1 from pg_catalog.pg_policy po
             where po.polrelid = t.oid and po.polname = p.peca and not po.polpermissive))
      or (not p.eh_policy and not exists (
            select 1 from pg_catalog.pg_trigger tg
             where tg.tgrelid = t.oid and tg.tgname = p.peca and not tg.tgisinternal))
   order by 1, 2;
$$;
revoke all on function public.tabelas_sem_barreira() from public, anon, authenticated;
grant execute on function public.tabelas_sem_barreira() to service_role;
