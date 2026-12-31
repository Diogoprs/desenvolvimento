-- 0041_painel_financeiro_realista.sql
-- Painel gerencial: correções do cartão "A receber" e das contagens de vencidas (revisão da 16i).
-- "A receber neste mês" = taxas de troca PENDENTES + mensalidades previstas de assinaturas ativas com
-- vencimento no mês (America/Sao_Paulo), ao preço de preco_proximo (se houver) ou preco_contratado.
-- Vencidas (cobranças e assinaturas) só contam para quem ainda tem assinatura ativa no Asaas.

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

  -- "vencida" só vale para quem ainda tem assinatura ativa no Asaas (quem cancelou voltou ao Grátis).
  with f as (
    select public.faixa_plano(c.criado_em, a.plano_id, a.valido_ate) as faixa,
           (not public.em_mes_gratis(c.criado_em) and a.valido_ate is not null and a.valido_ate < v_hoje
            and a.asaas_subscription_id is not null) as vencida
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

  -- Cobranças vencidas: só de quem ainda tem assinatura ativa (a join exige asaas_subscription_id).
  select jsonb_build_object(
           'recebido_mes', coalesce(sum(b.valor) filter (where b.status = 'PAGA' and b.pago_em >= v_mes), 0),
           'a_receber_trocas', coalesce(sum(b.valor) filter (where b.status = 'PENDENTE'), 0),
           'a_receber_trocas_qtd', count(*) filter (where b.status = 'PENDENTE'),
           'vencidas_valor', coalesce(sum(b.valor) filter (where b.status = 'VENCIDA' and s.personal_id is not null), 0),
           'vencidas_qtd', count(*) filter (where b.status = 'VENCIDA' and s.personal_id is not null))
    into v_financeiro
    from public.cobrancas b
    left join public.assinaturas s on s.personal_id = b.personal_id and s.asaas_subscription_id is not null;

  -- Mensalidades previstas: a mensalidade só vira cobrança quando o Asaas avisa que foi paga ou venceu,
  -- então a previsão sai da assinatura: vencimento (valido_ate) dentro do mês e sem cobrança desse ciclo.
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

  return jsonb_build_object(
    'personais', v_personais, 'alunos', v_alunos, 'planos', v_planos,
    'financeiro', v_financeiro, 'pendencias', v_pendencias);
end;
$$;

revoke all on function public.admin_resumo() from public, anon;
grant execute on function public.admin_resumo() to authenticated, service_role;
