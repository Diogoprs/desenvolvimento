-- 0056_troca_descida_regularizar.sql
-- Nova regra de troca de plano e da cobrança da renovação (Task 16l; spec 6.18, decisão do usuário de
-- 2026-12-13), mais dois ajustes da revisão final (m1).
--
-- * 3 dias para regularizar: vencido o plano (valido_ate) sem pagamento, ele continua valendo por mais
--   3 dias (D+1, D+2 e D+3, fuso de São Paulo); do D+4 em diante vale a regra do plano vencido.
--   limite_atual e inicio_ciclo_atual passam a ler valido_ate + 3. Mesma regra de
--   src/lib/planos/ciclo.ts (DIAS_REGULARIZAR, planoEmVigor). As telas do admin (plano_vigente,
--   admin_resumo) continuam mostrando "vencida" desde o D+1, para o admin acompanhar quem está atrasado.
-- * Taxa de descida (R$ 10,00): uma por vez. assinaturas.troca_reservada_em é a trava curta (2 minutos)
--   contra o clique duplo e duas abas: só o pedido que reserva fala com o Asaas.
--   reservar_troca(p_personal) só para a service_role (mesmo formato de reservar_assinatura).
-- * tentativas_cobranca: registro das tentativas de cobrança da renovação (D-3, D-1, D0) e do aviso
--   de regularização (uma vez por ciclo). Uma linha por (personal, ciclo, etapa): a rotina diária é
--   idempotente. Só a service_role lê e grava. TABELA NOVA COM RLS: recebe as duas barreiras (0043 e 0051).
-- * cobranca_diaria_candidatos(p_hoje): assinaturas com vencimento entre p_hoje - 3 e p_hoje + 3, de
--   contas não encerradas, com o e-mail da conta (só service_role).
-- * pendencias_asaas (m1): como cada pendência foi resolvida (feita no Asaas, cobrança já paga ou à mão
--   pelo admin), por quem e com que nota. admin_resolver_pendencia_asaas(p_id, p_nota): o admin marca
--   como resolvida, com registro de quem e quando.

-- ---------------------------------------------------------------------------
-- 1. 3 dias para regularizar
-- ---------------------------------------------------------------------------
create or replace function public.limite_atual(p_personal uuid)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cadastro date;
  v_sub int;
  v_exp int;
begin
  -- Plano pago vale até valido_ate e mais 3 dias para regularizar.
  select pl.limite into v_sub
    from public.assinaturas a
    join public.planos pl on pl.id = case
      when a.plano_proximo_desde is not null and a.plano_proximo is not null and a.plano_proximo_desde <= v_hoje
        then a.plano_proximo
      else a.plano_id end
   where a.personal_id = p_personal and a.valido_ate is not null and a.valido_ate + 3 >= v_hoje;

  select (c.criado_em at time zone 'America/Sao_Paulo')::date into v_cadastro
    from public.contas c where c.id = p_personal;
  if v_cadastro is not null and v_hoje < (v_cadastro + interval '1 month')::date then
    select pl.limite into v_exp from public.planos pl where pl.id = 'plano3';
    if v_exp is not null then
      return greatest(v_exp, coalesce(v_sub, 0));
    end if;
  end if;

  if v_sub is not null then
    return v_sub;
  end if;
  return (select pl.limite from public.planos pl where pl.id = 'gratis');
end;
$$;

comment on function public.limite_atual(uuid) is
  'Limite de itens do plano em vigor: primeiro mês livre = maior entre plano3 e a assinatura; depois a assinatura vigente (valido_ate + 3 dias para regularizar >= hoje em SP, com o plano_proximo já pago a partir de plano_proximo_desde) ou o grátis. NULL só se faltar a linha gratis (os gatilhos fecham na falha).';

revoke execute on function public.limite_atual(uuid) from public, anon;
grant execute on function public.limite_atual(uuid) to authenticated, service_role;

create or replace function public.inicio_ciclo_atual(p_personal uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cadastro date;
  v_ate date;
  v_ini date;
begin
  -- Nos 3 dias para regularizar, o ciclo continua o do plano que venceu.
  select a.valido_ate into v_ate
    from public.assinaturas a
   where a.personal_id = p_personal and a.valido_ate is not null and a.valido_ate + 3 >= v_hoje;
  if v_ate is not null then
    v_ini := (v_ate - interval '1 month')::date;
    if v_ini > v_hoje then
      v_ini := (v_ini - interval '1 month')::date;
    end if;
    return v_ini::timestamp at time zone 'America/Sao_Paulo';
  end if;

  select (c.criado_em at time zone 'America/Sao_Paulo')::date into v_cadastro
    from public.contas c where c.id = p_personal;
  if v_cadastro is null then
    v_cadastro := date_trunc('month', v_hoje)::date;
  end if;
  return public.ciclo_inicio_em(v_cadastro, v_hoje);
end;
$$;

revoke execute on function public.inicio_ciclo_atual(uuid) from public, anon;
grant execute on function public.inicio_ciclo_atual(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Trava da taxa de descida
-- ---------------------------------------------------------------------------
alter table public.assinaturas add column if not exists troca_reservada_em timestamptz;
comment on column public.assinaturas.troca_reservada_em is
  'Trava da taxa de descida: um pedido por vez cria cobrança no Asaas. Vence em 2 minutos.';

-- true: reservou (nenhum outro pedido nos últimos 2 minutos). false: outro pedido está em andamento.
create or replace function public.reservar_troca(p_personal uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ok uuid;
begin
  update public.assinaturas a
     set troca_reservada_em = now()
   where a.personal_id = p_personal
     and (a.troca_reservada_em is null or a.troca_reservada_em < now() - interval '2 minutes')
  returning a.personal_id into v_ok;
  return v_ok is not null;
end;
$$;

revoke execute on function public.reservar_troca(uuid) from public, anon, authenticated;
grant execute on function public.reservar_troca(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Tentativas de cobrança da renovação
-- ---------------------------------------------------------------------------
create table if not exists public.tentativas_cobranca (
  id bigint generated always as identity primary key,
  personal_id uuid not null references public.personais (id) on delete cascade,
  -- Vencimento (valido_ate) do ciclo cobrado.
  ciclo date not null,
  etapa text not null check (etapa in ('D-3', 'D-1', 'D0', 'regularizar')),
  dia date not null,
  -- cartao: nova tentativa no cartão; lembrete: e-mail com o link (Pix, boleto, renovação manual);
  -- aviso: e-mail do prazo para regularizar.
  meio text not null check (meio in ('cartao', 'lembrete', 'aviso')),
  resultado text not null default 'pendente' check (resultado in ('pendente', 'ok', 'falhou', 'sem_fatura', 'pago')),
  cobranca_id text check (cobranca_id is null or length(cobranca_id) <= 100),
  erro text check (erro is null or length(erro) <= 60),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (personal_id, ciclo, etapa)
);
create index if not exists tentativas_cobranca_dia_idx on public.tentativas_cobranca (dia);

alter table public.tentativas_cobranca enable row level security;
revoke all on public.tentativas_cobranca from public, anon, authenticated;
grant all on public.tentativas_cobranca to service_role;

-- Barreira da conta encerrada (0043).
drop policy if exists encerrada_sem_acesso on public.tentativas_cobranca;
create policy encerrada_sem_acesso on public.tentativas_cobranca
  as restrictive for all to authenticated
  using (not (select public.eu_encerrado())) with check (not (select public.eu_encerrado()));
drop trigger if exists zz_bloquear_conta_encerrada on public.tentativas_cobranca;
create trigger zz_bloquear_conta_encerrada
  before insert or update or delete on public.tentativas_cobranca
  for each statement execute function public.bloquear_conta_encerrada();

-- Barreira da verificação em duas etapas (0051).
drop policy if exists verificacao_exigida on public.tentativas_cobranca;
create policy verificacao_exigida on public.tentativas_cobranca
  as restrictive for all to authenticated
  using (not (select public.verificacao_pendente())) with check (not (select public.verificacao_pendente()));
drop trigger if exists zz_exigir_verificacao on public.tentativas_cobranca;
create trigger zz_exigir_verificacao
  before insert or update or delete on public.tentativas_cobranca
  for each statement execute function public.bloquear_verificacao_pendente();

-- Quem a rotina diária olha hoje: vencimento de p_hoje - 3 a p_hoje + 3, conta não encerrada.
create or replace function public.cobranca_diaria_candidatos(p_hoje date)
returns table (
  personal_id uuid, email text, nome text, plano_id text, plano_proximo text, preco numeric,
  valido_ate date, asaas_subscription_id text
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.personal_id, u.email::text, c.nome, a.plano_id, a.plano_proximo,
         case when a.plano_proximo is not null and a.preco_proximo is not null then a.preco_proximo
              else a.preco_contratado end,
         a.valido_ate, a.asaas_subscription_id
    from public.assinaturas a
    join public.contas c on c.id = a.personal_id
    join auth.users u on u.id = a.personal_id
   where a.valido_ate is not null
     and a.valido_ate between p_hoje - 3 and p_hoje + 3
     and c.encerrada_em is null
   order by a.valido_ate, a.personal_id
   limit 2000;
$$;
revoke all on function public.cobranca_diaria_candidatos(date) from public, anon, authenticated;
grant execute on function public.cobranca_diaria_candidatos(date) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Pendências no Asaas: como foram resolvidas (m1)
-- ---------------------------------------------------------------------------
alter table public.pendencias_asaas
  add column if not exists resolucao text check (resolucao is null or resolucao in ('feita', 'cobranca_paga', 'manual')),
  add column if not exists resolvido_por uuid,
  add column if not exists resolucao_nota text check (resolucao_nota is null or length(resolucao_nota) <= 300);

comment on column public.pendencias_asaas.resolucao is
  'feita: a rotina refez no Asaas; cobranca_paga: a cobrança a cancelar foi paga (fica em Pago fora do ciclo para o admin devolver, se for o caso); manual: o admin marcou como resolvida.';

-- O admin marca uma pendência aberta como resolvida (ex.: já devolveu pelo painel do Asaas).
-- Guarda quem, quando e a nota. Devolve false se ela já estava resolvida.
create or replace function public.admin_resolver_pendencia_asaas(p_id bigint, p_nota text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok bigint;
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if p_nota is null or length(btrim(p_nota)) < 3 or length(p_nota) > 300 then
    raise exception 'NOTA_INVALIDA' using errcode = '22023';
  end if;
  update public.pendencias_asaas
     set resolvido_em = now(), atualizado_em = now(), resolucao = 'manual',
         resolvido_por = auth.uid(), resolucao_nota = btrim(p_nota)
   where id = p_id and resolvido_em is null
  returning id into v_ok;
  return v_ok is not null;
end;
$$;
revoke all on function public.admin_resolver_pendencia_asaas(bigint, text) from public, anon;
grant execute on function public.admin_resolver_pendencia_asaas(bigint, text) to authenticated;
