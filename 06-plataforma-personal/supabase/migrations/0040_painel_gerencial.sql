-- 0040_painel_gerencial.sql
-- Painel gerencial do administrador.
--
-- * Regra do plano num lugar só: em_mes_gratis(criado_em) e plano_vigente(criado_em, plano, valido_ate),
--   a mesma regra de limite_atual / admin_personais / planoEfetivo (src/lib/planos/ciclo.ts):
--   primeiro mês livre = plano3 (salvo assinatura vigente maior); depois a assinatura vigente
--   (valido_ate >= hoje em SP) ou o grátis. faixa_plano() junta as duas para o resumo e os filtros:
--   'mes_gratis' | 'gratis' | 'plano1' | ...
-- * historico_personal: cada mudança de situação do cadastro ou do CREF (gatilho em personais), com
--   motivo, quem fez e quando. Começa a valer a partir desta migração (antes não havia registro).
-- * exportacoes_admin: quem exportou qual planilha (CSV), com os filtros, o número de linhas e quando.
-- * RPCs só para admin (SECURITY DEFINER, eh_admin(), search_path vazio, sem execute para anon):
--   admin_resumo(), admin_personais_lista(...), admin_ficha_personal(uuid), admin_alunos(...),
--   admin_personais_opcoes(), admin_exportar_personais(...), admin_exportar_alunos(...).
-- * CPF: as listas, a ficha e as exportações só devolvem o CPF mascarado (***.456.789-**).
-- * "Encerrado": o resumo já conta situacao_cadastro = 'encerrado' (hoje sempre 0, a
--   restrição ainda não aceita esse valor); os filtros aceitam qualquer situação.

-- ---------------------------------------------------------------------------
-- 1. Regra do plano (funções internas: só as RPCs security definer chamam)
-- ---------------------------------------------------------------------------
create or replace function public.em_mes_gratis(p_criado timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'America/Sao_Paulo')::date
         < ((p_criado at time zone 'America/Sao_Paulo')::date + interval '1 month')::date;
$$;

create or replace function public.plano_vigente(p_criado timestamptz, p_plano text, p_valido_ate date)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_plano is not null and p_valido_ate is not null
         and p_valido_ate >= (now() at time zone 'America/Sao_Paulo')::date
         and not (public.em_mes_gratis(p_criado)
                  and (select pl.limite from public.planos pl where pl.id = 'plano3')
                      >= (select pl.limite from public.planos pl where pl.id = p_plano))
      then p_plano
    when public.em_mes_gratis(p_criado) then 'plano3'
    else 'gratis'
  end;
$$;

create or replace function public.faixa_plano(p_criado timestamptz, p_plano text, p_valido_ate date)
returns text
language sql
stable
set search_path = ''
as $$
  select case when public.em_mes_gratis(p_criado) then 'mes_gratis'
              else public.plano_vigente(p_criado, p_plano, p_valido_ate) end;
$$;

create or replace function public.cpf_mascarado(p_cpf text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_cpf ~ '^\d{11}$'
              then '***.' || substr(p_cpf, 4, 3) || '.' || substr(p_cpf, 7, 3) || '-**'
              else '***' end;
$$;

revoke all on function public.em_mes_gratis(timestamptz), public.plano_vigente(timestamptz, text, date),
  public.faixa_plano(timestamptz, text, date), public.cpf_mascarado(text)
from public, anon, authenticated;
grant execute on function public.em_mes_gratis(timestamptz), public.plano_vigente(timestamptz, text, date),
  public.faixa_plano(timestamptz, text, date), public.cpf_mascarado(text)
to service_role;

-- ---------------------------------------------------------------------------
-- 2. Histórico de decisões do cadastro e do CREF
-- ---------------------------------------------------------------------------
create table if not exists public.historico_personal (
  id bigint generated always as identity primary key,
  personal_id uuid not null references public.personais (id) on delete cascade,
  tipo text not null check (tipo in ('situacao', 'cref')),
  de text,
  para text not null,
  motivo text,
  por uuid,
  em timestamptz not null default now()
);
create index if not exists historico_personal_idx on public.historico_personal (personal_id, em desc);

alter table public.historico_personal enable row level security;
drop policy if exists historico_personal_admin_select on public.historico_personal;
create policy historico_personal_admin_select on public.historico_personal
  for select to authenticated using ((select public.eh_admin()));
revoke all on public.historico_personal from public, anon, authenticated;
grant select on public.historico_personal to authenticated;
grant all on public.historico_personal to service_role;

-- Security definer só para gravar no histórico (sem grant de escrita para ninguém).
-- por = auth.uid(): o admin que decidiu, o próprio personal (enviar para análise, enviar CREF) ou
-- nulo (servidor).
create or replace function public.registrar_historico_personal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.situacao_cadastro is distinct from old.situacao_cadastro then
    insert into public.historico_personal (personal_id, tipo, de, para, motivo, por)
    values (new.id, 'situacao', old.situacao_cadastro, new.situacao_cadastro, new.situacao_motivo, auth.uid());
  end if;
  if new.cref_status is distinct from old.cref_status then
    insert into public.historico_personal (personal_id, tipo, de, para, motivo, por)
    values (new.id, 'cref', old.cref_status, new.cref_status, new.cref_motivo, auth.uid());
  end if;
  return null;
end;
$$;
revoke all on function public.registrar_historico_personal() from public, anon, authenticated;

drop trigger if exists personais_historico on public.personais;
create trigger personais_historico
  after update of situacao_cadastro, cref_status on public.personais
  for each row execute function public.registrar_historico_personal();

-- ---------------------------------------------------------------------------
-- 3. Registro das exportações (CSV)
-- ---------------------------------------------------------------------------
-- Sem FK em admin_id: o registro fica mesmo se a conta do admin for apagada (o nome vai junto).
create table if not exists public.exportacoes_admin (
  id bigint generated always as identity primary key,
  admin_id uuid not null,
  admin_nome text,
  tipo text not null check (tipo in ('personais', 'alunos')),
  filtros jsonb not null default '{}'::jsonb,
  linhas int not null,
  em timestamptz not null default now()
);
create index if not exists exportacoes_admin_em_idx on public.exportacoes_admin (em desc);

alter table public.exportacoes_admin enable row level security;
drop policy if exists exportacoes_admin_select on public.exportacoes_admin;
create policy exportacoes_admin_select on public.exportacoes_admin
  for select to authenticated using ((select public.eh_admin()));
revoke all on public.exportacoes_admin from public, anon, authenticated;
grant select on public.exportacoes_admin to authenticated;
grant all on public.exportacoes_admin to service_role;

-- ---------------------------------------------------------------------------
-- 4. Resumo em números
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

  select jsonb_build_object(
           'recebido_mes', coalesce(sum(b.valor) filter (where b.status = 'PAGA' and b.pago_em >= v_mes), 0),
           'a_receber', coalesce(sum(b.valor) filter (where b.status = 'PENDENTE'), 0),
           'a_receber_qtd', count(*) filter (where b.status = 'PENDENTE'),
           'vencidas_valor', coalesce(sum(b.valor) filter (where b.status = 'VENCIDA'), 0),
           'vencidas_qtd', count(*) filter (where b.status = 'VENCIDA'))
    into v_financeiro
    from public.cobrancas b;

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

-- ---------------------------------------------------------------------------
-- 5. Lista de personais (filtros e páginas de 50)
-- ---------------------------------------------------------------------------
-- p_plano: uma faixa ('mes_gratis', 'gratis', 'plano1', ...). p_cidade: parte do nome da cidade.
-- "Em análise" no topo (pedido mais antigo primeiro); depois por nome. total = linhas no filtro.
create or replace function public.admin_personais_lista(
  p_busca text default null, p_situacao text default null, p_plano text default null,
  p_cidade text default null, p_pagina int default 1, p_por_pagina int default 50
)
returns table (
  id uuid, nome text, cpf_mascarado text, slug text, cidade text, uf text,
  cref_status text, cref_numero text, cref_uf text,
  plano_em_vigor text, faixa_plano text, valido_ate date, publicado boolean, despublicado_admin boolean,
  situacao_cadastro text, situacao_motivo text, analise_pedida_em timestamptz, faltando text[],
  criado_em timestamptz, total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_busca text := nullif(btrim(coalesce(p_busca, '')), '');
  v_situacao text := nullif(btrim(coalesce(p_situacao, '')), '');
  v_plano text := nullif(btrim(coalesce(p_plano, '')), '');
  v_cidade text := nullif(btrim(coalesce(p_cidade, '')), '');
  v_padrao text;
  v_padrao_cidade text;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if p_pagina is null or p_pagina < 1 or p_por_pagina is null or p_por_pagina < 1 or p_por_pagina > 10000 then
    raise exception 'PAGINA_INVALIDA' using errcode = '22023';
  end if;
  if v_busca is not null then
    v_padrao := '%' || replace(replace(replace(v_busca, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  if v_cidade is not null then
    v_padrao_cidade := '%' || replace(replace(replace(v_cidade, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return query
    with base as (
      select p.id, c.nome, public.cpf_mascarado(c.cpf) as cpf_mascarado, p.slug, p.cidade, p.uf,
             p.cref_status, p.cref_numero, p.cref_uf,
             public.plano_vigente(c.criado_em, a.plano_id, a.valido_ate) as plano_em_vigor,
             public.faixa_plano(c.criado_em, a.plano_id, a.valido_ate) as faixa_plano,
             a.valido_ate, p.publicado, p.despublicado_admin,
             p.situacao_cadastro, p.situacao_motivo, p.analise_pedida_em, c.criado_em
        from public.personais p
        join public.contas c on c.id = p.id
        left join public.assinaturas a on a.personal_id = p.id
       where (v_situacao is null or p.situacao_cadastro = v_situacao)
         and (v_padrao is null or c.nome ilike v_padrao escape '\' or p.slug ilike v_padrao escape '\')
         and (v_padrao_cidade is null or p.cidade ilike v_padrao_cidade escape '\')
    ), filtrada as (
      select b.*, count(*) over () as total
        from base b
       where v_plano is null or b.faixa_plano = v_plano
    )
    select f.id, f.nome, f.cpf_mascarado, f.slug, f.cidade, f.uf, f.cref_status, f.cref_numero, f.cref_uf,
           f.plano_em_vigor, f.faixa_plano, f.valido_ate, f.publicado, f.despublicado_admin,
           f.situacao_cadastro, f.situacao_motivo, f.analise_pedida_em,
           public.perfil_faltando(f.id), f.criado_em, f.total
      from filtrada f
     order by (f.situacao_cadastro = 'em_analise') desc,
              case when f.situacao_cadastro = 'em_analise' then f.analise_pedida_em end nulls last,
              f.nome, f.id
     limit p_por_pagina offset (p_pagina - 1) * p_por_pagina;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Ficha completa de um personal
-- ---------------------------------------------------------------------------
create or replace function public.admin_ficha_personal(p_personal uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_mes date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
  v_p public.personais%rowtype;
  v_c public.contas%rowtype;
  v_a public.assinaturas%rowtype;
  v_email text;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  select * into v_p from public.personais where id = p_personal;
  if not found then
    return null;
  end if;
  select * into v_c from public.contas where id = v_p.id;
  select * into v_a from public.assinaturas where personal_id = v_p.id;
  select u.email into v_email from auth.users u where u.id = v_p.id;

  return jsonb_build_object(
    'dados', jsonb_build_object(
      'nome', v_c.nome,
      'email', v_email,
      'cpf_mascarado', public.cpf_mascarado(v_c.cpf),
      'criado_em', v_c.criado_em,
      'slug', v_p.slug,
      'whatsapp', v_p.whatsapp,
      'instagram', v_p.instagram,
      'bairro', v_p.bairro,
      'cidade', v_p.cidade,
      'uf', v_p.uf,
      'publicado', v_p.publicado,
      'no_ar', v_p.publicado and v_p.situacao_cadastro = 'ativo' and not v_p.despublicado_admin
    ),
    'situacao', jsonb_build_object(
      'situacao_cadastro', v_p.situacao_cadastro,
      'situacao_motivo', v_p.situacao_motivo,
      'analise_pedida_em', v_p.analise_pedida_em,
      'faltando', to_jsonb(public.perfil_faltando(v_p.id))
    ),
    'cref', jsonb_build_object(
      'numero', v_p.cref_numero,
      'uf', v_p.cref_uf,
      'status', v_p.cref_status,
      'motivo', v_p.cref_motivo,
      'enviado_em', v_p.cref_enviado_em
    ),
    'historico', coalesce((
      select jsonb_agg(jsonb_build_object(
               'tipo', h.tipo, 'de', h.de, 'para', h.para, 'motivo', h.motivo, 'em', h.em,
               'por', case when h.por is null then 'sistema'
                           when h.por = v_p.id then 'personal'
                           else 'admin' end,
               'por_nome', (select c2.nome from public.contas c2 where c2.id = h.por))
             order by h.em desc, h.id desc)
        from (select * from public.historico_personal hp
               where hp.personal_id = v_p.id order by hp.em desc, hp.id desc limit 50) h
    ), '[]'::jsonb),
    'plano', jsonb_build_object(
      'plano_em_vigor', public.plano_vigente(v_c.criado_em, v_a.plano_id, v_a.valido_ate),
      'em_mes_gratis', public.em_mes_gratis(v_c.criado_em),
      'mes_gratis_ate', (((v_c.criado_em at time zone 'America/Sao_Paulo')::date + interval '1 month')::date - 1),
      'vencida', (not public.em_mes_gratis(v_c.criado_em) and v_a.valido_ate is not null and v_a.valido_ate < v_hoje),
      'assinatura', case when v_a.personal_id is null then null else jsonb_build_object(
        'plano_id', v_a.plano_id,
        'preco_contratado', v_a.preco_contratado,
        'valido_ate', v_a.valido_ate,
        'plano_proximo', v_a.plano_proximo,
        'ativa', v_a.asaas_subscription_id is not null
      ) end
    ),
    'cobrancas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'tipo', b.tipo, 'plano_id', b.plano_id, 'valor', b.valor,
               'vencimento', b.vencimento, 'status', b.status, 'pago_em', b.pago_em)
             order by b.vencimento desc, b.id)
        from (select * from public.cobrancas cb
               where cb.personal_id = v_p.id order by cb.vencimento desc, cb.id limit 24) b
    ), '[]'::jsonb),
    'alunos', jsonb_build_object(
      'total', (select count(*) from public.alunos al where al.personal_id = v_p.id),
      'ativos', (select count(*) from public.alunos al where al.personal_id = v_p.id and not al.arquivado),
      'lista', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', al.id, 'nome', al.nome, 'arquivado', al.arquivado, 'criado_em', al.criado_em)
               order by al.arquivado, al.nome, al.id)
          from (select * from public.alunos x
                 where x.personal_id = v_p.id order by x.arquivado, x.nome, x.id limit 100) al
      ), '[]'::jsonb)
    ),
    'agenda', jsonb_build_object(
      'proximas_7_dias', (select count(*) from public.aulas au
                           where au.personal_id = v_p.id and au.status = 'marcada'
                             and lower(au.periodo) >= now() and lower(au.periodo) < now() + interval '7 days'),
      'proxima_aula', (select min(lower(au.periodo)) from public.aulas au
                        where au.personal_id = v_p.id and au.status = 'marcada' and lower(au.periodo) >= now()),
      'aulas_mes', (select count(*) from public.aulas au
                     where au.personal_id = v_p.id and au.status <> 'cancelada'
                       and (lower(au.periodo) at time zone 'America/Sao_Paulo')::date >= v_mes
                       and (lower(au.periodo) at time zone 'America/Sao_Paulo')::date < (v_mes + interval '1 month')::date),
      'canceladas_mes', (select count(*) from public.aulas au
                          where au.personal_id = v_p.id and au.status = 'cancelada'
                            and (lower(au.periodo) at time zone 'America/Sao_Paulo')::date >= v_mes
                            and (lower(au.periodo) at time zone 'America/Sao_Paulo')::date < (v_mes + interval '1 month')::date),
      'series_ativas', (select count(*) from public.series_aula s
                         where s.personal_id = v_p.id and (s.fim is null or s.fim >= v_hoje))
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Alunos da plataforma
-- ---------------------------------------------------------------------------
-- Cada linha é um aluno de um personal. outros_personais: outros personais da mesma pessoa (mesma
-- conta de aluno, Parte 2). p_situacao: 'ativo' | 'arquivado' | nulo.
create or replace function public.admin_alunos(
  p_busca text default null, p_personal uuid default null, p_situacao text default null,
  p_pagina int default 1, p_por_pagina int default 50
)
returns table (
  id uuid, nome text, personal_id uuid, personal_nome text, personal_slug text,
  arquivado boolean, criado_em timestamptz, outros_personais text[], total bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_busca text := nullif(btrim(coalesce(p_busca, '')), '');
  v_situacao text := nullif(btrim(coalesce(p_situacao, '')), '');
  v_padrao text;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if v_situacao is not null and v_situacao not in ('ativo', 'arquivado') then
    raise exception 'SITUACAO_INVALIDA' using errcode = '22023';
  end if;
  if p_pagina is null or p_pagina < 1 or p_por_pagina is null or p_por_pagina < 1 or p_por_pagina > 10000 then
    raise exception 'PAGINA_INVALIDA' using errcode = '22023';
  end if;
  if v_busca is not null then
    v_padrao := '%' || replace(replace(replace(v_busca, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return query
    select al.id, al.nome, al.personal_id, c.nome, p.slug, al.arquivado, al.criado_em,
           case when al.conta_id is null then '{}'::text[] else coalesce((
             select array_agg(distinct c2.nome order by c2.nome)
               from public.alunos o join public.contas c2 on c2.id = o.personal_id
              where o.conta_id = al.conta_id and o.personal_id <> al.personal_id), '{}'::text[]) end,
           count(*) over ()
      from public.alunos al
      join public.personais p on p.id = al.personal_id
      join public.contas c on c.id = al.personal_id
     where (v_padrao is null or al.nome ilike v_padrao escape '\')
       and (p_personal is null or al.personal_id = p_personal)
       and (v_situacao is null or al.arquivado = (v_situacao = 'arquivado'))
     order by al.nome, c.nome, al.id
     limit p_por_pagina offset (p_pagina - 1) * p_por_pagina;
end;
$$;

-- Personais que têm alunos (para o filtro da lista de alunos).
create or replace function public.admin_personais_opcoes()
returns table (id uuid, nome text, alunos bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  return query
    select c.id, c.nome, count(al.id)
      from public.alunos al join public.contas c on c.id = al.personal_id
     group by c.id, c.nome
     order by c.nome, c.id
     limit 1000;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Exportações (CSV): devolvem as linhas e registram quem exportou
-- ---------------------------------------------------------------------------
create or replace function public.admin_exportar_personais(
  p_busca text default null, p_situacao text default null, p_plano text default null, p_cidade text default null
)
returns table (
  id uuid, nome text, cpf_mascarado text, slug text, cidade text, uf text,
  cref_status text, cref_numero text, cref_uf text,
  plano_em_vigor text, faixa_plano text, valido_ate date, publicado boolean, despublicado_admin boolean,
  situacao_cadastro text, situacao_motivo text, analise_pedida_em timestamptz, faltando text[],
  criado_em timestamptz, total bigint
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  return query select * from public.admin_personais_lista(p_busca, p_situacao, p_plano, p_cidade, 1, 10000);
  get diagnostics v_n = row_count;
  insert into public.exportacoes_admin (admin_id, admin_nome, tipo, filtros, linhas)
  values ((select auth.uid()), (select c.nome from public.contas c where c.id = (select auth.uid())), 'personais',
          jsonb_strip_nulls(jsonb_build_object('busca', p_busca, 'situacao', p_situacao, 'plano', p_plano, 'cidade', p_cidade)),
          v_n);
end;
$$;

create or replace function public.admin_exportar_alunos(
  p_busca text default null, p_personal uuid default null, p_situacao text default null
)
returns table (
  id uuid, nome text, personal_id uuid, personal_nome text, personal_slug text,
  arquivado boolean, criado_em timestamptz, outros_personais text[], total bigint
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  return query select * from public.admin_alunos(p_busca, p_personal, p_situacao, 1, 10000);
  get diagnostics v_n = row_count;
  insert into public.exportacoes_admin (admin_id, admin_nome, tipo, filtros, linhas)
  values ((select auth.uid()), (select c.nome from public.contas c where c.id = (select auth.uid())), 'alunos',
          jsonb_strip_nulls(jsonb_build_object('busca', p_busca, 'personal', p_personal, 'situacao', p_situacao)),
          v_n);
end;
$$;

revoke all on function
  public.admin_resumo(),
  public.admin_personais_lista(text, text, text, text, int, int),
  public.admin_ficha_personal(uuid),
  public.admin_alunos(text, uuid, text, int, int),
  public.admin_personais_opcoes(),
  public.admin_exportar_personais(text, text, text, text),
  public.admin_exportar_alunos(text, uuid, text)
from public, anon;
grant execute on function
  public.admin_resumo(),
  public.admin_personais_lista(text, text, text, text, int, int),
  public.admin_ficha_personal(uuid),
  public.admin_alunos(text, uuid, text, int, int),
  public.admin_personais_opcoes(),
  public.admin_exportar_personais(text, text, text, text),
  public.admin_exportar_alunos(text, uuid, text)
to authenticated, service_role;
