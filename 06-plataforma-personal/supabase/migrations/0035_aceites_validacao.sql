-- 0035_aceites_validacao.sql
-- Ajuste da 0034: na validação de gravar_aceites, um item sem "documento" ou sem "versao" dava
-- jsonb_typeof nulo, a condição virava nula e o item passava (o erro só vinha do not null da tabela).
-- Agora qualquer item incompleto é recusado com ACEITE_INVALIDO.

create or replace function public.gravar_aceites(p_conta uuid, p_docs jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  if p_docs is null or jsonb_typeof(p_docs) <> 'array'
     or jsonb_array_length(p_docs) = 0 or jsonb_array_length(p_docs) > 20 then
    raise exception 'ACEITE_INVALIDO' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_docs) loop
    if jsonb_typeof(v_item) is distinct from 'object'
       or jsonb_typeof(v_item -> 'documento') is distinct from 'string'
       or jsonb_typeof(v_item -> 'versao') is distinct from 'number'
       or coalesce((v_item ->> 'documento') !~ '^[a-z]+(-[a-z]+)*$', true)
       or coalesce(length(v_item ->> 'documento') > 40, true)
       or coalesce((v_item ->> 'versao') !~ '^\d{1,4}$', true) then
      raise exception 'ACEITE_INVALIDO' using errcode = '22023';
    end if;
    if (v_item ->> 'versao')::int not between 1 and 1000 then
      raise exception 'ACEITE_INVALIDO' using errcode = '22023';
    end if;
  end loop;

  -- Aceitar de novo a mesma versão não muda a data do primeiro aceite.
  insert into public.aceites (conta_id, documento, versao)
  select p_conta, e ->> 'documento', (e ->> 'versao')::int
  from jsonb_array_elements(p_docs) e
  on conflict do nothing;
end;
$$;

revoke execute on function public.gravar_aceites(uuid, jsonb) from public, anon, authenticated;
