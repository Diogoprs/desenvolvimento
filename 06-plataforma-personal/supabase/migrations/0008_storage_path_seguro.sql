-- storage_path de fotos: só um arquivo direto na pasta do próprio personal ({personal_id}/{arquivo}).
-- Impede apontar a linha para o arquivo de outro personal, para caminhos aninhados ou com "..".
alter table public.fotos
  add constraint fotos_storage_path_seguro
  check (
    storage_path ~ ('^' || personal_id::text || '/[^/]+$')
    and storage_path !~ '(^|/)\.\.?$'
  );
