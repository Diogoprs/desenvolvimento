-- 0011_agenda_cascata.sql
-- Corrige 0010: apagar um personal (cascade em alunos e aulas) falhava porque
-- aula_alunos/series_alunos referenciavam alunos sem cascade. Se o aluno sumir, o vínculo some.

alter table public.aula_alunos
  drop constraint aula_alunos_aluno_id_fkey,
  add constraint aula_alunos_aluno_id_fkey
    foreign key (aluno_id) references public.alunos (id) on delete cascade;

alter table public.series_alunos
  drop constraint series_alunos_aluno_id_fkey,
  add constraint series_alunos_aluno_id_fkey
    foreign key (aluno_id) references public.alunos (id) on delete cascade;
