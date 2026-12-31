-- 0005_perfil_faltando_corrige.sql
-- Corrige perfil_faltando (0004): 'array || text' tenta ler o texto como literal de array e falha
-- com rótulos como 'Pelo menos 1 tipo de treino'. Usa array_append.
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
  if btrim(coalesce(p.cref_numero, '')) = '' or btrim(coalesce(p.cref_uf, '')) = '' then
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
