-- Fotos do portfólio: bucket público portfolio.
-- Qualquer um lê (a vitrine pública mostra as fotos); o dono grava só em {auth.uid()}/.
-- Caminho dos arquivos: {personal_id}/{uuid}.{webp|jpg}. O limite do plano é garantido
-- pelo gatilho da tabela fotos (a linha é inserida antes do envio do arquivo).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('portfolio', 'portfolio', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy portfolio_leitura on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'portfolio');

create policy portfolio_insert_dono on storage.objects
  for insert to authenticated
  with check (bucket_id = 'portfolio' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy portfolio_update_dono on storage.objects
  for update to authenticated
  using (bucket_id = 'portfolio' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'portfolio' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy portfolio_delete_dono on storage.objects
  for delete to authenticated
  using (bucket_id = 'portfolio' and (storage.foldername(name))[1] = (select auth.uid())::text);
