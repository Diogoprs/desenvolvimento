-- 0012_agenda_ajustes.sql
-- Ajustes da revisão da etapa 11 (0010/0011 já aplicadas, não editadas):
-- * aula_alunos/series_alunos.aluno_id sem cascade, mas DEFERRABLE INITIALLY DEFERRED: aluno com
--   histórico de aula não pode ser apagado (arquive), e apagar o personal inteiro continua funcionando
--   (o cascade das aulas remove os vínculos antes da checagem, que roda no commit).
-- * series_aula: só tipo_treino_id, local e obs seguem atualizáveis direto; horário, dias, duração,
--   vagas, início e fim mudam por alterar_serie / cancelar_serie.
-- * alterar_serie(p_serie, p_a_partir, p): muda a série daqui para frente.
-- * gerar_ocorrencias_serie respeita início/fim da série e no máximo 1 ano à frente; ignora corrida
--   de duas gerações simultâneas.
-- * alunos duplicados na lista são tratados como um só; cancelar_serie nunca cancela o passado;
--   vagas de aula não pode ficar abaixo do número de alunos; with check de tipo_treino/serie confere o dono.

-- I1
alter table public.aula_alunos
  drop constraint aula_alunos_aluno_id_fkey,
  add constraint aula_alunos_aluno_id_fkey
    foreign key (aluno_id) references public.alunos (id) deferrable initially deferred;
alter table public.series_alunos
  drop constraint series_alunos_aluno_id_fkey,
  add constraint series_alunos_aluno_id_fkey
    foreign key (aluno_id) references public.alunos (id) deferrable initially deferred;

-- I2: nada de UPDATE direto no que define o calendário da série
revoke update on public.series_aula from authenticated;
grant update (tipo_treino_id, local, obs) on public.series_aula to authenticated;

-- M6: o dono confere, não só a visibilidade (um admin enxerga tudo)
drop policy series_aula_dono on public.series_aula;
create policy series_aula_dono on public.series_aula
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (
    personal_id = (select auth.uid())
    and (tipo_treino_id is null
         or exists (select 1 from public.tipos_treino t
                    where t.id = tipo_treino_id and t.personal_id = (select auth.uid())))
  );
drop policy aulas_dono on public.aulas;
create policy aulas_dono on public.aulas
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (
    personal_id = (select auth.uid())
    and (tipo_treino_id is null
         or exists (select 1 from public.tipos_treino t
                    where t.id = tipo_treino_id and t.personal_id = (select auth.uid())))
    and (serie_id is null
         or exists (select 1 from public.series_aula s
                    where s.id = serie_id and s.personal_id = (select auth.uid())))
  );

-- M3: vagas não fica abaixo dos alunos já na aula
create or replace function public.verificar_vagas_aula()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.vagas < (select count(*) from public.aula_alunos where aula_id = new.id) then
    raise exception 'AULA_LOTADA' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger aulas_vagas_verificar
  before update of vagas on public.aulas
  for each row execute function public.verificar_vagas_aula();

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

create or replace function public.marcar_aula(p jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_inicio timestamptz := (p ->> 'inicio')::timestamptz;
  v_dur int := (p ->> 'duracao_min')::int;
  v_vagas int := coalesce((p ->> 'vagas')::int, 1);
  v_alunos uuid[] := coalesce(
    (select array_agg(distinct x::uuid) from jsonb_array_elements_text(coalesce(p -> 'alunos', '[]'::jsonb)) x),
    '{}');
  v_aula uuid;
  v_aluno uuid;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if v_inicio is null or v_dur is null or v_dur <= 0 or v_vagas < 1 then
    raise exception 'AULA_INVALIDA' using errcode = '22023';
  end if;
  if cardinality(v_alunos) > v_vagas then
    raise exception 'AULA_LOTADA' using errcode = 'P0001';
  end if;

  begin
    insert into public.aulas (personal_id, periodo, tipo_treino_id, local, vagas, obs)
    values (v_uid,
            tstzrange(v_inicio, v_inicio + make_interval(mins => v_dur)),
            nullif(p ->> 'tipo_treino_id', '')::uuid,
            nullif(p ->> 'local', ''), v_vagas, nullif(p ->> 'obs', ''))
    returning id into v_aula;
  exception when exclusion_violation then
    raise exception 'CHOQUE_HORARIO' using errcode = '23P01';
  end;

  foreach v_aluno in array v_alunos loop
    insert into public.aula_alunos (aula_id, aluno_id) values (v_aula, v_aluno);
  end loop;
  return v_aula;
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
    (personal_id, dias_semana, hora, duracao_min, inicio, fim, tipo_treino_id, local, vagas, obs)
  values
    (v_uid, v_dias, v_hora, v_dur, v_inicio, v_fim,
     nullif(p ->> 'tipo_treino_id', '')::uuid,
     nullif(p ->> 'local', ''), v_vagas, nullif(p ->> 'obs', ''))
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


-- M8: nunca cancela aula do passado (histórico). Igual ao 0010, com o corte em max(p_a_partir, hoje SP).
create or replace function public.cancelar_serie(p_serie uuid, p_a_partir date, p_motivo text default null)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int;
  v_corte date := greatest(p_a_partir, (now() at time zone 'America/Sao_Paulo')::date);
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
     and lower(periodo) >= (v_corte::timestamp at time zone 'America/Sao_Paulo');
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Muda a série daqui para frente: encerra a antiga em p_a_partir - 1, cancela as aulas marcadas
-- dela a partir de p_a_partir e cria uma série nova com os valores de p por cima dos antigos
-- (alunos: os da série antiga, a menos que p traga "alunos"). Devolve como criar_serie.
create function public.alterar_serie(p_serie uuid, p_a_partir date, p jsonb)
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
      (select jsonb_agg(aluno_id) from public.series_alunos where serie_id = s.id), '[]'::jsonb)
  );

  perform public.cancelar_serie(p_serie, p_a_partir, 'Série alterada');
  return public.criar_serie(
    v_base || (coalesce(p, '{}'::jsonb) - 'inicio') || jsonb_build_object('inicio', p_a_partir));
end;
$$;

revoke execute on function
  public.verificar_vagas_aula(),
  public.alterar_serie(uuid, date, jsonb)
from public, anon, authenticated;
grant execute on function public.alterar_serie(uuid, date, jsonb) to authenticated, service_role;
