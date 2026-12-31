-- 0018_limite_alteracoes.sql
-- Limite de alterações de agenda por ciclo mensal.
--
-- Contam: alterar_aula ("só esta aula"), alterar_serie ("esta e as próximas") e salvar_horarios_atendimento
-- quando já havia regras e o conjunto mudou. Não contam: marcar, criar série, cancelar, bloqueios.
-- O valor do limite vem de limite_atual(); a contagem é feita na mesma transação da mudança, então
-- uma mudança recusada ou que falha não conta. Fecha na falha: limite NULL recusa.
-- inicio_ciclo_atual é o ponto único que a Task 15 troca (assinatura paga, primeiro mês livre).

-- Limpa restos de uma aplicação parcial anterior (o CLI aplica comando a comando).
drop table if exists public.alteracoes_agenda cascade;
drop function if exists public.inicio_ciclo_atual(uuid) cascade;
drop function if exists public.contar_alteracoes(uuid);
drop function if exists public.alteracoes_usadas();
drop function if exists public.registrar_alteracao(text);
drop function if exists public.salvar_horarios_atendimento(jsonb);

create table public.alteracoes_agenda (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personais (id) on delete cascade,
  tipo text not null check (tipo in ('aula', 'serie', 'atendimento')),
  criado_em timestamptz not null default now()
);
create index alteracoes_agenda_personal_idx on public.alteracoes_agenda (personal_id, criado_em);

alter table public.alteracoes_agenda enable row level security;
create policy alteracoes_dono_select on public.alteracoes_agenda
  for select to authenticated using (personal_id = (select auth.uid()));
create policy alteracoes_admin_select on public.alteracoes_agenda
  for select to authenticated using ((select public.eh_admin()));

revoke all on public.alteracoes_agenda from public, anon, authenticated;
grant select on public.alteracoes_agenda to authenticated;
grant all on public.alteracoes_agenda to service_role;

-- Início do ciclo em vigor: o último "mesmo dia do mês" do cadastro (meia-noite de São Paulo; em mês
-- curto vale o último dia do mês). com assinatura paga, devolver o início do ciclo dela.
create function public.inicio_ciclo_atual(p_personal uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_cadastro date;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_dia int;
  v_mes date;
  v_cand date;
begin
  select (c.criado_em at time zone 'America/Sao_Paulo')::date into v_cadastro
    from public.contas c where c.id = p_personal;
  if v_cadastro is null then
    v_cadastro := date_trunc('month', v_hoje)::date;
  end if;
  v_dia := extract(day from v_cadastro);
  v_mes := date_trunc('month', v_hoje)::date;
  v_cand := v_mes + (least(v_dia, extract(day from (v_mes + interval '1 month - 1 day'))::int) - 1);
  if v_cand > v_hoje then
    v_mes := (v_mes - interval '1 month')::date;
    v_cand := v_mes + (least(v_dia, extract(day from (v_mes + interval '1 month - 1 day'))::int) - 1);
  end if;
  return v_cand::timestamp at time zone 'America/Sao_Paulo';
end;
$$;

create function public.contar_alteracoes(p_personal uuid)
returns int
language sql
stable
set search_path = ''
as $$
  select count(*)::int from public.alteracoes_agenda a
   where a.personal_id = p_personal and a.criado_em >= public.inicio_ciclo_atual(p_personal);
$$;

create function public.alteracoes_usadas()
returns int
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  return public.contar_alteracoes(auth.uid());
end;
$$;

-- Registra 1 alteração do usuário logado ou recusa com LIMITE_PLANO:alteracoes. Chamada no começo
-- das funções de alteração, antes de mudar qualquer coisa, na mesma transação delas. O bloqueio
-- consultivo vale para duas abas ao mesmo tempo.
create function public.registrar_alteracao(p_tipo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limite int;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_uid::text || 'alteracoes'));
  v_limite := public.limite_atual(v_uid);
  if v_limite is null then
    raise exception 'LIMITE_PLANO:alteracoes' using errcode = 'P0001',
      detail = 'Limite do plano indisponível (limite_atual devolveu NULL).';
  end if;
  if public.contar_alteracoes(v_uid) >= v_limite then
    raise exception 'LIMITE_PLANO:alteracoes' using errcode = 'P0001',
      detail = format('O plano atual permite %s alterações por ciclo.', v_limite);
  end if;
  insert into public.alteracoes_agenda (personal_id, tipo) values (v_uid, p_tipo);
end;
$$;

-- meus_limites ganha o item 'alteracoes' (usadas no ciclo, limite do plano).
create or replace function public.meus_limites()
returns table (item text, usado int, limite int)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
  v_limite int;
begin
  if v_id is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  v_limite := coalesce(public.limite_atual(v_id), 0);
  return query
    select t.nome, t.usado, v_limite
    from (
      select i.nome, public.contar_itens(v_id, i.nome) as usado, i.n
      from unnest(array['fotos', 'alunos', 'tipos_treino', 'treinos', 'academias']) with ordinality
        as i(nome, n)
      union all
      select 'alteracoes', public.contar_alteracoes(v_id), 6
    ) t
    order by t.n;
end;
$$;

-- alterar_aula: igual à 0010, mais o registro da alteração antes da mudança.
create or replace function public.alterar_aula(p_aula uuid, p_inicio timestamptz, p_duracao_min int)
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

-- alterar_serie: igual à 0015, mais o registro da alteração antes da mudança.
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

  perform public.cancelar_serie(p_serie, p_a_partir, 'Série alterada');
  return public.criar_serie(
    v_base || (coalesce(p, '{}'::jsonb) - 'inicio' - 'datas_excluidas')
      || jsonb_build_object('inicio', p_a_partir, 'datas_excluidas', to_jsonb(v_excl)));
end;
$$;

-- salvar_horarios_atendimento: substitui as regras do personal numa transação. Conta 1 alteração
-- quando já havia regras e o conjunto mudou; a primeira vez e salvar igual não contam.
-- p = [{"dia_semana":1,"inicio":"06:00","fim":"12:00"}, ...]
create function public.salvar_horarios_atendimento(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tinha boolean;
  v_igual boolean;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'array' then
    raise exception 'HORARIOS_INVALIDOS' using errcode = '22023';
  end if;
  if not exists (select 1 from public.personais where id = v_uid) then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_uid::text || 'alteracoes'));

  select exists (select 1 from public.horarios_atendimento where personal_id = v_uid) into v_tinha;
  select not exists (
      (select h.dia_semana, h.inicio, h.fim from public.horarios_atendimento h where h.personal_id = v_uid
       except select n.dia_semana, n.inicio, n.fim
         from jsonb_to_recordset(p) as n(dia_semana smallint, inicio time, fim time))
      union all
      (select n.dia_semana, n.inicio, n.fim
         from jsonb_to_recordset(p) as n(dia_semana smallint, inicio time, fim time)
       except select h.dia_semana, h.inicio, h.fim from public.horarios_atendimento h where h.personal_id = v_uid)
    ) into v_igual;

  if v_igual then
    return;
  end if;
  if v_tinha then
    perform public.registrar_alteracao('atendimento');
  end if;
  delete from public.horarios_atendimento where personal_id = v_uid;
  insert into public.horarios_atendimento (personal_id, dia_semana, inicio, fim)
    select distinct v_uid, n.dia_semana, n.inicio, n.fim
      from jsonb_to_recordset(p) as n(dia_semana smallint, inicio time, fim time);
end;
$$;

-- Horários de atendimento só mudam por salvar_horarios_atendimento.
revoke insert, update, delete on public.horarios_atendimento from authenticated;
revoke insert (personal_id, dia_semana, inicio, fim), update (dia_semana, inicio, fim)
  on public.horarios_atendimento from authenticated;

revoke execute on function
  public.inicio_ciclo_atual(uuid), public.contar_alteracoes(uuid), public.alteracoes_usadas(),
  public.registrar_alteracao(text), public.salvar_horarios_atendimento(jsonb)
from public, anon, authenticated;
grant execute on function
  public.inicio_ciclo_atual(uuid), public.contar_alteracoes(uuid), public.alteracoes_usadas(),
  public.registrar_alteracao(text), public.salvar_horarios_atendimento(jsonb)
to authenticated, service_role;
grant execute on function public.alterar_aula(uuid, timestamptz, int) to authenticated, service_role;
