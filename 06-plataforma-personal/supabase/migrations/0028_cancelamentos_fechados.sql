-- 0028_cancelamentos_fechados.sql
-- Fecha o caminho direto da API para cancelar sem contar (revisão da Task 16b, C1).
-- Até a 0027 o authenticated ainda podia, pela própria RLS de dono:
--   * update (status, motivo_cancelamento) e delete em aulas;
--   * update (fim) e delete em series_aula (encerrar a série sem cancelar_serie);
--   * update (serie_id, ocorrencia) em aulas (soltar a aula da série).
-- Com isso o cancelamento não passava por registrar_cancelamento (franquia de 3 livres e limite de
-- alterações). Agora só as funções mudam esses campos: cancelar_aula, cancelar_serie e alterar_serie
-- viram SECURITY DEFINER (como alterar_aula na 0019) e conferem o dono por auth.uid().
-- Continuam liberados ao authenticated: insert em aulas/series_aula (marcar_aula, criar_serie,
-- estender_series são invoker e não contam por regra), update de tipo_treino_id/local/vagas/obs
-- (detalhes, não horário) e os vínculos de alunos (gatilhos conferem dono, arquivado e vagas).
-- Idempotente: pode ser aplicada de novo.

revoke delete on public.aulas, public.series_aula from authenticated;
revoke update (status, motivo_cancelamento, serie_id, ocorrencia) on public.aulas from authenticated;
revoke update (fim) on public.series_aula from authenticated;

create or replace function public.cancelar_aula(p_aula uuid, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.aulas a where a.id = p_aula and a.personal_id = v_uid and a.status = 'marcada'
  ) then
    raise exception 'AULA_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;
  perform public.registrar_cancelamento();
  update public.aulas
     set status = 'cancelada', motivo_cancelamento = nullif(btrim(p_motivo), '')
   where id = p_aula and personal_id = v_uid and status = 'marcada';
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'AULA_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.cancelar_serie(p_serie uuid, p_a_partir date, p_motivo text default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int;
  v_corte timestamptz;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if p_a_partir is null then
    raise exception 'SERIE_INVALIDA' using errcode = '22023';
  end if;
  if not exists (select 1 from public.series_aula s where s.id = p_serie and s.personal_id = v_uid) then
    raise exception 'SERIE_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;
  v_corte := greatest(p_a_partir::timestamp at time zone 'America/Sao_Paulo', now());
  -- alterar_serie cancela a série antiga por aqui sem contar de novo (ver a 0027). A variável é de
  -- transação e só alterar_serie a liga; o PostgREST não deixa o cliente defini-la.
  if coalesce(current_setting('app.alterando_serie', true), '') <> '1' then
    perform public.registrar_cancelamento();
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

-- Igual à 0027, agora definer. Como definer passa por cima da RLS (que conferia o tipo de treino do
-- dono), o tipo de treino da série nova é conferido aqui. Alunos: o gatilho de series_alunos confere.
create or replace function public.alterar_serie(p_serie uuid, p_a_partir date, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  s public.series_aula;
  v_base jsonb;
  v_excl date[];
  v_final jsonb;
  v_tipo uuid;
  v_res jsonb;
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
  if p is not null and jsonb_typeof(p) <> 'object' then
    raise exception 'SERIE_INVALIDA' using errcode = '22023';
  end if;
  begin
    v_tipo := nullif(p ->> 'tipo_treino_id', '')::uuid;
  exception when invalid_text_representation then
    raise exception 'SERIE_INVALIDA' using errcode = '22023';
  end;
  if v_tipo is not null
     and not exists (select 1 from public.tipos_treino t where t.id = v_tipo and t.personal_id = v_uid) then
    raise exception 'SERIE_INVALIDA' using errcode = '22023';
  end if;
  perform public.registrar_alteracao('serie');

  -- Exceções individuais da série antiga daqui para frente: datas já excluídas, aulas canceladas
  -- "só esta" (ou concluídas/faltou) e aulas remarcadas por alterar_aula. A série nova não as recria.
  select coalesce(array_agg(distinct t.d), '{}') into v_excl
  from (
    select x as d from unnest(s.datas_excluidas) x where x >= p_a_partir
    union
    select (a.ocorrencia at time zone 'America/Sao_Paulo')::date
      from public.aulas a
     where a.serie_id = s.id and a.ocorrencia is not null
       and (a.ocorrencia at time zone 'America/Sao_Paulo')::date >= p_a_partir
       and (a.ocorrencia at time zone 'America/Sao_Paulo')::date <= coalesce(s.fim, 'infinity'::date)
       and (a.status <> 'marcada' or lower(a.periodo) <> a.ocorrencia)
  ) t;

  -- Aula remarcada continua marcada no horário novo: sai da série (vira avulsa) para não ser cancelada.
  update public.aulas
     set serie_id = null, ocorrencia = null
   where serie_id = s.id and personal_id = v_uid and status = 'marcada'
     and lower(periodo) <> ocorrencia
     and (ocorrencia at time zone 'America/Sao_Paulo')::date >= p_a_partir;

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
  v_final := v_base || (coalesce(p, '{}'::jsonb) - 'inicio' - 'datas_excluidas')
    || jsonb_build_object('inicio', p_a_partir, 'datas_excluidas', to_jsonb(v_excl));

  -- A alteração já foi contada acima: encerrar a série antiga não é um cancelamento do personal.
  perform set_config('app.alterando_serie', '1', true);
  perform public.cancelar_serie(p_serie, p_a_partir, 'Série alterada');
  perform set_config('app.alterando_serie', '', true);
  v_res := public.criar_serie(v_final);
  return v_res;
end;
$$;

revoke execute on function
  public.cancelar_aula(uuid, text), public.cancelar_serie(uuid, date, text), public.alterar_serie(uuid, date, jsonb)
from public, anon;
grant execute on function
  public.cancelar_aula(uuid, text), public.cancelar_serie(uuid, date, text), public.alterar_serie(uuid, date, jsonb)
to authenticated, service_role;
