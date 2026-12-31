-- 0061_ajustes_lancamento_2.sql
-- Ajustes antes do lançamento, segundo lote.
--
-- * E aula avulsa: duração de 15 a 300 minutos e início até hoje (São Paulo) + 366 dias,
--   o mesmo teto das séries (gerar_ocorrencias_serie, estender_series). Gatilho em aulas, então vale para
--   marcar_aula, para o INSERT direto e para alterar_aula. Só aula avulsa (serie_id nulo): as ocorrências
--   de série seguem as regras da série. Só para quem está logado: a service_role (rotinas e testes) passa.
--   Erros: AULA_DURACAO (inclui período sem fim) e AULA_MUITO_LONGE.
-- * F limite_atual(p_personal) e inicio_ciclo_atual(p_personal) só do
--   próprio personal. Os corpos mudam para o schema `interno` (SECURITY DEFINER, como eram), que a API
--   não expõe. As funções públicas viram SECURITY INVOKER e, quando quem chama é o `authenticated`
--   (direto pela API ou por uma função/gatilho invoker, como meus_limites e verificar_limite), conferem:
--     conta encerrada        -> CONTA_ENCERRADA (42501), a barreira da 0043;
--     verificação pendente   -> VERIFICACAO_PENDENTE (42501), a barreira da 0051;
--     outro personal         -> SEM_PERMISSAO (42501), salvo o admin.
--   Dentro de funções SECURITY DEFINER (perfil_publico, treino_publico, portfolio_cabe_arquivo, RPCs do
--   admin) o current_user é o dono, então nada muda: a página pública de outro personal continua.
--   A service_role também passa. Assinaturas, grants e retorno iguais (nunca NULL).
-- * G pendencias_asaas ganha o tipo evento_com_erro: evento do webhook que falhou de um jeito
--   que nova tentativa não resolve (dado inválido, cobrança ou plano desconhecido, restrição do banco).
--   O webhook responde 200 (para o Asaas não pausar a fila) e o admin confere. Só para conferir: a rotina
--   diária não refaz.

-- ---------------------------------------------------------------------------
-- 1. E: teto da aula avulsa
-- ---------------------------------------------------------------------------
create or replace function public.conferir_aula_avulsa()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if new.serie_id is not null then
    return new;
  end if;
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.periodo is not distinct from old.periodo then
    return new;
  end if;
  if lower_inf(new.periodo) or upper_inf(new.periodo)
     or upper(new.periodo) - lower(new.periodo) < interval '15 minutes'
     or upper(new.periodo) - lower(new.periodo) > interval '300 minutes' then
    raise exception 'AULA_DURACAO' using errcode = '22023';
  end if;
  if (lower(new.periodo) at time zone 'America/Sao_Paulo')::date > v_hoje + 366 then
    raise exception 'AULA_MUITO_LONGE' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.conferir_aula_avulsa() from public, anon, authenticated;

drop trigger if exists aulas_conferir_avulsa on public.aulas;
create trigger aulas_conferir_avulsa
  before insert or update of periodo on public.aulas
  for each row execute function public.conferir_aula_avulsa();

-- ---------------------------------------------------------------------------
-- 2. F: limite e ciclo só do próprio personal
-- ---------------------------------------------------------------------------
create schema if not exists interno;
revoke all on schema interno from public, anon;
grant usage on schema interno to authenticated, service_role;

-- Corpo atual de public.limite_atual (0056), sem mudança.
create or replace function interno.limite_atual(p_personal uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cadastro date;
  v_sub int;
  v_exp int;
begin
  -- Plano pago vale até valido_ate e mais 3 dias para regularizar.
  select pl.limite into v_sub
    from public.assinaturas a
    join public.planos pl on pl.id = case
      when a.plano_proximo_desde is not null and a.plano_proximo is not null and a.plano_proximo_desde <= v_hoje
        then a.plano_proximo
      else a.plano_id end
   where a.personal_id = p_personal and a.valido_ate is not null and a.valido_ate + 3 >= v_hoje;

  select (c.criado_em at time zone 'America/Sao_Paulo')::date into v_cadastro
    from public.contas c where c.id = p_personal;
  if v_cadastro is not null and v_hoje < (v_cadastro + interval '1 month')::date then
    select pl.limite into v_exp from public.planos pl where pl.id = 'plano3';
    if v_exp is not null then
      return greatest(v_exp, coalesce(v_sub, 0));
    end if;
  end if;

  if v_sub is not null then
    return v_sub;
  end if;
  return (select pl.limite from public.planos pl where pl.id = 'gratis');
end;
$$;

-- Corpo atual de public.inicio_ciclo_atual (0056), sem mudança.
create or replace function interno.inicio_ciclo_atual(p_personal uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cadastro date;
  v_ate date;
  v_ini date;
begin
  -- Nos 3 dias para regularizar, o ciclo continua o do plano que venceu.
  select a.valido_ate into v_ate
    from public.assinaturas a
   where a.personal_id = p_personal and a.valido_ate is not null and a.valido_ate + 3 >= v_hoje;
  if v_ate is not null then
    v_ini := (v_ate - interval '1 month')::date;
    if v_ini > v_hoje then
      v_ini := (v_ini - interval '1 month')::date;
    end if;
    return v_ini::timestamp at time zone 'America/Sao_Paulo';
  end if;

  select (c.criado_em at time zone 'America/Sao_Paulo')::date into v_cadastro
    from public.contas c where c.id = p_personal;
  if v_cadastro is null then
    v_cadastro := date_trunc('month', v_hoje)::date;
  end if;
  return public.ciclo_inicio_em(v_cadastro, v_hoje);
end;
$$;

-- Porteiro (SECURITY INVOKER: current_user é quem chama a função pública).
create or replace function interno.exigir_leitura_do_personal(p_personal uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return;
  end if;
  if public.eu_encerrado() then
    raise exception 'CONTA_ENCERRADA' using errcode = '42501';
  end if;
  if public.verificacao_pendente() then
    raise exception 'VERIFICACAO_PENDENTE' using errcode = '42501';
  end if;
  if p_personal is distinct from auth.uid() and not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
end;
$$;

revoke all on function interno.limite_atual(uuid), interno.inicio_ciclo_atual(uuid), interno.exigir_leitura_do_personal(uuid)
  from public, anon;
grant execute on function interno.limite_atual(uuid), interno.inicio_ciclo_atual(uuid), interno.exigir_leitura_do_personal(uuid)
  to authenticated, service_role;

create or replace function public.limite_atual(p_personal uuid)
returns integer
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  perform interno.exigir_leitura_do_personal(p_personal);
  return interno.limite_atual(p_personal);
end;
$$;

create or replace function public.inicio_ciclo_atual(p_personal uuid)
returns timestamptz
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  perform interno.exigir_leitura_do_personal(p_personal);
  return interno.inicio_ciclo_atual(p_personal);
end;
$$;

revoke all on function public.limite_atual(uuid), public.inicio_ciclo_atual(uuid) from public, anon;
grant execute on function public.limite_atual(uuid), public.inicio_ciclo_atual(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. G: tipo evento_com_erro nas pendências do Asaas
-- ---------------------------------------------------------------------------
alter table public.pendencias_asaas drop constraint if exists pendencias_asaas_tipo_check;
alter table public.pendencias_asaas add constraint pendencias_asaas_tipo_check
  check (tipo in ('cancelar_assinatura', 'cancelar_cobranca', 'valor_assinatura', 'estornar_pagamento',
                  'estorno_no_asaas', 'contestacao', 'assinatura_apagada', 'evento_com_erro'));
