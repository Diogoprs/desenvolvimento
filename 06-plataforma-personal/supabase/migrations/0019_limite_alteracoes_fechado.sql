-- 0019_limite_alteracoes_fechado.sql
-- Fecha as brechas do limite de alterações (revisão da Task 12b):
--  C1: o personal mudava aulas.periodo direto pela API, sem contar. Revoga o update da coluna e
--      passa alterar_aula para SECURITY DEFINER (confere o dono por auth.uid()).
--  I1: adicionar/remover um horário de atendimento atomicamente, sob o mesmo bloqueio consultivo.
--  I2: matemática do ciclo isolada em ciclo_inicio_em (pura, testável com datas fixas).
--      inicio_ciclo_atual continua o ponto único que a Task 15 troca.

-- C1 --------------------------------------------------------------------------------------------
revoke update (periodo) on public.aulas from authenticated;

-- Única função que muda o horário de uma aula. Definer: precisa gravar periodo, que o
-- authenticated não pode mais atualizar. O dono é conferido explicitamente.
create or replace function public.alterar_aula(p_aula uuid, p_inicio timestamptz, p_duracao_min int)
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
  if p_inicio is null or p_duracao_min is null or p_duracao_min <= 0 then
    raise exception 'AULA_INVALIDA' using errcode = '22023';
  end if;
  if not exists (select 1 from public.aulas a where a.id = p_aula and a.personal_id = v_uid) then
    raise exception 'AULA_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;
  perform public.registrar_alteracao('aula');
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
revoke execute on function public.alterar_aula(uuid, timestamptz, int) from public, anon;
grant execute on function public.alterar_aula(uuid, timestamptz, int) to authenticated, service_role;

-- I2 --------------------------------------------------------------------------------------------
-- Início do ciclo para um cadastro e um "hoje" dados: último "mesmo dia do mês" do cadastro, no
-- máximo hoje; em mês curto vale o último dia do mês. Meia-noite de São Paulo.
create or replace function public.ciclo_inicio_em(p_cadastro date, p_hoje date)
returns timestamptz
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_dia int := extract(day from p_cadastro);
  v_mes date := date_trunc('month', p_hoje)::date;
  v_cand date;
begin
  v_cand := v_mes + (least(v_dia, extract(day from (v_mes + interval '1 month - 1 day'))::int) - 1);
  if v_cand > p_hoje then
    v_mes := (v_mes - interval '1 month')::date;
    v_cand := v_mes + (least(v_dia, extract(day from (v_mes + interval '1 month - 1 day'))::int) - 1);
  end if;
  return v_cand::timestamp at time zone 'America/Sao_Paulo';
end;
$$;

-- Ponto único da Task 15 (assinatura paga, primeiro mês livre).
create or replace function public.inicio_ciclo_atual(p_personal uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cadastro date;
begin
  select (c.criado_em at time zone 'America/Sao_Paulo')::date into v_cadastro
    from public.contas c where c.id = p_personal;
  if v_cadastro is null then
    v_cadastro := date_trunc('month', v_hoje)::date;
  end if;
  return public.ciclo_inicio_em(v_cadastro, v_hoje);
end;
$$;

revoke execute on function public.ciclo_inicio_em(date, date) from public, anon;
grant execute on function public.ciclo_inicio_em(date, date) to authenticated, service_role;

-- I1 --------------------------------------------------------------------------------------------
-- Adiciona regras (array [{dia_semana, inicio, fim}], 1 alteração para o lote) sob o bloqueio do
-- personal. A 1ª configuração e adicionar o que já existe não contam.
create or replace function public.adicionar_horario_atendimento(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tinha boolean;
  v_novas int;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if p is null then
    raise exception 'HORARIOS_INVALIDOS' using errcode = '22023';
  end if;
  if jsonb_typeof(p) = 'object' then
    p := jsonb_build_array(p);
  end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then
    raise exception 'HORARIOS_INVALIDOS' using errcode = '22023';
  end if;
  if not exists (select 1 from public.personais where id = v_uid) then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_uid::text || 'alteracoes'));

  select exists (select 1 from public.horarios_atendimento where personal_id = v_uid) into v_tinha;
  select count(*) into v_novas from (
    select distinct n.dia_semana, n.inicio, n.fim
      from jsonb_to_recordset(p) as n(dia_semana smallint, inicio time, fim time)
     where not exists (
       select 1 from public.horarios_atendimento h
        where h.personal_id = v_uid and h.dia_semana = n.dia_semana
          and h.inicio = n.inicio and h.fim = n.fim)
  ) x;
  if v_novas = 0 then
    return;
  end if;
  if v_tinha then
    perform public.registrar_alteracao('atendimento');
  end if;
  insert into public.horarios_atendimento (personal_id, dia_semana, inicio, fim)
    select distinct v_uid, n.dia_semana, n.inicio, n.fim
      from jsonb_to_recordset(p) as n(dia_semana smallint, inicio time, fim time)
     where not exists (
       select 1 from public.horarios_atendimento h
        where h.personal_id = v_uid and h.dia_semana = n.dia_semana
          and h.inicio = n.inicio and h.fim = n.fim);
end;
$$;

-- Remove uma regra (conta 1 alteração). Regra inexistente: HORARIO_NAO_ENCONTRADO, sem contar.
create or replace function public.remover_horario_atendimento(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if not exists (select 1 from public.personais where id = v_uid) then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_uid::text || 'alteracoes'));
  if not exists (select 1 from public.horarios_atendimento where id = p_id and personal_id = v_uid) then
    raise exception 'HORARIO_NAO_ENCONTRADO' using errcode = 'P0002';
  end if;
  perform public.registrar_alteracao('atendimento');
  delete from public.horarios_atendimento where id = p_id and personal_id = v_uid;
end;
$$;

revoke execute on function
  public.adicionar_horario_atendimento(jsonb), public.remover_horario_atendimento(uuid)
from public, anon;
grant execute on function
  public.adicionar_horario_atendimento(jsonb), public.remover_horario_atendimento(uuid)
to authenticated, service_role;
