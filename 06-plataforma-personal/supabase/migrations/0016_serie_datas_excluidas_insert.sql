-- 0016_serie_datas_excluidas_insert.sql
-- O INSERT em series_aula tem grant por coluna (0010): libera a nova coluna para criar_serie.
grant insert (datas_excluidas) on public.series_aula to authenticated;
