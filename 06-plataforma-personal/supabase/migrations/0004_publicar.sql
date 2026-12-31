-- 0004_publicar.sql
-- Publicação do perfil do personal e bucket público de fotos de perfil.
--
-- * perfil_faltando(uuid): lista (em português, na mesma ordem de src/lib/perfil/completo.ts) o que
--   ainda falta para publicar. Interna: só as RPCs abaixo a usam.
-- * publicar_perfil(): refaz a checagem no servidor; incompleto lança PERFIL_INCOMPLETO:<campos>.
--   Se o admin despublicou (despublicado_admin), não publica e não dá erro.
-- * despublicar_perfil(): o próprio personal tira o perfil do ar.
-- * slug_disponivel(text): o link está livre (ou já é meu)? Security definer porque a RLS esconde
--   os outros personais.
-- * Bucket público avatares: qualquer um lê; o dono grava só em {auth.uid()}/.
--
-- As RPCs são security definer (dona: postgres), então o gatilho proteger_campos_personal deixa
-- gravar publicado; cada RPC faz a própria checagem de quem chama.

create function public.perfil_faltando(p_personal uuid)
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

  if btrim(coalesce(v_nome, '')) = '' then v_faltando := v_faltando || 'Nome'; end if;
  if btrim(coalesce(p.foto_url, '')) = '' then v_faltando := v_faltando || 'Foto de perfil'; end if;
  if btrim(coalesce(p.slug, '')) = '' then v_faltando := v_faltando || 'Link do perfil'; end if;
  if length(v_tel) not in (10, 11) then v_faltando := v_faltando || 'WhatsApp'; end if;
  if coalesce(p.cep, '') !~ '^\d{8}$' or btrim(coalesce(p.cidade, '')) = '' then
    v_faltando := v_faltando || 'CEP';
  end if;
  if btrim(coalesce(p.cref_numero, '')) = '' or btrim(coalesce(p.cref_uf, '')) = '' then
    v_faltando := v_faltando || 'CREF';
  end if;
  if cardinality(coalesce(p.especialidades, '{}')) = 0 then v_faltando := v_faltando || 'Especialidades'; end if;
  if btrim(coalesce(p.sobre, '')) = '' then v_faltando := v_faltando || 'Sobre mim'; end if;
  if cardinality(coalesce(p.atendimento, '{}')) = 0 then v_faltando := v_faltando || 'Formas de atendimento'; end if;
  if p.preco_aula is null then v_faltando := v_faltando || 'Preço da aula'; end if;
  if not exists (select 1 from public.tipos_treino where personal_id = p_personal) then
    v_faltando := v_faltando || 'Pelo menos 1 tipo de treino';
  end if;

  return v_faltando;
end;
$$;

create function public.publicar_perfil()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
  v_faltando text[];
  v_bloqueado boolean;
begin
  if v_id is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;

  select despublicado_admin into v_bloqueado from public.personais where id = v_id for update;
  if not found then
    raise exception 'NAO_E_PERSONAL' using errcode = '42501';
  end if;

  v_faltando := public.perfil_faltando(v_id);
  if cardinality(v_faltando) > 0 then
    raise exception 'PERFIL_INCOMPLETO:%', array_to_string(v_faltando, ',') using errcode = '22023';
  end if;

  if v_bloqueado then
    return;
  end if;

  update public.personais set publicado = true where id = v_id;
end;
$$;

create function public.despublicar_perfil()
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
  update public.personais set publicado = false where id = v_id;
  if not found then
    raise exception 'NAO_E_PERSONAL' using errcode = '42501';
  end if;
end;
$$;

create function public.slug_disponivel(p_slug text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  return not exists (
    select 1 from public.personais where slug = p_slug and id <> auth.uid()
  );
end;
$$;

revoke execute on function
  public.perfil_faltando(uuid),
  public.publicar_perfil(),
  public.despublicar_perfil(),
  public.slug_disponivel(text)
from public, anon, authenticated;
grant execute on function public.publicar_perfil() to authenticated, service_role;
grant execute on function public.despublicar_perfil() to authenticated, service_role;
grant execute on function public.slug_disponivel(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Storage: bucket público de fotos de perfil
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatares', 'avatares', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy avatares_leitura on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'avatares');

create policy avatares_insert_dono on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy avatares_update_dono on storage.objects
  for update to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy avatares_delete_dono on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
