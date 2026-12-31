-- 0058_cota_portfolio_limite_atual.sql
-- Correção da 0057 (H6): portfolio_cabe_arquivo chamava limite_item, que a 0053 tirou (não há mais limite
-- próprio de fotos; todos os itens usam planos.limite). Passa a ler limite_atual. A regra não muda:
-- o envio para a pasta do personal no portfolio é recusado com limite do plano + 5 arquivos nela.

create or replace function public.portfolio_cabe_arquivo()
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
  v_limite := coalesce(public.limite_atual(v_uid), 0);
  select count(*) into v_arquivos
    from storage.objects o
   where o.bucket_id = 'portfolio' and o.name like v_uid::text || '/%';
  return v_arquivos < v_limite + 5;
end;
$$;
revoke all on function public.portfolio_cabe_arquivo() from public, anon;
grant execute on function public.portfolio_cabe_arquivo() to authenticated;
