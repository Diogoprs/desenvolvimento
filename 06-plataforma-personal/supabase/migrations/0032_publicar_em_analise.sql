-- 0032_publicar_em_analise.sql
-- Fecha um atalho da 0031: um cadastro desativado podia enviar para análise (em_analise, no ar) e
-- logo depois chamar publicar_perfil, virando 'ativo' sem o administrador aprovar.
-- Agora, em análise, publicar_perfil só põe a página de volta no ar (se o próprio personal tirou) e
-- mantém 'em_analise': quem leva para 'ativo' é o admin (aprovar_cadastro). Fora da análise, nada muda:
-- completo publica e fica 'ativo'; desativado recusa com CADASTRO_DESATIVADO.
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
  if v_situacao = 'desativado' or v_bloqueado then
    raise exception 'CADASTRO_DESATIVADO' using errcode = '42501';
  end if;

  v_faltando := public.perfil_faltando(v_id);
  if cardinality(v_faltando) > 0 then
    raise exception 'PERFIL_INCOMPLETO:%', array_to_string(v_faltando, ',') using errcode = '22023';
  end if;

  if v_situacao = 'em_analise' then
    update public.personais
       set publicado = true,
           despublicado_em = null
     where id = v_id;
    return;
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

revoke execute on function public.publicar_perfil() from public, anon, authenticated;
grant execute on function public.publicar_perfil() to authenticated, service_role;
