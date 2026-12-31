-- 0049_estorno_parcial.sql
-- Desistir de uma troca de plano paga: além da taxa de troca, devolve a
-- diferença de cada mensalidade (ou renovação) paga no prazo da troca por um valor acima do preço que
-- voltou. É um estorno PARCIAL: a cobrança continua PAGA (não é marcada como estornada).
--
-- * cobrancas.valor_estornado: quanto já foi devolvido por estorno parcial (0 = nada).
-- * cobrancas.estorno_parcial_pendente: diferença que o Asaas recusou (ou não respondeu); o admin devolve
--   pelo painel do Asaas e o webhook (PAYMENT_PARTIALLY_REFUNDED) passa o valor para valor_estornado.
--   O código da falha fica em estorno_falha (0046).
-- Só colunas novas em cobrancas: a RLS (o personal lê as suas, ninguém escreve direto) e a barreira de
-- conta encerrada (0043) já valem para a tabela.
-- admin_resumo: "recebido no mês" desconta valor_estornado. admin_cobrancas: traz as duas colunas e põe
-- o estorno parcial pendente entre as que pedem ação do admin.

alter table public.cobrancas
  add column if not exists valor_estornado numeric(10, 2) not null default 0,
  add column if not exists estorno_parcial_pendente numeric(10, 2);

alter table public.cobrancas
  add constraint cobrancas_valor_estornado_ok check (valor_estornado >= 0 and valor_estornado <= valor),
  add constraint cobrancas_estorno_parcial_pendente_ok
    check (estorno_parcial_pendente is null or (estorno_parcial_pendente > 0 and estorno_parcial_pendente <= valor));

comment on column public.cobrancas.valor_estornado is
  'Valor já devolvido por estorno parcial (diferença de preço ao desistir da troca de plano paga). A cobrança continua PAGA.';
comment on column public.cobrancas.estorno_parcial_pendente is
  'Estorno parcial que o Asaas não fez: o admin devolve pelo painel do Asaas.';

-- ---------------------------------------------------------------------------
-- admin_resumo: igual ao da 0046, com o recebido do mês sem os estornos parciais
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

  -- Só PAGA conta como recebido (menos o que foi devolvido por estorno parcial) e só PENDENTE como a
  -- receber: ESTORNADA e ESTORNO_FALHOU ficam fora.
  select jsonb_build_object(
           'recebido_mes', coalesce(sum(b.valor - b.valor_estornado) filter (where b.status = 'PAGA' and b.pago_em >= v_mes), 0),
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

-- ---------------------------------------------------------------------------
-- admin_cobrancas: com valor_estornado e estorno_parcial_pendente (o tipo de retorno muda: recria)
-- ---------------------------------------------------------------------------
drop function if exists public.admin_cobrancas();

create function public.admin_cobrancas()
returns table (
  id text, personal_id uuid, nome text, tipo text, plano_id text, valor numeric,
  vencimento date, status text, pago_em date, valor_estornado numeric, estorno_parcial_pendente numeric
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
    select b.id, b.personal_id, c.nome, b.tipo, b.plano_id, b.valor, b.vencimento, b.status, b.pago_em,
           b.valor_estornado, b.estorno_parcial_pendente
      from public.cobrancas b
      join public.contas c on c.id = b.personal_id
     order by (b.status in ('ESTORNO_FALHOU', 'PAGA_FORA_DO_CICLO') or b.estorno_parcial_pendente is not null) desc,
              b.vencimento desc, b.id
     limit 300;
end;
$$;

revoke all on function public.admin_cobrancas() from public, anon;
grant execute on function public.admin_cobrancas() to authenticated;
