-- 0017_aulas_soltar_da_serie.sql
-- alterar_serie (security invoker) solta da série a aula remarcada: precisa atualizar serie_id e ocorrencia.
-- A RLS (0012) já só aceita serie_id de série do próprio personal.
grant update (serie_id, ocorrencia) on public.aulas to authenticated;
