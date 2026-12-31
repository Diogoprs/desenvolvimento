-- 0059_cota_portfolio_substituir.sql
-- Cota de arquivos do portfolio (0057/0058, H6): substituir um arquivo que já existe na pasta (upload com
-- upsert, ou update) também passa pela policy de insert do Storage (INSERT ... ON CONFLICT). Com a pasta
-- na cota, isso era recusado. Agora a policy recebe o nome do arquivo: se ele já existe na pasta do
-- personal, a troca não aumenta a contagem e é aceita; arquivo novo continua recusado com
-- limite do plano + 5 arquivos na pasta.

create or replace function public.portfolio_cabe_arquivo(p_nome text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limite int;
  v_arquivos int;
begin
  if v_uid is null then
    return false;
  end if;
  if exists (select 1 from storage.objects o where o.bucket_id = 'portfolio' and o.name = p_nome
                and o.name like v_uid::text || '/%') then
    return true;
  end if;
  v_limite := coalesce(public.limite_atual(v_uid), 0);
  select count(*) into v_arquivos
    from storage.objects o
   where o.bucket_id = 'portfolio' and o.name like v_uid::text || '/%';
  return v_arquivos < v_limite + 5;
end;
$$;
revoke all on function public.portfolio_cabe_arquivo(text) from public, anon;
grant execute on function public.portfolio_cabe_arquivo(text) to authenticated;

drop policy if exists portfolio_insert_cota on storage.objects;
create policy portfolio_insert_cota on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'portfolio' or public.portfolio_cabe_arquivo(name));

-- A versão sem argumento (0057/0058) não é mais usada.
drop function if exists public.portfolio_cabe_arquivo();
