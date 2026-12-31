-- 0031_analise_no_ar.sql
-- Mudança de requisito da etapa 16c (decisão do usuário, 2026-12-11, depois da 0030):
--
-- * Cadastro incompleto enviado para análise vai AO AR NA HORA, com situacao 'em_analise'. A página
--   pública mostra o que estiver preenchido e o aviso "Cadastro em análise" (campo em_analise no JSON).
--   O admin aprova -> 'ativo' (o aviso some). Desativado continua fora do ar.
-- * Enquanto 'em_analise', o personal não cria fotos, tipos de treino, treinos prontos, academias nem
--   alunos (inclui desarquivar aluno): o banco recusa com CADASTRO_EM_ANALISE. Editar e apagar o que
--   já existe continua valendo. A agenda não é bloqueada (decisão do usuário).
-- * O bloqueio vale para quem age como o personal (auth.uid() presente); a service_role e o acesso
--   direto ao banco (sem JWT) passam, para o servidor e os scripts de manutenção.

-- ---------------------------------------------------------------------------
-- Enviar para análise: publica com a situação 'em_analise'
-- ---------------------------------------------------------------------------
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

  -- A página vai ao ar já (com o aviso); o bloqueio antigo sai junto.
  update public.personais
     set situacao_cadastro = 'em_analise',
         situacao_motivo = null,
         analise_pedida_em = now(),
         publicado = true,
         despublicado_em = null,
         despublicado_admin = false,
         despublicado_motivo = null
   where id = v_id;
end;
$$;

revoke execute on function public.enviar_para_analise() from public, anon, authenticated;
grant execute on function public.enviar_para_analise() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Leitura pública: ativo ou em análise (com o aviso), publicado e sem o bloqueio antigo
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
     or v_p.situacao_cadastro not in ('ativo', 'em_analise') then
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
    'em_analise', v_p.situacao_cadastro = 'em_analise',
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
     or v_p.situacao_cadastro not in ('ativo', 'em_analise') then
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
    'personal', jsonb_build_object('nome', v_nome, 'slug', v_p.slug, 'cidade', v_p.cidade,
                                   'em_analise', v_p.situacao_cadastro = 'em_analise')
  );
end;
$$;

revoke execute on function public.perfil_publico(text), public.treino_publico(text, uuid)
  from public, anon, authenticated;
grant execute on function public.perfil_publico(text), public.treino_publico(text, uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Em análise: nada de itens novos (fotos, tipos, treinos, academias, alunos)
-- ---------------------------------------------------------------------------
-- Security definer para ler a situação sem depender da RLS de quem chama; não grava nada.
create or replace function public.barrar_em_analise()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Servidor (service_role) e acesso direto ao banco (sem usuário) passam.
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  -- Em alunos, o UPDATE só interessa quando desarquiva (volta a ser um aluno ativo).
  -- (ifs aninhados: arquivado só existe em alunos; o campo só é lido quando a linha é um UPDATE)
  if tg_op = 'UPDATE' then
    if not (old.arquivado and not new.arquivado) then
      return new;
    end if;
  end if;
  if exists (
    select 1 from public.personais
     where id = new.personal_id and situacao_cadastro = 'em_analise'
  ) then
    raise exception 'CADASTRO_EM_ANALISE' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.barrar_em_analise() from public, anon, authenticated;

drop trigger if exists fotos_em_analise on public.fotos;
create trigger fotos_em_analise
  before insert on public.fotos
  for each row execute function public.barrar_em_analise();

drop trigger if exists tipos_treino_em_analise on public.tipos_treino;
create trigger tipos_treino_em_analise
  before insert on public.tipos_treino
  for each row execute function public.barrar_em_analise();

drop trigger if exists treinos_em_analise on public.treinos;
create trigger treinos_em_analise
  before insert on public.treinos
  for each row execute function public.barrar_em_analise();

drop trigger if exists academias_em_analise on public.academias;
create trigger academias_em_analise
  before insert on public.academias
  for each row execute function public.barrar_em_analise();

drop trigger if exists alunos_em_analise on public.alunos;
create trigger alunos_em_analise
  before insert on public.alunos
  for each row execute function public.barrar_em_analise();

drop trigger if exists alunos_em_analise_desarquivar on public.alunos;
create trigger alunos_em_analise_desarquivar
  before update of arquivado on public.alunos
  for each row execute function public.barrar_em_analise();
