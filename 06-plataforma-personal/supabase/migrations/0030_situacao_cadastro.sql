-- 0030_situacao_cadastro.sql
-- Situação do cadastro e análise pelo administrador.
--
-- * personais.situacao_cadastro: 'ativo' | 'em_analise' | 'desativado' (padrão 'ativo'), com
--   situacao_motivo (escrito pelo admin ao desativar/desaprovar), analise_pedida_em (ordem da fila)
--   e despublicado_em (o próprio personal tirou a página do ar: etiqueta "Página fora do ar por você").
-- * Quem já existe fica 'ativo'; quem tinha despublicado_admin = true vira 'desativado' (o motivo
--   antigo vem junto). O campo despublicado_admin continua existindo e sincronizado pelas RPCs do
--   admin (desativado <=> true); a leitura pública exige as duas coisas, por segurança.
-- * Página pública só com publicado = true, situacao_cadastro = 'ativo' e sem despublicado_admin
--   (perfil_publico e treino_publico; são o único caminho do anônimo até esses dados).
-- * CREF: exige número + foto da carteira; a UF passa a ser opcional (perfil_faltando e enviar_cref).
-- * publicar_perfil: desativado recusa com CADASTRO_DESATIVADO; completo publica e fica 'ativo'.
-- * enviar_para_analise(): exige nome e link; marca 'em_analise' (a página fica fora do ar até o
--   admin aprovar). Desativado pode corrigir e enviar de novo.
-- * Admin (SECURITY DEFINER, só eh_admin): aprovar_cadastro, desaprovar_cadastro (motivo),
--   desativar_cadastro (motivo), reativar_cadastro. Substituem admin_despublicar/admin_republicar.
-- * admin_personais ganha filtro por situação, CREF (número/UF), o que falta e "em análise" no topo.
-- * O gatilho proteger_campos_personal passa a proteger os campos novos.

-- ---------------------------------------------------------------------------
-- Colunas
-- ---------------------------------------------------------------------------
alter table public.personais
  add column if not exists situacao_cadastro text not null default 'ativo',
  add column if not exists situacao_motivo text,
  add column if not exists analise_pedida_em timestamptz,
  add column if not exists despublicado_em timestamptz;

alter table public.personais drop constraint if exists personais_situacao_cadastro_check;
alter table public.personais add constraint personais_situacao_cadastro_check
  check (situacao_cadastro in ('ativo', 'em_analise', 'desativado'));

alter table public.personais drop constraint if exists personais_situacao_motivo_tamanho;
alter table public.personais add constraint personais_situacao_motivo_tamanho
  check (situacao_motivo is null or length(situacao_motivo) <= 500);

-- Quem o admin já tinha despublicado vira desativado (o motivo antigo vem junto).
update public.personais
   set situacao_cadastro = 'desativado',
       situacao_motivo = coalesce(nullif(btrim(despublicado_motivo), ''), 'Retirado do ar pelo administrador.')
 where despublicado_admin and situacao_cadastro <> 'desativado';

create index if not exists personais_situacao_idx
  on public.personais (situacao_cadastro, analise_pedida_em);

-- ---------------------------------------------------------------------------
-- Gatilho: o personal não grava os campos da situação (nem os antigos)
-- ---------------------------------------------------------------------------
-- Mesma regra da 0001 (SECURITY INVOKER: current_user é quem executa o UPDATE; RPCs security
-- definer e a service_role passam), agora com situacao_cadastro, situacao_motivo,
-- analise_pedida_em, despublicado_em e despublicado_motivo. As colunas novas também não têm grant
-- de UPDATE para authenticated: o gatilho é a segunda barreira.
create or replace function public.proteger_campos_personal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') or public.eh_admin() then
    return new;
  end if;

  if new.cref_status is distinct from old.cref_status then
    raise exception 'CAMPO_PROTEGIDO:cref_status' using errcode = '42501';
  end if;
  if new.publicado is distinct from old.publicado then
    raise exception 'CAMPO_PROTEGIDO:publicado' using errcode = '42501';
  end if;
  if new.despublicado_admin is distinct from old.despublicado_admin
     or new.despublicado_motivo is distinct from old.despublicado_motivo then
    raise exception 'CAMPO_PROTEGIDO:despublicado_admin' using errcode = '42501';
  end if;
  if new.cref_numero is distinct from old.cref_numero
     or new.cref_uf is distinct from old.cref_uf
     or new.cref_foto_path is distinct from old.cref_foto_path
     or new.cref_motivo is distinct from old.cref_motivo then
    raise exception 'CAMPO_PROTEGIDO:cref' using errcode = '42501';
  end if;
  if new.situacao_cadastro is distinct from old.situacao_cadastro
     or new.situacao_motivo is distinct from old.situacao_motivo
     or new.analise_pedida_em is distinct from old.analise_pedida_em
     or new.despublicado_em is distinct from old.despublicado_em then
    raise exception 'CAMPO_PROTEGIDO:situacao_cadastro' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke execute on function public.proteger_campos_personal() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- O que falta para publicar: CREF = número + foto da carteira (UF opcional)
-- ---------------------------------------------------------------------------
create or replace function public.perfil_faltando(p_personal uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.personais%rowtype;
  v_nome text;
  v_tel text;
  v_faltando text[] := '{}';
begin
  select * into p from public.personais where id = p_personal;
  select nome into v_nome from public.contas where id = p_personal;
  v_tel := regexp_replace(coalesce(p.whatsapp, ''), '\D', '', 'g');
  if length(v_tel) > 11 and left(v_tel, 2) = '55' then
    v_tel := substr(v_tel, 3);
  end if;

  if btrim(coalesce(v_nome, '')) = '' then v_faltando := array_append(v_faltando, 'Nome'); end if;
  if btrim(coalesce(p.foto_url, '')) = '' then v_faltando := array_append(v_faltando, 'Foto de perfil'); end if;
  if btrim(coalesce(p.slug, '')) = '' then v_faltando := array_append(v_faltando, 'Link do perfil'); end if;
  if length(v_tel) not in (10, 11) then v_faltando := array_append(v_faltando, 'WhatsApp'); end if;
  if coalesce(p.cep, '') !~ '^\d{8}$' or btrim(coalesce(p.cidade, '')) = '' then
    v_faltando := array_append(v_faltando, 'CEP');
  end if;
  if btrim(coalesce(p.cref_numero, '')) = '' or btrim(coalesce(p.cref_foto_path, '')) = '' then
    v_faltando := array_append(v_faltando, 'CREF');
  end if;
  if cardinality(coalesce(p.especialidades, '{}')) = 0 then v_faltando := array_append(v_faltando, 'Especialidades'); end if;
  if btrim(coalesce(p.sobre, '')) = '' then v_faltando := array_append(v_faltando, 'Sobre mim'); end if;
  if cardinality(coalesce(p.atendimento, '{}')) = 0 then v_faltando := array_append(v_faltando, 'Formas de atendimento'); end if;
  if p.preco_aula is null then v_faltando := array_append(v_faltando, 'Preço da aula'); end if;
  if not exists (select 1 from public.tipos_treino where personal_id = p_personal) then
    v_faltando := array_append(v_faltando, 'Pelo menos 1 tipo de treino');
  end if;

  return v_faltando;
end;
$$;

revoke execute on function public.perfil_faltando(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Personal: publicar, tirar do ar e enviar para análise
-- ---------------------------------------------------------------------------
create or replace function public.publicar_perfil()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
  v_faltando text[];
  v_situacao text;
  v_bloqueado boolean;
begin
  if v_id is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;

  select situacao_cadastro, despublicado_admin into v_situacao, v_bloqueado
    from public.personais where id = v_id for update;
  if not found then
    raise exception 'NAO_E_PERSONAL' using errcode = '42501';
  end if;
  -- Desativado pelo admin nunca volta sozinho: corrige e envia para análise.
  if v_situacao = 'desativado' or v_bloqueado then
    raise exception 'CADASTRO_DESATIVADO' using errcode = '42501';
  end if;

  v_faltando := public.perfil_faltando(v_id);
  if cardinality(v_faltando) > 0 then
    raise exception 'PERFIL_INCOMPLETO:%', array_to_string(v_faltando, ',') using errcode = '22023';
  end if;

  update public.personais
     set publicado = true,
         situacao_cadastro = 'ativo',
         situacao_motivo = null,
         analise_pedida_em = null,
         despublicado_em = null
   where id = v_id;
end;
$$;

create or replace function public.despublicar_perfil()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
begin
  if v_id is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  update public.personais
     set publicado = false,
         despublicado_em = case when publicado then now() else despublicado_em end
   where id = v_id;
  if not found then
    raise exception 'NAO_E_PERSONAL' using errcode = '42501';
  end if;
end;
$$;

-- Pedido de publicação para o admin (cadastro incompleto, ou desativado que corrigiu).
-- Nome e link são sempre exigidos: sem eles a página não existe.
create or replace function public.enviar_para_analise()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
  v_slug text;
  v_nome text;
begin
  if v_id is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;

  select p.slug, c.nome into v_slug, v_nome
    from public.personais p
    join public.contas c on c.id = p.id
   where p.id = v_id
     for update of p;
  if not found then
    raise exception 'NAO_E_PERSONAL' using errcode = '42501';
  end if;
  if btrim(coalesce(v_nome, '')) = '' or btrim(coalesce(v_slug, '')) = '' then
    raise exception 'ANALISE_SEM_NOME_OU_LINK' using errcode = '22023';
  end if;

  -- O bloqueio antigo sai junto: em análise a página já fica fora do ar (leitura pública exige 'ativo').
  update public.personais
     set situacao_cadastro = 'em_analise',
         situacao_motivo = null,
         analise_pedida_em = now(),
         despublicado_admin = false,
         despublicado_motivo = null
   where id = v_id;
end;
$$;

revoke execute on function public.publicar_perfil(), public.despublicar_perfil(), public.enviar_para_analise()
  from public, anon, authenticated;
grant execute on function public.publicar_perfil() to authenticated, service_role;
grant execute on function public.despublicar_perfil() to authenticated, service_role;
grant execute on function public.enviar_para_analise() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- CREF: número e foto obrigatórios, UF opcional
-- ---------------------------------------------------------------------------
-- Sem UF, valida só o formato do número; se o número vier com /UF e o campo UF estiver vazio,
-- vale a UF escrita no número (precisa ser uma UF válida).
create or replace function public.enviar_cref(p_numero text, p_uf text, p_foto_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_texto text := upper(regexp_replace(coalesce(p_numero, ''), '\s+', '', 'g'));
  v_uf text := upper(btrim(coalesce(p_uf, '')));
  v_sufixo text;
  v_numero text;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if v_uf <> '' and v_uf <> all (array['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
                        'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']) then
    raise exception 'UF_INVALIDA';
  end if;
  if v_texto !~ '^\d{1,6}(-?[GP])?(/[A-Z]{2})?$' then
    raise exception 'CREF_INVALIDO';
  end if;
  if position('/' in v_texto) > 0 then
    v_sufixo := split_part(v_texto, '/', 2);
    if v_uf = '' then
      if v_sufixo <> all (array['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
                                'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']) then
        raise exception 'UF_INVALIDA';
      end if;
      v_uf := v_sufixo;
    elsif v_sufixo <> v_uf then
      raise exception 'CREF_INVALIDO';
    end if;
    v_texto := split_part(v_texto, '/', 1);
  end if;
  -- Normaliza para dígitos[-G|P]
  v_numero := regexp_replace(v_texto, '^(\d+)-?([GP])?$', '\1') ||
              case when v_texto ~ '[GP]$' then '-' || right(v_texto, 1) else '' end;

  if p_foto_path is null
     or p_foto_path !~ ('^' || v_uid::text || '/[^/]+$')
     or p_foto_path ~ '(^|/)\.\.?$' then
    raise exception 'FOTO_CREF_INVALIDA';
  end if;

  update public.personais
     set cref_numero = v_numero,
         cref_uf = nullif(v_uf, ''),
         cref_foto_path = p_foto_path,
         cref_status = 'em_analise',
         cref_motivo = null,
         cref_enviado_em = now()
   where id = v_uid;
  if not found then
    raise exception 'PERSONAL_NAO_ENCONTRADO';
  end if;
end;
$$;

revoke all on function public.enviar_cref(text, text, text) from public, anon;
grant execute on function public.enviar_cref(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Leitura pública: só publicado, ativo e sem o bloqueio antigo
-- ---------------------------------------------------------------------------
create or replace function public.perfil_publico(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.personais%rowtype;
  v_nome text;
begin
  select * into v_p from public.personais where slug = p_slug;
  if not found or not v_p.publicado or v_p.despublicado_admin
     or v_p.situacao_cadastro is distinct from 'ativo' then
    return null;
  end if;
  select nome into v_nome from public.contas where id = v_p.id;

  return jsonb_build_object(
    'nome', v_nome,
    'slug', v_p.slug,
    'foto_url', v_p.foto_url,
    'cidade', v_p.cidade,
    'bairro', v_p.bairro,
    'uf', v_p.uf,
    'especialidades', to_jsonb(v_p.especialidades),
    'sobre', v_p.sobre,
    'como_treino', v_p.como_treino,
    'atendimento', to_jsonb(v_p.atendimento),
    'regiao', v_p.regiao,
    'preco_aula', v_p.preco_aula,
    'preco_a_partir', v_p.preco_a_partir,
    'instagram', v_p.instagram,
    'whatsapp', v_p.whatsapp,
    'cref_verificado', v_p.cref_status = 'verificado',
    'fotos', coalesce((
      select jsonb_agg(jsonb_build_object('caminho', f.storage_path, 'legenda', f.legenda)
                       order by f.ordem, f.criado_em, f.id)
      from public.fotos f
      where f.personal_id = v_p.id
        and public.item_liberado(f.personal_id, 'fotos', f.criado_em, f.id)
    ), '[]'::jsonb),
    'tipos_treino', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'nome', t.nome, 'descricao', t.descricao,
               'duracao_min', t.duracao_min, 'preco', t.preco)
             order by t.criado_em, t.id)
      from public.tipos_treino t
      where t.personal_id = v_p.id
        and public.item_liberado(t.personal_id, 'tipos_treino', t.criado_em, t.id)
    ), '[]'::jsonb),
    'treinos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', tr.id, 'titulo', tr.titulo, 'objetivo', tr.objetivo, 'nivel', tr.nivel)
             order by tr.criado_em, tr.id)
      from public.treinos tr
      where tr.personal_id = v_p.id and not tr.rascunho
        and public.item_liberado(tr.personal_id, 'treinos', tr.criado_em, tr.id)
    ), '[]'::jsonb),
    'academias', coalesce((
      select jsonb_agg(jsonb_build_object('nome', a.nome, 'endereco', a.endereco)
                       order by a.criado_em, a.id)
      from public.academias a
      where a.personal_id = v_p.id
        and public.item_liberado(a.personal_id, 'academias', a.criado_em, a.id)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.treino_publico(p_slug text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.personais%rowtype;
  v_nome text;
  v_t public.treinos%rowtype;
begin
  select * into v_p from public.personais where slug = p_slug;
  if not found or not v_p.publicado or v_p.despublicado_admin
     or v_p.situacao_cadastro is distinct from 'ativo' then
    return null;
  end if;
  select * into v_t from public.treinos
  where id = p_id and personal_id = v_p.id and not rascunho;
  if not found or not public.item_liberado(v_t.personal_id, 'treinos', v_t.criado_em, v_t.id) then
    return null;
  end if;
  select nome into v_nome from public.contas where id = v_p.id;

  return jsonb_build_object(
    'id', v_t.id,
    'titulo', v_t.titulo,
    'objetivo', v_t.objetivo,
    'nivel', v_t.nivel,
    'descricao', v_t.descricao,
    'dias', v_t.dias,
    'personal', jsonb_build_object('nome', v_nome, 'slug', v_p.slug, 'cidade', v_p.cidade)
  );
end;
$$;

revoke execute on function public.perfil_publico(text), public.treino_publico(text, uuid)
  from public, anon, authenticated;
grant execute on function public.perfil_publico(text), public.treino_publico(text, uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Admin: lista com situação e decisões
-- ---------------------------------------------------------------------------
-- O retorno muda (colunas novas) e ganha o filtro: recria a função.
drop function if exists public.admin_personais(text);
drop function if exists public.admin_despublicar(uuid, text);
drop function if exists public.admin_republicar(uuid);

-- Plano em vigor: mesma regra da 0025 (primeiro mês livre = plano3, salvo assinatura maior vigente).
-- "Em análise" vem no topo (pedido mais antigo primeiro); depois por nome.
create or replace function public.admin_personais(p_busca text default null, p_situacao text default null)
returns table (
  id uuid, nome text, slug text, cidade text, cref_status text, cref_numero text, cref_uf text,
  plano_em_vigor text, valido_ate date, publicado boolean, despublicado_admin boolean,
  situacao_cadastro text, situacao_motivo text, analise_pedida_em timestamptz, faltando text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_busca text := nullif(btrim(coalesce(p_busca, '')), '');
  v_situacao text := nullif(btrim(coalesce(p_situacao, '')), '');
  v_padrao text;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if v_situacao is not null and v_situacao not in ('ativo', 'em_analise', 'desativado') then
    raise exception 'SITUACAO_INVALIDA' using errcode = '22023';
  end if;
  if v_busca is not null then
    v_padrao := '%' || replace(replace(replace(v_busca, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return query
    select p.id, c.nome, p.slug, p.cidade, p.cref_status, p.cref_numero, p.cref_uf,
           (case
              when (v_hoje < (c.criado_em at time zone 'America/Sao_Paulo')::date + interval '1 month')
                   and (a.plano_id is null or a.valido_ate is null or a.valido_ate < v_hoje
                        or (select pl.limite from public.planos pl where pl.id = 'plano3')
                           >= (select pl.limite from public.planos pl where pl.id = a.plano_id))
                then 'plano3'
              when a.valido_ate is not null and a.valido_ate >= v_hoje then a.plano_id
              when (v_hoje < (c.criado_em at time zone 'America/Sao_Paulo')::date + interval '1 month') then 'plano3'
              else 'gratis'
            end)::text,
           a.valido_ate, p.publicado, p.despublicado_admin,
           p.situacao_cadastro, p.situacao_motivo, p.analise_pedida_em,
           public.perfil_faltando(p.id)
      from public.personais p
      join public.contas c on c.id = p.id
      left join public.assinaturas a on a.personal_id = p.id
     where (v_situacao is null or p.situacao_cadastro = v_situacao)
       and (v_padrao is null
            or c.nome ilike v_padrao escape '\'
            or p.slug ilike v_padrao escape '\')
     order by (p.situacao_cadastro = 'em_analise') desc,
              case when p.situacao_cadastro = 'em_analise' then p.analise_pedida_em end nulls last,
              c.nome, p.id
     limit 500;
end;
$$;

-- Aprovar: só de 'em_analise'. Fica ativo e a página vai ao ar.
create or replace function public.aprovar_cadastro(p_personal uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_situacao text;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  select situacao_cadastro into v_situacao from public.personais where id = p_personal for update;
  if not found then
    raise exception 'PERSONAL_NAO_ENCONTRADO' using errcode = '22023';
  end if;
  if v_situacao <> 'em_analise' then
    raise exception 'SITUACAO_MUDOU' using errcode = '22023';
  end if;
  update public.personais
     set situacao_cadastro = 'ativo',
         situacao_motivo = null,
         analise_pedida_em = null,
         publicado = true,
         despublicado_em = null,
         despublicado_admin = false,
         despublicado_motivo = null
   where id = p_personal;
end;
$$;

-- Desaprovar (de 'em_analise') e desativar (de 'ativo'): ficam 'desativado', com motivo.
create or replace function public.desaprovar_cadastro(p_personal uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_situacao text;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if v_motivo is null then
    raise exception 'MOTIVO_OBRIGATORIO' using errcode = '22023';
  end if;
  if length(v_motivo) > 500 then
    raise exception 'MOTIVO_LONGO' using errcode = '22023';
  end if;
  select situacao_cadastro into v_situacao from public.personais where id = p_personal for update;
  if not found then
    raise exception 'PERSONAL_NAO_ENCONTRADO' using errcode = '22023';
  end if;
  if v_situacao <> 'em_analise' then
    raise exception 'SITUACAO_MUDOU' using errcode = '22023';
  end if;
  update public.personais
     set situacao_cadastro = 'desativado',
         situacao_motivo = v_motivo,
         analise_pedida_em = null,
         despublicado_admin = true,
         despublicado_motivo = v_motivo
   where id = p_personal;
end;
$$;

create or replace function public.desativar_cadastro(p_personal uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_situacao text;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if v_motivo is null then
    raise exception 'MOTIVO_OBRIGATORIO' using errcode = '22023';
  end if;
  if length(v_motivo) > 500 then
    raise exception 'MOTIVO_LONGO' using errcode = '22023';
  end if;
  select situacao_cadastro into v_situacao from public.personais where id = p_personal for update;
  if not found then
    raise exception 'PERSONAL_NAO_ENCONTRADO' using errcode = '22023';
  end if;
  if v_situacao <> 'ativo' then
    raise exception 'SITUACAO_MUDOU' using errcode = '22023';
  end if;
  update public.personais
     set situacao_cadastro = 'desativado',
         situacao_motivo = v_motivo,
         despublicado_admin = true,
         despublicado_motivo = v_motivo
   where id = p_personal;
end;
$$;

-- Reativar: só de 'desativado'. Volta a 'ativo'; a página volta se estava publicada.
create or replace function public.reativar_cadastro(p_personal uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_situacao text;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  select situacao_cadastro into v_situacao from public.personais where id = p_personal for update;
  if not found then
    raise exception 'PERSONAL_NAO_ENCONTRADO' using errcode = '22023';
  end if;
  if v_situacao <> 'desativado' then
    raise exception 'SITUACAO_MUDOU' using errcode = '22023';
  end if;
  update public.personais
     set situacao_cadastro = 'ativo',
         situacao_motivo = null,
         despublicado_admin = false,
         despublicado_motivo = null
   where id = p_personal;
end;
$$;

revoke all on function
  public.admin_personais(text, text),
  public.aprovar_cadastro(uuid),
  public.desaprovar_cadastro(uuid, text),
  public.desativar_cadastro(uuid, text),
  public.reativar_cadastro(uuid)
from public, anon;
grant execute on function
  public.admin_personais(text, text),
  public.aprovar_cadastro(uuid),
  public.desaprovar_cadastro(uuid, text),
  public.desativar_cadastro(uuid, text),
  public.reativar_cadastro(uuid)
to authenticated;
