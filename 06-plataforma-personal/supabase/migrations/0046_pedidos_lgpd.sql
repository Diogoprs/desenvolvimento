-- 0046_pedidos_lgpd.sql
-- Arrependimento em 7 dias, estorno e pedidos ao encarregado.
--
-- * assinaturas.arrependimento_desde: início do prazo de arrependimento (CDC art. 49). É o dia do
--   pagamento que contratou o plano (primeiro pagamento, mês avulso pago com o plano vencido ou nunca
--   pago) ou da taxa de troca paga; ou o dia em que a assinatura foi criada sem plano valendo (nada pago:
--   desistir só cancela). O botão vale até arrependimento_desde + 7 dias. O servidor limpa a coluna ao
--   desistir. assinaturas.arrependido_em: quando o personal desistiu pela última vez.
-- * cobrancas: dois status novos, que o webhook nunca desfaz (como PAGA, PAGA_FORA_DO_CICLO e CANCELADA):
--   ESTORNADA (estorno pedido ao Asaas com sucesso ou avisado pelo Asaas, evento PAYMENT_REFUNDED) e
--   ESTORNO_FALHOU (o Asaas recusou ou não respondeu: o admin devolve pelo painel do Asaas; quando o Asaas
--   avisar o estorno, vira ESTORNADA). cobrancas.estorno_em: quando o estorno foi registrado;
--   cobrancas.estorno_falha: código técnico da falha (nunca texto do Asaas, que pode ter dado pessoal).
--   "Recebido" e "a receber" do painel do admin contam só PAGA e PENDENTE: estornos ficam fora.
-- * pedidos_lgpd: pedido do titular ao encarregado (texto livre), com prazo de 15 dias (criado_em +
--   15 dias) e situação aberto/respondido. O personal faz o pedido pela RPC fazer_pedido_lgpd (no máximo
--   5 em aberto) e lê os próprios; o admin lista (admin_pedidos_lgpd) e responde
--   (admin_responder_pedido_lgpd). A linha vai embora em cascata com a conta (expurgo de 5 anos).
--   Barreira de conta encerrada (0043): policy restritiva encerrada_sem_acesso e gatilho
--   zz_bloquear_conta_encerrada, como em toda tabela com RLS.
-- * admin_resumo: pendencias.lgpd (pedidos em aberto) e pendencias.lgpd_atrasados (prazo vencido).
--   O restante é idêntico ao da 0042.

-- ---------------------------------------------------------------------------
-- 1. Arrependimento e estorno
-- ---------------------------------------------------------------------------
alter table public.assinaturas
  add column if not exists arrependimento_desde date,
  add column if not exists arrependido_em timestamptz;

comment on column public.assinaturas.arrependimento_desde is
  'Início do prazo de arrependimento de 7 dias (CDC art. 49): dia do pagamento que contratou o plano, da taxa de troca paga ou da assinatura criada sem pagamento.';

alter table public.cobrancas
  add column if not exists estorno_em timestamptz,
  add column if not exists estorno_falha text check (estorno_falha is null or length(estorno_falha) <= 60);

comment on column public.cobrancas.status is
  'PENDENTE, VENCIDA, PAGA, CANCELADA, PAGA_FORA_DO_CICLO, ESTORNADA (estorno feito) ou ESTORNO_FALHOU (devolver pelo painel do Asaas).';

create index if not exists cobrancas_estorno_falhou_idx
  on public.cobrancas (estorno_em)
  where status = 'ESTORNO_FALHOU';

-- ---------------------------------------------------------------------------
-- 2. Pedidos ao encarregado
-- ---------------------------------------------------------------------------
create table if not exists public.pedidos_lgpd (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  texto text not null check (length(btrim(texto)) between 1 and 2000),
  criado_em timestamptz not null default now(),
  prazo timestamptz not null,
  situacao text not null default 'aberto' check (situacao in ('aberto', 'respondido')),
  resposta text check (resposta is null or length(btrim(resposta)) between 1 and 4000),
  respondido_em timestamptz,
  respondido_por uuid references public.contas (id) on delete set null,
  constraint pedidos_lgpd_resposta_ck
    check ((situacao = 'respondido') = (resposta is not null and respondido_em is not null))
);
create index if not exists pedidos_lgpd_conta_idx on public.pedidos_lgpd (conta_id, criado_em desc);
create index if not exists pedidos_lgpd_abertos_idx on public.pedidos_lgpd (prazo) where situacao = 'aberto';

comment on table public.pedidos_lgpd is
  'Pedidos do titular ao encarregado (LGPD art. 18), com prazo de resposta de 15 dias.';

alter table public.pedidos_lgpd enable row level security;

drop policy if exists pedidos_lgpd_dono_select on public.pedidos_lgpd;
create policy pedidos_lgpd_dono_select on public.pedidos_lgpd
  for select to authenticated using (conta_id = (select auth.uid()));
drop policy if exists pedidos_lgpd_admin_select on public.pedidos_lgpd;
create policy pedidos_lgpd_admin_select on public.pedidos_lgpd
  for select to authenticated using ((select public.eh_admin()));

-- Barreira de conta encerrada (0043): mesma policy restritiva e mesmo gatilho das outras tabelas.
drop policy if exists encerrada_sem_acesso on public.pedidos_lgpd;
create policy encerrada_sem_acesso on public.pedidos_lgpd
  as restrictive for all to authenticated
  using (not (select public.eu_encerrado()))
  with check (not (select public.eu_encerrado()));
drop trigger if exists zz_bloquear_conta_encerrada on public.pedidos_lgpd;
create trigger zz_bloquear_conta_encerrada
  before insert or update or delete on public.pedidos_lgpd
  for each statement execute function public.bloquear_conta_encerrada();

revoke all on public.pedidos_lgpd from public, anon, authenticated;
grant select on public.pedidos_lgpd to authenticated;
grant all on public.pedidos_lgpd to service_role;

-- O titular faz o pedido. Prazo de resposta: 15 dias.
create or replace function public.fazer_pedido_lgpd(p_texto text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
  v_texto text := btrim(coalesce(p_texto, ''));
  v_novo uuid;
begin
  if v_id is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if not exists (select 1 from public.contas where id = v_id) then
    raise exception 'CONTA_NAO_ENCONTRADA' using errcode = '22023';
  end if;
  if length(v_texto) < 1 or length(v_texto) > 2000 then
    raise exception 'PEDIDO_TEXTO_INVALIDO' using errcode = '22023';
  end if;
  if (select count(*) from public.pedidos_lgpd where conta_id = v_id and situacao = 'aberto') >= 5 then
    raise exception 'PEDIDOS_DEMAIS' using errcode = '22023';
  end if;
  insert into public.pedidos_lgpd (conta_id, texto, criado_em, prazo)
  values (v_id, v_texto, now(), now() + interval '15 days')
  returning id into v_novo;
  return v_novo;
end;
$$;
revoke all on function public.fazer_pedido_lgpd(text) from public, anon;
grant execute on function public.fazer_pedido_lgpd(text) to authenticated, service_role;

-- Fila do admin: abertos primeiro (prazo mais próximo antes), depois os respondidos (mais recentes antes).
create or replace function public.admin_pedidos_lgpd(p_situacao text default null)
returns table (
  id uuid, conta_id uuid, nome text, email text, texto text, criado_em timestamptz, prazo timestamptz,
  situacao text, resposta text, respondido_em timestamptz, atrasado boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if p_situacao is not null and p_situacao not in ('aberto', 'respondido') then
    raise exception 'SITUACAO_INVALIDA' using errcode = '22023';
  end if;
  return query
    select pl.id, pl.conta_id, c.nome, u.email::text, pl.texto, pl.criado_em, pl.prazo,
           pl.situacao, pl.resposta, pl.respondido_em,
           (pl.situacao = 'aberto' and pl.prazo < now()) as atrasado
      from public.pedidos_lgpd pl
      join public.contas c on c.id = pl.conta_id
      left join auth.users u on u.id = pl.conta_id
     where p_situacao is null or pl.situacao = p_situacao
     order by (pl.situacao = 'aberto') desc,
              case when pl.situacao = 'aberto' then pl.prazo end asc,
              pl.respondido_em desc nulls last,
              pl.id;
end;
$$;
revoke all on function public.admin_pedidos_lgpd(text) from public, anon;
grant execute on function public.admin_pedidos_lgpd(text) to authenticated, service_role;

-- O admin responde (texto) e o pedido fica respondido. Responder de novo é recusado.
create or replace function public.admin_responder_pedido_lgpd(p_id uuid, p_resposta text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resposta text := btrim(coalesce(p_resposta, ''));
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if length(v_resposta) < 1 or length(v_resposta) > 4000 then
    raise exception 'RESPOSTA_INVALIDA' using errcode = '22023';
  end if;
  update public.pedidos_lgpd
     set situacao = 'respondido', resposta = v_resposta, respondido_em = now(), respondido_por = auth.uid()
   where id = p_id and situacao = 'aberto';
  if not found then
    if exists (select 1 from public.pedidos_lgpd where id = p_id) then
      raise exception 'PEDIDO_JA_RESPONDIDO' using errcode = '22023';
    end if;
    raise exception 'PEDIDO_NAO_ENCONTRADO' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.admin_responder_pedido_lgpd(uuid, text) from public, anon;
grant execute on function public.admin_responder_pedido_lgpd(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. admin_resumo com os pedidos LGPD (o restante é idêntico ao da 0042)
-- ---------------------------------------------------------------------------
create or replace function public.admin_resumo()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_mes date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
  v_personais jsonb;
  v_alunos jsonb;
  v_planos jsonb;
  v_financeiro jsonb;
  v_pendencias jsonb;
  v_prev_valor numeric;
  v_prev_qtd int;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;

  select jsonb_build_object(
           'total', count(*),
           'ativos', count(*) filter (where p.situacao_cadastro = 'ativo'),
           'em_analise', count(*) filter (where p.situacao_cadastro = 'em_analise'),
           'desativados', count(*) filter (where p.situacao_cadastro = 'desativado'),
           'encerrados', count(*) filter (where p.situacao_cadastro = 'encerrado'),
           'novos_mes', count(*) filter (where (c.criado_em at time zone 'America/Sao_Paulo')::date >= v_mes))
    into v_personais
    from public.personais p join public.contas c on c.id = p.id;

  select jsonb_build_object(
           'total', count(*),
           'ativos', count(*) filter (where not al.arquivado),
           'novos_mes', count(*) filter (where (al.criado_em at time zone 'America/Sao_Paulo')::date >= v_mes))
    into v_alunos
    from public.alunos al;

  with f as (
    select public.faixa_plano(c.criado_em, a.plano_id, a.valido_ate) as faixa,
           (not public.em_mes_gratis(c.criado_em) and a.valido_ate is not null and a.valido_ate < v_hoje) as vencida
      from public.personais p
      join public.contas c on c.id = p.id
      left join public.assinaturas a on a.personal_id = p.id
  )
  select jsonb_build_object(
           'mes_gratis', (select count(*) from f where faixa = 'mes_gratis'),
           'vencidas', (select count(*) from f where vencida),
           'por_plano', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', pl.id, 'nome', pl.nome,
                      'quantidade', (select count(*) from f where f.faixa = pl.id))
                    order by pl.ordem nulls last, pl.id)
               from public.planos pl), '[]'::jsonb))
    into v_planos;

  -- Só PAGA conta como recebido e só PENDENTE como a receber: ESTORNADA e ESTORNO_FALHOU ficam fora.
  select jsonb_build_object(
           'recebido_mes', coalesce(sum(b.valor) filter (where b.status = 'PAGA' and b.pago_em >= v_mes), 0),
           'a_receber_trocas', coalesce(sum(b.valor) filter (where b.status = 'PENDENTE'), 0),
           'a_receber_trocas_qtd', count(*) filter (where b.status = 'PENDENTE'),
           'vencidas_valor', coalesce(sum(b.valor) filter (where b.status = 'VENCIDA' and s.personal_id is not null), 0),
           'vencidas_qtd', count(*) filter (where b.status = 'VENCIDA' and s.personal_id is not null))
    into v_financeiro
    from public.cobrancas b
    left join public.assinaturas s on s.personal_id = b.personal_id and s.asaas_subscription_id is not null;

  select coalesce(sum(coalesce(a.preco_proximo, a.preco_contratado)), 0), count(*)
    into v_prev_valor, v_prev_qtd
    from public.assinaturas a
   where a.asaas_subscription_id is not null
     and a.valido_ate >= v_mes
     and a.valido_ate < (v_mes + interval '1 month')::date
     and not exists (
       select 1 from public.cobrancas b
        where b.personal_id = a.personal_id and b.tipo = 'assinatura' and b.vencimento = a.valido_ate);

  v_financeiro := v_financeiro || jsonb_build_object(
    'a_receber_previsto', v_prev_valor,
    'a_receber_previsto_qtd', v_prev_qtd,
    'a_receber', (v_financeiro->>'a_receber_trocas')::numeric + v_prev_valor,
    'a_receber_qtd', (v_financeiro->>'a_receber_trocas_qtd')::int + v_prev_qtd);

  select jsonb_build_object(
           'aprovacoes', count(*) filter (where p.situacao_cadastro = 'em_analise'),
           'cref', count(*) filter (where p.cref_status = 'em_analise'))
    into v_pendencias
    from public.personais p;

  v_pendencias := v_pendencias || (
    select jsonb_build_object(
             'lgpd', count(*),
             'lgpd_atrasados', count(*) filter (where pl.prazo < now()))
      from public.pedidos_lgpd pl
     where pl.situacao = 'aberto');

  return jsonb_build_object(
    'personais', v_personais, 'alunos', v_alunos, 'planos', v_planos,
    'financeiro', v_financeiro, 'pendencias', v_pendencias);
end;
$$;

revoke all on function public.admin_resumo() from public, anon;
grant execute on function public.admin_resumo() to authenticated, service_role;
