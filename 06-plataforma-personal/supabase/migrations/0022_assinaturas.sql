-- 0022_assinaturas.sql
-- Assinaturas (Asaas), eventos do webhook, cobranças e o novo corpo de limite_atual.
-- Idempotente: o CLI aplica comando a comando, então tudo usa "if not exists" / "or replace".
-- Escrita em assinaturas, eventos_asaas e cobrancas: só pelo servidor (service_role).

create table if not exists public.assinaturas (
  personal_id uuid primary key references public.personais (id) on delete cascade,
  plano_id text not null references public.planos (id),
  preco_contratado numeric(10, 2) not null check (preco_contratado >= 0),
  valido_ate date,
  plano_proximo text references public.planos (id),
  asaas_customer_id text,
  asaas_subscription_id text,
  cpf_cnpj_cobranca text,
  atualizado_em timestamptz not null default now()
);

create table if not exists public.eventos_asaas (
  id text primary key,
  tipo text not null,
  recebido_em timestamptz not null default now(),
  payload jsonb
);

create table if not exists public.cobrancas (
  id text primary key,
  personal_id uuid not null references public.personais (id) on delete cascade,
  tipo text not null check (tipo in ('assinatura', 'troca')),
  plano_id text not null,
  valor numeric(10, 2) not null,
  vencimento date not null,
  status text not null,
  pago_em date
);
create index if not exists cobrancas_personal_idx on public.cobrancas (personal_id, vencimento);

alter table public.assinaturas enable row level security;
alter table public.eventos_asaas enable row level security;
alter table public.cobrancas enable row level security;

drop policy if exists assinaturas_dono_select on public.assinaturas;
create policy assinaturas_dono_select on public.assinaturas
  for select to authenticated using (personal_id = (select auth.uid()));
drop policy if exists assinaturas_admin_select on public.assinaturas;
create policy assinaturas_admin_select on public.assinaturas
  for select to authenticated using ((select public.eh_admin()));
drop policy if exists cobrancas_dono_select on public.cobrancas;
create policy cobrancas_dono_select on public.cobrancas
  for select to authenticated using (personal_id = (select auth.uid()));
drop policy if exists cobrancas_admin_select on public.cobrancas;
create policy cobrancas_admin_select on public.cobrancas
  for select to authenticated using ((select public.eh_admin()));

revoke all on public.assinaturas, public.eventos_asaas, public.cobrancas from public, anon, authenticated;
grant select on public.assinaturas, public.cobrancas to authenticated;
grant all on public.assinaturas, public.eventos_asaas, public.cobrancas to service_role;

-- Novo corpo de limite_atual. Espelha planoEfetivo (src/lib/planos/ciclo.ts):
--  * primeiro mês livre (hoje em SP < cadastro em SP + 1 mês): maior limite entre plano3 e a assinatura vigente;
--  * depois: limite do plano da assinatura se valido_ate >= hoje (SP); senão, o do grátis.
-- SECURITY DEFINER para ler assinaturas/contas de qualquer personal (chamada por gatilhos, páginas
-- públicas e RPCs); só devolve um número. Só é NULL se a linha 'gratis' sumir (os gatilhos fecham na falha).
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
  select pl.limite into v_sub
    from public.assinaturas a join public.planos pl on pl.id = a.plano_id
   where a.personal_id = p_personal and a.valido_ate is not null and a.valido_ate >= v_hoje;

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
  'Limite de itens do plano em vigor: primeiro mês livre = maior entre plano3 e a assinatura; depois a assinatura vigente (valido_ate >= hoje em SP) ou o grátis. NULL só se faltar a linha gratis (os gatilhos fecham na falha).';

revoke execute on function public.limite_atual(uuid) from public;
grant execute on function public.limite_atual(uuid) to anon, authenticated, service_role;

-- Ponto único do ciclo: com assinatura vigente, o ciclo começa em valido_ate menos um mês (recuado
-- mais um mês se pagou adiantado e isso cairia no futuro); senão, o ciclo ancorado no cadastro.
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
  select a.valido_ate into v_ate
    from public.assinaturas a
   where a.personal_id = p_personal and a.valido_ate is not null and a.valido_ate >= v_hoje;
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
