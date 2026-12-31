-- Conferência do CREF: bucket privado, RPCs enviar_cref / decidir_cref / fila_cref.
-- O personal nunca grava os campos cref_* direto (o gatilho proteger_campos_personal bloqueia);
-- só enviar_cref (security definer) escreve, e só o admin decide. Objetos idempotentes.

alter table public.personais add column if not exists cref_enviado_em timestamptz;

-- Bucket privado: foto da carteira do CREF. Dono lê/grava em {uid}/; admin lê tudo; anon nada.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cref', 'cref', false, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

drop policy if exists cref_leitura_dono on storage.objects;
create policy cref_leitura_dono on storage.objects
  for select to authenticated
  using (bucket_id = 'cref' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists cref_leitura_admin on storage.objects;
create policy cref_leitura_admin on storage.objects
  for select to authenticated
  using (bucket_id = 'cref' and public.eh_admin());

drop policy if exists cref_insert_dono on storage.objects;
create policy cref_insert_dono on storage.objects
  for insert to authenticated
  with check (bucket_id = 'cref' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists cref_update_dono on storage.objects;
create policy cref_update_dono on storage.objects
  for update to authenticated
  using (bucket_id = 'cref' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'cref' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists cref_delete_dono on storage.objects;
create policy cref_delete_dono on storage.objects
  for delete to authenticated
  using (bucket_id = 'cref' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- O personal envia número, UF e foto. Fica em análise; reenviar (inclusive depois de verificado)
-- volta para em análise e limpa o motivo.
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
  v_numero text;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if v_uf <> all (array['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
                        'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']) then
    raise exception 'UF_INVALIDA';
  end if;
  if v_texto !~ '^\d{1,6}(-?[GP])?(/[A-Z]{2})?$' then
    raise exception 'CREF_INVALIDO';
  end if;
  if position('/' in v_texto) > 0 then
    if split_part(v_texto, '/', 2) <> v_uf then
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
         cref_uf = v_uf,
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

-- O admin verifica ou recusa (recusar exige motivo).
create or replace function public.decidir_cref(p_personal uuid, p_aprovado boolean, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if p_aprovado is null then
    raise exception 'DECISAO_INVALIDA';
  end if;
  if not p_aprovado and v_motivo is null then
    raise exception 'MOTIVO_OBRIGATORIO';
  end if;

  update public.personais
     set cref_status = case when p_aprovado then 'verificado' else 'recusado' end,
         cref_motivo = case when p_aprovado then null else v_motivo end
   where id = p_personal
     and cref_status <> 'nao_enviado';
  if not found then
    raise exception 'CREF_NAO_ENCONTRADO';
  end if;
end;
$$;

-- Fila do admin: pedidos em análise, do mais antigo para o mais novo.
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
     order by p.cref_enviado_em nulls last, p.id;
end;
$$;

revoke all on function public.enviar_cref(text, text, text) from public, anon;
revoke all on function public.decidir_cref(uuid, boolean, text) from public, anon;
revoke all on function public.fila_cref() from public, anon;
grant execute on function public.enviar_cref(text, text, text) to authenticated;
grant execute on function public.decidir_cref(uuid, boolean, text) to authenticated;
grant execute on function public.fila_cref() to authenticated;
