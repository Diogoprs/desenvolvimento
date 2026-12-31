-- 0027_cancelamentos_livres.sql
-- Cancelamentos livres. O personal que cancela uma aula (cancelar_aula) ou uma série
-- (cancelar_serie) usa a franquia de cancelamentos livres do ciclo: os primeiros N (cancelamentos_livres(),
-- hoje 3) não gastam alteração; do seguinte em diante cada cancelamento conta 1 alteração e é recusado com
-- LIMITE_PLANO:alteracoes quando elas acabam, antes de mudar qualquer coisa, sob o mesmo bloqueio consultivo
-- de registrar_alteracao. O cancelamento interno de alterar_serie (encerra a série antiga) não conta: a
-- alteração já foi contada, e a função sinaliza isso com a variável de transação app.alterando_serie
-- (set_config local; o PostgREST não deixa o cliente defini-la).
-- Idempotente: pode ser aplicada de novo.

-- tipo aceita "cancelamento"; consome = false marca o cancelamento livre (não entra em contar_alteracoes).
alter table public.alteracoes_agenda drop constraint if exists alteracoes_agenda_tipo_check;
alter table public.alteracoes_agenda
  add constraint alteracoes_agenda_tipo_check check (tipo in ('aula', 'serie', 'atendimento', 'cancelamento'));
alter table public.alteracoes_agenda add column if not exists consome boolean not null default true;

-- A franquia de cancelamentos livres por ciclo: um único lugar.
create or replace function public.cancelamentos_livres()
returns int
language sql
immutable
set search_path = ''
as $$ select 3 $$;

-- Só as linhas que consomem alteração entram na contagem do limite.
create or replace function public.contar_alteracoes(p_personal uuid)
returns int
language sql
stable
set search_path = ''
as $$
  select count(*)::int from public.alteracoes_agenda a
   where a.personal_id = p_personal and a.consome and a.criado_em >= public.inicio_ciclo_atual(p_personal);
$$;

-- Cancelamentos (livres e pagos) do ciclo.
create or replace function public.contar_cancelamentos(p_personal uuid)
returns int
language sql
stable
set search_path = ''
as $$
  select count(*)::int from public.alteracoes_agenda a
   where a.personal_id = p_personal and a.tipo = 'cancelamento' and a.criado_em >= public.inicio_ciclo_atual(p_personal);
$$;

-- Registra 1 cancelamento do usuário logado. Dentro da franquia: livre. Depois: consome 1 alteração
-- (recusa com LIMITE_PLANO:alteracoes quando acabaram). Mesmo bloqueio consultivo de registrar_alteracao.
create or replace function public.registrar_cancelamento()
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
  if public.contar_cancelamentos(v_uid) < public.cancelamentos_livres() then
    insert into public.alteracoes_agenda (personal_id, tipo, consome) values (v_uid, 'cancelamento', false);
    return;
  end if;
  v_limite := public.limite_atual(v_uid);
  if v_limite is null or public.contar_alteracoes(v_uid) >= v_limite then
    raise exception 'LIMITE_PLANO:alteracoes' using errcode = 'P0001',
      detail = 'Cancelamentos livres e alterações do ciclo esgotados.';
  end if;
  insert into public.alteracoes_agenda (personal_id, tipo, consome) values (v_uid, 'cancelamento', true);
end;
$$;

-- Para a tela: cancelamentos feitos no ciclo e a franquia livre.
create or replace function public.meus_cancelamentos()
returns table (usados int, livres int)
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  return query select public.contar_cancelamentos(auth.uid()), public.cancelamentos_livres();
end;
$$;

create or replace function public.cancelar_aula(p_aula uuid, p_motivo text default null)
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
  -- alterar_serie cancela a série antiga por aqui sem contar de novo (ver o cabeçalho).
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

-- alterar_serie: igual à 0018, mais o sinal de que o cancelamento interno não conta.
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

  -- A alteração já foi contada acima: encerrar a série antiga não é um cancelamento do personal.
  perform set_config('app.alterando_serie', '1', true);
  perform public.cancelar_serie(p_serie, p_a_partir, 'Série alterada');
  perform set_config('app.alterando_serie', '', true);
  return public.criar_serie(
    v_base || (coalesce(p, '{}'::jsonb) - 'inicio' - 'datas_excluidas')
      || jsonb_build_object('inicio', p_a_partir, 'datas_excluidas', to_jsonb(v_excl)));
end;
$$;

revoke execute on function
  public.cancelamentos_livres(), public.contar_cancelamentos(uuid), public.registrar_cancelamento(), public.meus_cancelamentos()
from public, anon, authenticated;
grant execute on function
  public.cancelamentos_livres(), public.contar_cancelamentos(uuid), public.registrar_cancelamento(), public.meus_cancelamentos()
to authenticated, service_role;
revoke execute on function public.cancelar_aula(uuid, text), public.cancelar_serie(uuid, date, text), public.alterar_serie(uuid, date, jsonb) from public, anon;
grant execute on function public.cancelar_aula(uuid, text), public.cancelar_serie(uuid, date, text), public.alterar_serie(uuid, date, jsonb) to authenticated, service_role;
