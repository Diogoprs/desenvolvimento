-- 0057_ajustes_lancamento.sql
-- Ajustes antes do lançamento.
--
-- * H1 consultas_cadastro: cada consulta "conta encerrada?" do cadastro (antes de criar o login), por
--   chave: o IP e cada dado consultado (e-mail, CPF), sempre como resumo HMAC calculado no servidor
--   (nunca o dado em claro). consumir_consulta_cadastro(p_chaves, p_limites) confere e conta de uma vez
--   (janela móvel de 1 hora): passou do limite em alguma chave, recusa e não conta. Linhas com mais de
--   1 dia saem na própria chamada. Só a service_role. TABELA NOVA COM RLS: recebe as duas barreiras
--   (0043 e 0051).
-- * H3 pendencias_asaas ganha três tipos só para o admin conferir (a rotina diária não refaz):
--     estorno_no_asaas    pagamento PAGA estornado direto no Asaas: a cobrança vira ESTORNADA, o plano não muda;
--     contestacao         contestação (chargeback) de um pagamento no cartão: nada muda sozinho;
--     assinatura_apagada  assinatura apagada no Asaas com a renovação automática ainda ligada aqui: o acesso
--                         não é cortado.
-- * H4 fila_cref e admin_resumo (pendencias.cref) deixam de fora os personais com a conta encerrada.
--   admin_resumo: o resto é idêntico ao da 0049.
-- * H5 cobranca_diaria_candidatos_pagina(p_hoje, p_apos_ate, p_apos_id, p_limite): mesma consulta de
--   cobranca_diaria_candidatos (0056), em páginas pela chave (valido_ate, personal_id), para a rotina
--   diária passar por todos os candidatos (a versão da 0056 parava em 2000). Só service_role.
-- * H6 portfolio: o envio de arquivo para a pasta do personal é recusado quando ela já tem
--   limite de fotos do plano + 5 arquivos (policy RESTRICTIVE portfolio_insert_cota em storage.objects).
--   Arquivos sem linha em fotos deixam de ser ilimitados; a margem de 5 cobre envios que falharam no meio.

-- ---------------------------------------------------------------------------
-- 1. H1: limite das consultas do cadastro
-- ---------------------------------------------------------------------------
create table if not exists public.consultas_cadastro (
  id bigint generated always as identity primary key,
  chave text not null check (length(chave) between 1 and 100),
  em timestamptz not null default now()
);
create index if not exists consultas_cadastro_chave_idx on public.consultas_cadastro (chave, em desc);
create index if not exists consultas_cadastro_em_idx on public.consultas_cadastro (em);

alter table public.consultas_cadastro enable row level security;
revoke all on public.consultas_cadastro from public, anon, authenticated;
grant all on public.consultas_cadastro to service_role;

-- Barreira da conta encerrada (0043).
drop policy if exists encerrada_sem_acesso on public.consultas_cadastro;
create policy encerrada_sem_acesso on public.consultas_cadastro
  as restrictive for all to authenticated
  using (not (select public.eu_encerrado())) with check (not (select public.eu_encerrado()));
drop trigger if exists zz_bloquear_conta_encerrada on public.consultas_cadastro;
create trigger zz_bloquear_conta_encerrada
  before insert or update or delete on public.consultas_cadastro
  for each statement execute function public.bloquear_conta_encerrada();

-- Barreira da verificação em duas etapas (0051).
drop policy if exists verificacao_exigida on public.consultas_cadastro;
create policy verificacao_exigida on public.consultas_cadastro
  as restrictive for all to authenticated
  using (not (select public.verificacao_pendente())) with check (not (select public.verificacao_pendente()));
drop trigger if exists zz_exigir_verificacao on public.consultas_cadastro;
create trigger zz_exigir_verificacao
  before insert or update or delete on public.consultas_cadastro
  for each statement execute function public.bloquear_verificacao_pendente();

-- true: dentro do limite em todas as chaves (a consulta foi contada). false: alguma chave já tem p_limites[i]
-- consultas na última hora (nada é contado). Chaves e limites em pares; no máximo 5 chaves.
create or replace function public.consumir_consulta_cadastro(p_chaves text[], p_limites int[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  i int;
  v_n int := coalesce(array_length(p_chaves, 1), 0);
begin
  if v_n = 0 or v_n > 5 or v_n <> coalesce(array_length(p_limites, 1), 0) then
    raise exception 'CHAVES_INVALIDAS' using errcode = '22023';
  end if;
  delete from public.consultas_cadastro where em < now() - interval '1 day';
  -- Mesma ordem de travas em toda chamada (sem impasse entre duas consultas ao mesmo tempo).
  for i in select g from generate_series(1, v_n) g order by p_chaves[g] loop
    if p_chaves[i] is null or length(p_chaves[i]) not between 1 and 100 or p_limites[i] is null or p_limites[i] < 1 then
      raise exception 'CHAVES_INVALIDAS' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtext('consulta_cadastro:' || p_chaves[i]));
  end loop;
  for i in 1 .. v_n loop
    if (select count(*) from public.consultas_cadastro c
         where c.chave = p_chaves[i] and c.em > now() - interval '1 hour') >= p_limites[i] then
      return false;
    end if;
  end loop;
  insert into public.consultas_cadastro (chave) select unnest(p_chaves);
  return true;
end;
$$;
revoke all on function public.consumir_consulta_cadastro(text[], int[]) from public, anon, authenticated;
grant execute on function public.consumir_consulta_cadastro(text[], int[]) to service_role;

-- ---------------------------------------------------------------------------
-- 2. H3: pendências só para o admin conferir
-- ---------------------------------------------------------------------------
alter table public.pendencias_asaas drop constraint if exists pendencias_asaas_tipo_check;
alter table public.pendencias_asaas add constraint pendencias_asaas_tipo_check
  check (tipo in ('cancelar_assinatura', 'cancelar_cobranca', 'valor_assinatura', 'estornar_pagamento',
                  'estorno_no_asaas', 'contestacao', 'assinatura_apagada'));

-- ---------------------------------------------------------------------------
-- 3. H4: fila do CREF sem contas encerradas
-- ---------------------------------------------------------------------------
create or replace function public.fila_cref()
returns table (
  personal_id uuid, nome text, cpf text, cref_numero text, cref_uf text,
  cref_foto_path text, enviado_em timestamptz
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
    select p.id, c.nome, c.cpf, p.cref_numero, p.cref_uf, p.cref_foto_path, p.cref_enviado_em
      from public.personais p
      join public.contas c on c.id = p.id
     where p.cref_status = 'em_analise'
       and c.encerrada_em is null
     order by p.cref_enviado_em nulls last, p.id;
end;
$$;
revoke all on function public.fila_cref() from public, anon;
grant execute on function public.fila_cref() to authenticated;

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

  -- CREF para conferir: só de contas não encerradas (mesma regra de fila_cref).
  select jsonb_build_object(
           'aprovacoes', count(*) filter (where p.situacao_cadastro = 'em_analise'),
           'cref', count(*) filter (where p.cref_status = 'em_analise' and c.encerrada_em is null))
    into v_pendencias
    from public.personais p
    join public.contas c on c.id = p.id;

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
-- 4. H5: candidatos da cobrança diária em páginas
-- ---------------------------------------------------------------------------
-- Página seguinte depois de (p_apos_ate, p_apos_id); os dois nulos = primeira página. p_limite de 1 a 1000.
create or replace function public.cobranca_diaria_candidatos_pagina(
  p_hoje date, p_apos_ate date, p_apos_id uuid, p_limite int
)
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
     and (p_apos_ate is null or p_apos_id is null or (a.valido_ate, a.personal_id) > (p_apos_ate, p_apos_id))
   order by a.valido_ate, a.personal_id
   limit least(greatest(coalesce(p_limite, 500), 1), 1000);
$$;
revoke all on function public.cobranca_diaria_candidatos_pagina(date, date, uuid, int) from public, anon, authenticated;
grant execute on function public.cobranca_diaria_candidatos_pagina(date, date, uuid, int) to service_role;

-- ---------------------------------------------------------------------------
-- 5. H6: cota de arquivos na pasta do portfólio
-- ---------------------------------------------------------------------------
-- O personal logado ainda pode enviar um arquivo ao portfólio? Arquivos na pasta dele < limite de fotos + 5.
create or replace function public.portfolio_cabe_arquivo()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limite int;
  v_arquivos int;
begin
  if v_uid is null then
    return false;
  end if;
  v_limite := coalesce(public.limite_item(v_uid, 'fotos'), 0);
  select count(*) into v_arquivos
    from storage.objects o
   where o.bucket_id = 'portfolio' and o.name like v_uid::text || '/%';
  return v_arquivos < v_limite + 5;
end;
$$;
revoke all on function public.portfolio_cabe_arquivo() from public, anon;
grant execute on function public.portfolio_cabe_arquivo() to authenticated;

drop policy if exists portfolio_insert_cota on storage.objects;
create policy portfolio_insert_cota on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'portfolio' or (select public.portfolio_cabe_arquivo()));
