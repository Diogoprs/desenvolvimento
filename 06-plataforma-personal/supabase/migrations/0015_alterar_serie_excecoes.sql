-- 0015_alterar_serie_excecoes.sql
-- alterar_serie ("esta e as próximas") não ressuscita exceções individuais da série antiga:
-- * series_aula.datas_excluidas: datas locais que a geração (criar_serie / estender_series) não cria.
-- * alterar_serie coleta, a partir de p_a_partir, as aulas canceladas "só esta" e as remarcadas e
--   passa essas datas à série nova. Aula remarcada fica marcada no horário novo, solta da série.

alter table public.series_aula add column datas_excluidas date[] not null default '{}';

create or replace function public.gerar_ocorrencias_serie(p_serie uuid, p_de date, p_ate date)
returns table (criadas int, conflitos timestamptz[])
language plpgsql
set search_path = ''
as $$
declare
  s public.series_aula;
  d date;
  v_ini timestamptz;
  v_aula uuid;
  v_aluno uuid;
  v_criadas int := 0;
  v_conflitos timestamptz[] := '{}';
begin
  select * into s from public.series_aula where id = p_serie;
  if not found then
    raise exception 'SERIE_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;
  -- Respeita os limites da série e no máximo 1 ano à frente.
  p_de := greatest(p_de, s.inicio);
  p_ate := least(p_ate, coalesce(s.fim, p_ate), (now() at time zone 'America/Sao_Paulo')::date + 366);

  for d in select g::date from generate_series(p_de, p_ate, interval '1 day') g loop
    continue when not (extract(dow from d)::smallint = any (s.dias_semana));
    v_ini := (d + s.hora) at time zone 'America/Sao_Paulo';
    continue when v_ini < now();
    continue when d = any (s.datas_excluidas);
    continue when exists (
      select 1 from public.aulas a where a.serie_id = s.id and a.ocorrencia = v_ini
    );
    begin
      insert into public.aulas
        (personal_id, serie_id, ocorrencia, periodo, tipo_treino_id, local, vagas, obs)
      values
        (s.personal_id, s.id, v_ini,
         tstzrange(v_ini, v_ini + make_interval(mins => s.duracao_min)),
         s.tipo_treino_id, s.local, s.vagas, s.obs)
      returning id into v_aula;
    exception when exclusion_violation then
      v_conflitos := v_conflitos || v_ini;
      continue;
    when unique_violation then
      continue; -- outra geração simultânea já criou esta ocorrência
    end;
    for v_aluno in select aluno_id from public.series_alunos where serie_id = s.id loop
      begin
        insert into public.aula_alunos (aula_id, aluno_id) values (v_aula, v_aluno);
      exception when others then
        if sqlerrm not like 'ALUNO_BLOQUEADO%' then
          raise;
        end if;
      end;
    end loop;
    v_criadas := v_criadas + 1;
  end loop;

  criadas := v_criadas;
  conflitos := v_conflitos;
  return next;
end;
$$;

create or replace function public.criar_serie(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_dias smallint[] := (select array_agg(distinct x::smallint) from jsonb_array_elements_text(p -> 'dias_semana') x);
  v_hora time := (p ->> 'hora')::time;
  v_dur int := (p ->> 'duracao_min')::int;
  v_vagas int := coalesce((p ->> 'vagas')::int, 1);
  v_inicio date := (p ->> 'inicio')::date;
  v_fim date := (p ->> 'fim')::date;
  v_alunos uuid[] := coalesce(
    (select array_agg(distinct x::uuid) from jsonb_array_elements_text(coalesce(p -> 'alunos', '[]'::jsonb)) x),
    '{}');
  v_excl date[] := coalesce(
    (select array_agg(distinct x::date) from jsonb_array_elements_text(coalesce(p -> 'datas_excluidas', '[]'::jsonb)) x),
    '{}');
  v_serie uuid;
  v_aluno uuid;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_de date;
  v_ate date;
  v_criadas int := 0;
  v_conflitos timestamptz[] := '{}';
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if v_dias is null or v_hora is null or v_dur is null or v_dur <= 0 or v_vagas < 1
     or v_inicio is null or (v_fim is not null and v_fim < v_inicio) then
    raise exception 'SERIE_INVALIDA' using errcode = '22023';
  end if;
  if cardinality(v_alunos) > v_vagas then
    raise exception 'AULA_LOTADA' using errcode = 'P0001';
  end if;

  insert into public.series_aula
    (personal_id, dias_semana, hora, duracao_min, inicio, fim, tipo_treino_id, local, vagas, obs, datas_excluidas)
  values
    (v_uid, v_dias, v_hora, v_dur, v_inicio, v_fim,
     nullif(p ->> 'tipo_treino_id', '')::uuid,
     nullif(p ->> 'local', ''), v_vagas, nullif(p ->> 'obs', ''), v_excl)
  returning id into v_serie;

  foreach v_aluno in array v_alunos loop
    insert into public.series_alunos (serie_id, aluno_id) values (v_serie, v_aluno);
  end loop;

  v_de := greatest(v_inicio, v_hoje);
  v_ate := least(coalesce(v_fim, v_de + 83), v_de + 83);
  if v_de <= v_ate then
    select g.criadas, g.conflitos into v_criadas, v_conflitos
    from public.gerar_ocorrencias_serie(v_serie, v_de, v_ate) g;
  end if;

  return jsonb_build_object('serie_id', v_serie, 'criadas', v_criadas, 'conflitos', to_jsonb(v_conflitos));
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
  v_excl date[];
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

  perform public.cancelar_serie(p_serie, p_a_partir, 'Série alterada');
  return public.criar_serie(
    v_base || (coalesce(p, '{}'::jsonb) - 'inicio' - 'datas_excluidas')
      || jsonb_build_object('inicio', p_a_partir, 'datas_excluidas', to_jsonb(v_excl)));
end;
$$;

