-- 0009_perfil_publico_leitura.sql
-- Leitura pública da página do personal (sem login).
--
-- * perfil_publico(slug): devolve o perfil publicado com os itens liberados pelo plano
--   (fotos, tipos de treino, treinos prontos e academias), ou null.
-- * treino_publico(slug, id): um treino pronto (com os dias) de um perfil publicado, ou null.
--
-- Security definer: enxergam todas as linhas, e só elas decidem o que sai. Por isso chamam
-- item_liberado aqui dentro (ela conta as linhas visíveis a quem chama e não é concedida ao anon).
-- Nunca saem: cpf, cep, lat/lng, cref_numero, cref_foto_path, alunos. O host da foto de perfil
-- não é fixado no banco: a página só a usa se vier do bucket avatares do projeto. As fotos do
-- portfólio saem como caminho no bucket (a página monta a URL pública).

create function public.perfil_publico(p_slug text)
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
  if not found or not v_p.publicado or v_p.despublicado_admin then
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

create function public.treino_publico(p_slug text, p_id uuid)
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
  if not found or not v_p.publicado or v_p.despublicado_admin then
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
