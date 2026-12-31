-- 0029_seguranca_ataque.sql
-- Correções da rodada adversarial da Task 19.
--
-- A7 (Important): um INSERT direto em aulas com serie_id e ocorrencia de uma ocorrência futura ainda
--   não gerada (além do horizonte de 84 dias) remarcava ou cancelava essa ocorrência sem contar nada;
--   a geração pulava a data porque a linha (serie_id, ocorrencia) já existia.
-- G3 (Minor): o INSERT direto aceitava aula futura já 'concluida'/'cancelada'/'faltou', sobreposta a
--   outra aula (a restrição sem_choque só vale para 'marcada').
--
-- Correção: serie_id, ocorrencia, status e motivo_cancelamento saem do grant de INSERT em aulas.
-- Aula nova criada pelo authenticated nasce sempre 'marcada' e avulsa (igual a marcar_aula).
-- Só gerar_ocorrencias_serie cria aulas de série; ela passa a ser SECURITY DEFINER e confere o dono
-- da série por auth.uid() (antes quem filtrava era a RLS do chamador).
-- criar_serie e estender_series continuam invoker: não gravam essas colunas, só chamam a geração.
-- gerar_ocorrencias_serie segue executável pelo authenticated: ela só gera as ocorrências da própria
-- série, com o mesmo teto de 1 ano de estender_series, e não grava nada que o dono não consiga pelas RPCs.
--
-- N4 (Important): o anônimo listava os buckets públicos portfolio e avatares (pastas = uuid de cada
--   personal, inclusive perfis não publicados, e todos os arquivos). Bucket público serve
--   /object/public/... sem policy de SELECT; a listagem fica só para o dono, que precisa dela para
--   apagar (remove) e regravar com upsert. A exclusão de conta lista pela service_role.

-- ---------------------------------------------------------------------------
-- A7 + G3: grant de INSERT em aulas
-- ---------------------------------------------------------------------------
revoke insert (serie_id, ocorrencia, status, motivo_cancelamento) on public.aulas from authenticated;
-- (continuam: personal_id, periodo, tipo_treino_id, local, vagas, obs)

create or replace function public.gerar_ocorrencias_serie(p_serie uuid, p_de date, p_ate date)
returns table (criadas int, conflitos timestamptz[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  s public.series_aula;
  d date;
  v_ini timestamptz;
  v_aula uuid;
  v_aluno uuid;
  v_criadas int := 0;
  v_conflitos timestamptz[] := '{}';
begin
  select * into s from public.series_aula where id = p_serie;
  -- Definer passa por cima da RLS: só o dono da série (ou a service_role) gera ocorrências.
  if not found
     or (s.personal_id is distinct from v_uid and coalesce(auth.role(), '') <> 'service_role') then
    raise exception 'SERIE_NAO_ENCONTRADA' using errcode = 'P0002';
  end if;
  if p_de is null or p_ate is null then
    raise exception 'SERIE_INVALIDA' using errcode = '22023';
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

revoke execute on function public.gerar_ocorrencias_serie(uuid, date, date) from public, anon;
grant execute on function public.gerar_ocorrencias_serie(uuid, date, date) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- N4: listagem dos buckets públicos só para o dono
-- ---------------------------------------------------------------------------
drop policy if exists portfolio_leitura on storage.objects;
drop policy if exists avatares_leitura on storage.objects;

drop policy if exists portfolio_leitura_dono on storage.objects;
create policy portfolio_leitura_dono on storage.objects
  for select to authenticated
  using (bucket_id = 'portfolio' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists avatares_leitura_dono on storage.objects;
create policy avatares_leitura_dono on storage.objects
  for select to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
