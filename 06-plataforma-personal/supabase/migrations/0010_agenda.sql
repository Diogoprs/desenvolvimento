-- 0010_agenda.sql
-- Agenda do personal: horários de atendimento, bloqueios, aulas (avulsas, fixas em série e em grupo).
--
-- Regras garantidas no banco:
-- * Duas aulas 'marcada' do mesmo personal não se sobrepõem (restrição de exclusão sem_choque).
--   A violação (SQLSTATE 23P01) vira a mensagem CHOQUE_HORARIO nas funções de gravação.
-- * Aula em grupo: aula_alunos recusa AULA_LOTADA (alunos >= vagas), ALUNO_BLOQUEADO (aluno arquivado
--   ou acima do limite do plano) e ALUNO_INVALIDO (aluno de outro personal ou inexistente).
--   Colocar aluno em aula nunca consome limite: o aluno já conta 1 vez no limite de alunos.
-- * Funções de gravação são SECURITY INVOKER: a RLS vale e o dono é auth.uid().
-- * As aulas de uma série ficam ligadas por serie_id; aulas.ocorrencia guarda o início original
--   da ocorrência (mesmo se a aula for remarcada), para estender_series nunca recriar uma aula
--   cancelada ou movida.
-- * Horizonte de geração: de max(inicio, hoje em SP) até 12 semanas (84 dias, o último é início+83).
--   Nunca gera aulas no passado.

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table public.horarios_atendimento (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personais (id) on delete cascade,
  dia_semana smallint not null check (dia_semana between 0 and 6), -- 0 = domingo
  inicio time not null,
  fim time not null,
  check (fim > inicio)
);

create table public.bloqueios (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personais (id) on delete cascade,
  periodo tstzrange not null check (not isempty(periodo)),
  motivo text
);

create table public.series_aula (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personais (id) on delete cascade,
  dias_semana smallint[] not null
    check (cardinality(dias_semana) >= 1 and dias_semana <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  hora time not null,
  duracao_min int not null check (duracao_min > 0),
  inicio date not null,
  fim date,
  tipo_treino_id uuid references public.tipos_treino (id) on delete set null,
  local text,
  vagas int not null default 1 check (vagas >= 1),
  obs text,
  criado_em timestamptz not null default now()
);

create table public.aulas (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personais (id) on delete cascade,
  serie_id uuid references public.series_aula (id) on delete set null,
  ocorrencia timestamptz, -- início original da ocorrência na série
  periodo tstzrange not null check (not isempty(periodo)),
  tipo_treino_id uuid references public.tipos_treino (id) on delete set null,
  local text,
  vagas int not null default 1 check (vagas >= 1),
  status text not null default 'marcada'
    check (status in ('marcada', 'concluida', 'cancelada', 'faltou')),
  motivo_cancelamento text,
  obs text,
  criado_em timestamptz not null default now(),
  constraint sem_choque exclude using gist (personal_id with =, periodo with &&)
    where (status = 'marcada')
);

create unique index aulas_serie_ocorrencia_uq on public.aulas (serie_id, ocorrencia)
  where serie_id is not null;
create index aulas_personal_periodo_idx on public.aulas using gist (personal_id, periodo);
create index aulas_serie_idx on public.aulas (serie_id);
create index horarios_personal_idx on public.horarios_atendimento (personal_id, dia_semana);
create index bloqueios_personal_idx on public.bloqueios using gist (personal_id, periodo);
create index series_personal_idx on public.series_aula (personal_id);

create table public.aula_alunos (
  aula_id uuid not null references public.aulas (id) on delete cascade,
  aluno_id uuid not null references public.alunos (id),
  primary key (aula_id, aluno_id)
);

create table public.series_alunos (
  serie_id uuid not null references public.series_aula (id) on delete cascade,
  aluno_id uuid not null references public.alunos (id),
  primary key (serie_id, aluno_id)
);

create index aula_alunos_aluno_idx on public.aula_alunos (aluno_id);
create index series_alunos_aluno_idx on public.series_alunos (aluno_id);

-- ---------------------------------------------------------------------------
-- Gatilhos de aluno em aula / série
-- ---------------------------------------------------------------------------

create function public.verificar_aluno_aula()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_personal uuid;
  v_vagas int;
  v_aluno public.alunos;
begin
  -- Trava a aula para que inserções simultâneas contem as vagas certas.
  select a.personal_id, a.vagas into v_personal, v_vagas
  from public.aulas a where a.id = new.aula_id for update;
  if not found then
    raise exception 'AULA_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;

  select * into v_aluno from public.alunos where id = new.aluno_id and personal_id = v_personal;
  if not found then
    raise exception 'ALUNO_INVALIDO' using errcode = 'P0001';
  end if;
  if v_aluno.arquivado
     or not public.item_liberado(v_personal, 'alunos', v_aluno.criado_em, v_aluno.id) then
    raise exception 'ALUNO_BLOQUEADO' using errcode = 'P0001';
  end if;

  if (select count(*) from public.aula_alunos where aula_id = new.aula_id) >= v_vagas then
    raise exception 'AULA_LOTADA' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create function public.verificar_aluno_serie()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_personal uuid;
  v_vagas int;
  v_aluno public.alunos;
begin
  select s.personal_id, s.vagas into v_personal, v_vagas
  from public.series_aula s where s.id = new.serie_id for update;
  if not found then
    raise exception 'SERIE_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;

  select * into v_aluno from public.alunos where id = new.aluno_id and personal_id = v_personal;
  if not found then
    raise exception 'ALUNO_INVALIDO' using errcode = 'P0001';
  end if;
  if v_aluno.arquivado
     or not public.item_liberado(v_personal, 'alunos', v_aluno.criado_em, v_aluno.id) then
    raise exception 'ALUNO_BLOQUEADO' using errcode = 'P0001';
  end if;

  if (select count(*) from public.series_alunos where serie_id = new.serie_id) >= v_vagas then
    raise exception 'AULA_LOTADA' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger aula_alunos_verificar
  before insert on public.aula_alunos
  for each row execute function public.verificar_aluno_aula();

create trigger series_alunos_verificar
  before insert on public.series_alunos
  for each row execute function public.verificar_aluno_serie();

-- ---------------------------------------------------------------------------
-- RLS (o dono faz tudo; o admin só lê)
-- ---------------------------------------------------------------------------

alter table public.horarios_atendimento enable row level security;
alter table public.bloqueios enable row level security;
alter table public.series_aula enable row level security;
alter table public.aulas enable row level security;
alter table public.aula_alunos enable row level security;
alter table public.series_alunos enable row level security;

create policy horarios_dono on public.horarios_atendimento
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (personal_id = (select auth.uid()));
create policy horarios_admin_select on public.horarios_atendimento
  for select to authenticated using ((select public.eh_admin()));

create policy bloqueios_dono on public.bloqueios
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (personal_id = (select auth.uid()));
create policy bloqueios_admin_select on public.bloqueios
  for select to authenticated using ((select public.eh_admin()));

-- tipo_treino_id só pode apontar para um tipo que o próprio personal enxerga.
create policy series_aula_dono on public.series_aula
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (
    personal_id = (select auth.uid())
    and (tipo_treino_id is null
         or exists (select 1 from public.tipos_treino t where t.id = tipo_treino_id))
  );
create policy series_aula_admin_select on public.series_aula
  for select to authenticated using ((select public.eh_admin()));

create policy aulas_dono on public.aulas
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (
    personal_id = (select auth.uid())
    and (tipo_treino_id is null
         or exists (select 1 from public.tipos_treino t where t.id = tipo_treino_id))
    and (serie_id is null
         or exists (select 1 from public.series_aula s where s.id = serie_id))
  );
create policy aulas_admin_select on public.aulas
  for select to authenticated using ((select public.eh_admin()));

create policy aula_alunos_dono on public.aula_alunos
  for all to authenticated
  using (exists (select 1 from public.aulas a
                 where a.id = aula_id and a.personal_id = (select auth.uid())))
  with check (exists (select 1 from public.aulas a
                      where a.id = aula_id and a.personal_id = (select auth.uid())));
create policy aula_alunos_admin_select on public.aula_alunos
  for select to authenticated using ((select public.eh_admin()));

create policy series_alunos_dono on public.series_alunos
  for all to authenticated
  using (exists (select 1 from public.series_aula s
                 where s.id = serie_id and s.personal_id = (select auth.uid())))
  with check (exists (select 1 from public.series_aula s
                      where s.id = serie_id and s.personal_id = (select auth.uid())));
create policy series_alunos_admin_select on public.series_alunos
  for select to authenticated using ((select public.eh_admin()));

-- ---------------------------------------------------------------------------
-- Funções
-- ---------------------------------------------------------------------------

-- Gera as ocorrências de uma série entre p_de e p_ate (datas locais de SP, inclusive).
-- Pula o que já existe (qualquer situação), o que está no passado e o que choca (volta em conflitos).
-- Aluno que ficou bloqueado desde a criação da série é pulado em silêncio.
create function public.gerar_ocorrencias_serie(p_serie uuid, p_de date, p_ate date)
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

-- p: {inicio timestamptz, duracao_min, tipo_treino_id?, local?, vagas?, obs?, alunos uuid[]?}
create function public.marcar_aula(p jsonb)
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
    (select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p -> 'alunos', '[]'::jsonb)) x),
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

-- p: os mesmos campos de marcar_aula (sem inicio) + dias_semana smallint[], hora 'HH:MM' (SP),
--    inicio date, fim date?. Devolve {serie_id, criadas, conflitos}.
create function public.criar_serie(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_dias smallint[] := (select array_agg(x::smallint) from jsonb_array_elements_text(p -> 'dias_semana') x);
  v_hora time := (p ->> 'hora')::time;
  v_dur int := (p ->> 'duracao_min')::int;
  v_vagas int := coalesce((p ->> 'vagas')::int, 1);
  v_inicio date := (p ->> 'inicio')::date;
  v_fim date := (p ->> 'fim')::date;
  v_alunos uuid[] := coalesce(
    (select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p -> 'alunos', '[]'::jsonb)) x),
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

-- Gera o que falta das séries ativas do personal até p_ate (no máximo 1 ano à frente).
create function public.estender_series(p_ate date)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ate date := least(p_ate, v_hoje + 366);
  s record;
  v_total int := 0;
  v_n int;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  for s in
    select id, greatest(inicio, v_hoje) as de, least(coalesce(fim, v_ate), v_ate) as ate
    from public.series_aula
    where personal_id = v_uid and (fim is null or fim >= v_hoje)
  loop
    if s.de <= s.ate then
      select g.criadas into v_n from public.gerar_ocorrencias_serie(s.id, s.de, s.ate) g;
      v_total := v_total + v_n;
    end if;
  end loop;
  return v_total;
end;
$$;

create function public.cancelar_aula(p_aula uuid, p_motivo text default null)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  update public.aulas
     set status = 'cancelada', motivo_cancelamento = nullif(btrim(p_motivo), '')
   where id = p_aula and personal_id = v_uid and status = 'marcada';
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'AULA_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;
end;
$$;

-- Encerra a série em p_a_partir - 1 e cancela as aulas marcadas a partir de p_a_partir (data local de SP).
-- Devolve quantas aulas foram canceladas.
create function public.cancelar_serie(p_serie uuid, p_a_partir date, p_motivo text default null)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int;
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
     and lower(periodo) >= (p_a_partir::timestamp at time zone 'America/Sao_Paulo');
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Muda só aquela aula (continua ligada à série).
create function public.alterar_aula(p_aula uuid, p_inicio timestamptz, p_duracao_min int)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_n int;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if p_inicio is null or p_duracao_min is null or p_duracao_min <= 0 then
    raise exception 'AULA_INVALIDA' using errcode = '22023';
  end if;
  begin
    update public.aulas
       set periodo = tstzrange(p_inicio, p_inicio + make_interval(mins => p_duracao_min))
     where id = p_aula and personal_id = v_uid and status = 'marcada';
    get diagnostics v_n = row_count;
  exception when exclusion_violation then
    raise exception 'CHOQUE_HORARIO' using errcode = '23P01';
  end;
  if v_n = 0 then
    raise exception 'AULA_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants (explícitos)
-- ---------------------------------------------------------------------------

revoke all on
  public.horarios_atendimento, public.bloqueios, public.series_aula, public.aulas,
  public.aula_alunos, public.series_alunos
from public, anon, authenticated;

grant all on
  public.horarios_atendimento, public.bloqueios, public.series_aula, public.aulas,
  public.aula_alunos, public.series_alunos
to service_role;

grant select, delete on
  public.horarios_atendimento, public.bloqueios, public.series_aula, public.aulas
to authenticated;
grant select, insert, delete on public.aula_alunos, public.series_alunos to authenticated;

grant insert (personal_id, dia_semana, inicio, fim) on public.horarios_atendimento to authenticated;
grant update (dia_semana, inicio, fim) on public.horarios_atendimento to authenticated;
grant insert (personal_id, periodo, motivo) on public.bloqueios to authenticated;
grant update (periodo, motivo) on public.bloqueios to authenticated;
grant insert (personal_id, dias_semana, hora, duracao_min, inicio, fim, tipo_treino_id, local, vagas, obs)
  on public.series_aula to authenticated;
grant update (dias_semana, hora, duracao_min, inicio, fim, tipo_treino_id, local, vagas, obs)
  on public.series_aula to authenticated;
grant insert (personal_id, serie_id, ocorrencia, periodo, tipo_treino_id, local, vagas, status, motivo_cancelamento, obs)
  on public.aulas to authenticated;
grant update (periodo, tipo_treino_id, local, vagas, status, motivo_cancelamento, obs)
  on public.aulas to authenticated;

revoke execute on function
  public.verificar_aluno_aula(),
  public.verificar_aluno_serie(),
  public.gerar_ocorrencias_serie(uuid, date, date),
  public.marcar_aula(jsonb),
  public.criar_serie(jsonb),
  public.estender_series(date),
  public.cancelar_aula(uuid, text),
  public.cancelar_serie(uuid, date, text),
  public.alterar_aula(uuid, timestamptz, int)
from public, anon, authenticated;

-- Todas security invoker: a RLS do chamador limita o que cada uma enxerga e grava.
grant execute on function
  public.gerar_ocorrencias_serie(uuid, date, date),
  public.marcar_aula(jsonb),
  public.criar_serie(jsonb),
  public.estender_series(date),
  public.cancelar_aula(uuid, text),
  public.cancelar_serie(uuid, date, text),
  public.alterar_aula(uuid, timestamptz, int)
to authenticated, service_role;
