-- 0039_admin_aprovacoes.sql
-- Tela Aprovações do administrador.
-- * admin_contagem_aprovacoes(): quantos cadastros esperam aprovação (número do menu).
-- * admin_fila_aprovacoes(): ids em análise, do pedido mais antigo ao mais novo.
-- * admin_cadastro_detalhe(uuid): tudo de um cadastro para o admin conferir: dados, o que falta, CREF e a
--   prévia da página pública (mesmo formato de perfil_publico, mas sem a regra de "só ativo e publicado",
--   que esconde justamente quem está em análise). Só admin; anônimo e personal nunca chegam aqui.

create or replace function public.admin_contagem_aprovacoes()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  return (select count(*)::integer from public.personais where situacao_cadastro = 'em_analise');
end;
$$;

create or replace function public.admin_fila_aprovacoes()
returns table (id uuid, nome text, analise_pedida_em timestamptz)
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
    select p.id, c.nome, p.analise_pedida_em
      from public.personais p
      join public.contas c on c.id = p.id
     where p.situacao_cadastro = 'em_analise'
     order by p.analise_pedida_em nulls last, p.id;
end;
$$;

create or replace function public.admin_cadastro_detalhe(p_personal uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.personais%rowtype;
  v_nome text;
  v_cpf text;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  select * into v_p from public.personais where id = p_personal;
  if not found then
    return null;
  end if;
  select nome, cpf into v_nome, v_cpf from public.contas where id = v_p.id;

  return jsonb_build_object(
    'situacao_cadastro', v_p.situacao_cadastro,
    'situacao_motivo', v_p.situacao_motivo,
    'analise_pedida_em', v_p.analise_pedida_em,
    'faltando', to_jsonb(public.perfil_faltando(v_p.id)),
    'cpf', v_cpf,
    'cref_numero', v_p.cref_numero,
    'cref_uf', v_p.cref_uf,
    'cref_status', v_p.cref_status,
    'cref_motivo', v_p.cref_motivo,
    'cref_foto_path', v_p.cref_foto_path,
    'cref_enviado_em', v_p.cref_enviado_em,
    'previa', jsonb_build_object(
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
    )
  );
end;
$$;

revoke all on function public.admin_contagem_aprovacoes(), public.admin_fila_aprovacoes(),
  public.admin_cadastro_detalhe(uuid) from public, anon;
grant execute on function public.admin_contagem_aprovacoes(), public.admin_fila_aprovacoes(),
  public.admin_cadastro_detalhe(uuid) to authenticated;
