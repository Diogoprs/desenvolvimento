-- 0060_cota_portfolio_mover.sql
-- Cota de arquivos do portfolio (0057-0059, H6), revisão da Task H (M5): mover um arquivo de outro bucket
-- (ex.: avatares) para a pasta do personal no portfolio é um UPDATE em storage.objects (bucket_id e name
-- mudam) e não passava pela policy de insert. Policy RESTRICTIVE de update com a mesma conferência:
-- o arquivo novo no portfolio só entra se já existe com esse nome (troca no lugar) ou se a pasta tem menos
-- que limite do plano + 5 arquivos. Renomear dentro da própria pasta com ela na cota também é recusado
-- (a contagem inclui o próprio arquivo): limite conhecido, a tela não renomeia arquivos.

drop policy if exists portfolio_update_cota on storage.objects;
create policy portfolio_update_cota on storage.objects
  as restrictive for update to authenticated
  using (true)
  with check (bucket_id <> 'portfolio' or public.portfolio_cabe_arquivo(name));
