-- 0006_foto_url_segura.sql
-- O dono pode gravar personais.foto_url direto pelo PostgREST; a validação da Server Action
-- não basta. Garante no banco que a foto está na pasta do próprio personal no bucket avatares
-- e que lat/lng estão em faixas válidas.

alter table public.personais
  add constraint personais_foto_url_segura check (
    foto_url is null
    or foto_url ~ ('^https?://[^/?#]+/storage/v1/object/public/avatares/' || id::text || '/[^/?#]+(\?.*)?$')
  );

alter table public.personais
  add constraint personais_lat_faixa check (lat is null or lat between -90 and 90),
  add constraint personais_lng_faixa check (lng is null or lng between -180 and 180);
