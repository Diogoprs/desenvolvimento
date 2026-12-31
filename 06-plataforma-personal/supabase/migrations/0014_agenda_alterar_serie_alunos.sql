-- 0014_agenda_alterar_serie_alunos.sql
-- Ajustes da segunda revisão da etapa 11:
-- * R1: alterar_serie copia para a série nova só os alunos ativos e liberados pelo plano
--   (como a geração de ocorrências já faz). Se p trouxer "alunos", vale a lista de p, com a checagem estrita.
-- * R3: cancelar_serie corta por instante (nunca cancela aula que já começou hoje), não por data.
-- * R2: series_aula.fim só pode andar para trás (encerrar), nunca reabrir a série.

create or replace function public.cancelar_serie(p_serie uuid, p_a_partir date, p_motivo text default null)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int;
  v_corte timestamptz := greatest(p_a_partir::timestamp at time zone 'America/Sao_Paulo', now());
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  update public.series_aula
     set fim = least(coalesce(fim, p_a_partir - 1), p_a_partir - 1)
   where id = p_serie and personal_id = v_uid;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'SERIE_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;
  update public.aulas
     set status = 'cancelada', motivo_cancelamento = nullif(btrim(p_motivo), '')
   where serie_id = p_serie and personal_id = v_uid and status = 'marcada'
     and lower(periodo) >= v_corte;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

create or replace function public.alterar_serie(p_serie uuid, p_a_partir date, p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  s public.series_aula;
  v_base jsonb;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  select * into s from public.series_aula where id = p_serie and personal_id = v_uid;
  if not found then
    raise exception 'SERIE_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;
  if p_a_partir is null then
    raise exception 'SERIE_INVALIDA' using errcode = '22023';
  end if;

  v_base := jsonb_build_object(
    'dias_semana', to_jsonb(s.dias_semana),
    'hora', to_char(s.hora, 'HH24:MI:SS'),
    'duracao_min', s.duracao_min,
    'vagas', s.vagas,
    'tipo_treino_id', s.tipo_treino_id,
    'local', s.local,
    'obs', s.obs,
    'fim', s.fim,
    'alunos', coalesce(
      (select jsonb_agg(sa.aluno_id)
         from public.series_alunos sa
         join public.alunos al on al.id = sa.aluno_id
        where sa.serie_id = s.id
          and not al.arquivado
          and public.item_liberado(s.personal_id, 'alunos', al.criado_em, al.id)),
      '[]'::jsonb)
  );

  perform public.cancelar_serie(p_serie, p_a_partir, 'Série alterada');
  return public.criar_serie(
    v_base || (coalesce(p, '{}'::jsonb) - 'inicio') || jsonb_build_object('inicio', p_a_partir));
end;
$$;

create function public.fim_serie_so_encerra()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.fim is distinct from old.fim
     and (new.fim is null or (old.fim is not null and new.fim > old.fim)) then
    raise exception 'SERIE_INVALIDA' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger series_fim_so_encerra
  before update of fim on public.series_aula
  for each row execute function public.fim_serie_so_encerra();
revoke execute on function public.fim_serie_so_encerra() from public, anon, authenticated;
