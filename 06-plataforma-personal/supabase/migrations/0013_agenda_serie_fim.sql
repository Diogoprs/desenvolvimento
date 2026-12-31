-- 0013_agenda_serie_fim.sql
-- cancelar_serie (security invoker) precisa atualizar series_aula.fim; o 0012 revogou fim junto com
-- os demais campos do calendário. fim continua atualizável (só encerra a geração); dias_semana, hora,
-- duracao_min, inicio e vagas seguem só por alterar_serie.
grant update (fim) on public.series_aula to authenticated;
