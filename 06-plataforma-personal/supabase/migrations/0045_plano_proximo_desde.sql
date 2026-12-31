-- 0045_plano_proximo_desde.sql
-- Renovação manual paga antes do vencimento com descida agendada:
-- o plano menor só vale quando o ciclo já pago termina.
--
-- * assinaturas.plano_proximo_desde: quando preenchida, plano_proximo / preco_proximo já estão PAGOS e
--   passam a valer nesta data (o dia seguinte ao valido_ate do ciclo em curso). Nula: plano_proximo é só
--   uma descida agendada, ainda sem pagamento (regra de antes).
-- * limite_atual lê a troca na hora (é a regra que trava inserções e a página pública): a partir de
--   plano_proximo_desde, vale o limite de plano_proximo.
-- * rolar_planos_agendados(p_personal): grava a troca vencida (plano_id = plano_proximo, preço idem,
--   limpa os campos). Só service_role. O servidor chama antes de ler a assinatura (painel do personal,
--   tela do plano, ações de pagamento, webhook e telas do admin), então as telas e as funções do admin
--   (plano_vigente, faixa_plano) enxergam o plano certo sem mudar de assinatura.
-- Só uma coluna nova: RLS e a barreira de conta encerrada (0043) de assinaturas continuam valendo.

alter table public.assinaturas add column if not exists plano_proximo_desde date;

comment on column public.assinaturas.plano_proximo_desde is
  'Data em que plano_proximo (já pago na renovação manual antecipada) passa a valer. Nula = descida agendada ainda não paga.';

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
    from public.assinaturas a
    join public.planos pl on pl.id = case
      when a.plano_proximo_desde is not null and a.plano_proximo is not null and a.plano_proximo_desde <= v_hoje
        then a.plano_proximo
      else a.plano_id end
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
  'Limite de itens do plano em vigor: primeiro mês livre = maior entre plano3 e a assinatura; depois a assinatura vigente (valido_ate >= hoje em SP, com o plano_proximo já pago a partir de plano_proximo_desde) ou o grátis. NULL só se faltar a linha gratis (os gatilhos fecham na falha).';

revoke execute on function public.limite_atual(uuid) from public, anon;
grant execute on function public.limite_atual(uuid) to authenticated, service_role;

create or replace function public.rolar_planos_agendados(p_personal uuid default null)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_n int;
begin
  update public.assinaturas a
     set plano_id = coalesce(a.plano_proximo, a.plano_id),
         preco_contratado = case when a.plano_proximo is not null then coalesce(a.preco_proximo, a.preco_contratado)
                                 else a.preco_contratado end,
         plano_proximo = null,
         preco_proximo = null,
         plano_proximo_desde = null,
         atualizado_em = now()
   where a.plano_proximo_desde is not null
     and a.plano_proximo_desde <= v_hoje
     and (p_personal is null or a.personal_id = p_personal);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke execute on function public.rolar_planos_agendados(uuid) from public, anon, authenticated;
grant execute on function public.rolar_planos_agendados(uuid) to service_role;
