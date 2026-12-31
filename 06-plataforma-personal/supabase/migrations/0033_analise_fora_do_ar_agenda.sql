-- 0033_analise_fora_do_ar_agenda.sql
-- Decisão final do usuário na etapa 16c (2026-12-11), que substitui a regra da 0031:
--
-- * Em análise, a página NÃO fica visível (anônimo, alunos e visitantes): a leitura pública exige
--   situacao_cadastro = 'ativo'. Só o administrador aprova (aprovar_cadastro -> 'ativo' e publicado).
-- * Um desativado que corrige e reenvia volta para 'em_analise' e continua fora do ar até aprovar.
-- * No painel tudo fica liberado em análise (fotos, tipos de treino, treinos, academias, alunos):
--   os gatilhos barrar_em_analise da 0031 saem.
-- * Só a AGENDA fica bloqueada enquanto o cadastro não está aprovado: em análise recusa com
--   CADASTRO_EM_ANALISE; desativado (página fora do ar pelo admin) recusa com CADASTRO_DESATIVADO.
--   O bloqueio vale para toda escrita na agenda (marcar, séries, alterar, cancelar, horários de
--   atendimento, bloqueios, alunos das aulas), feita por RPC ou direto na tabela, inclusive cancelar
--   uma aula que já existia (escolha mais simples e segura). A service_role e o acesso direto ao banco
--   (sem usuário) passam, e também as escritas em cascata disparadas por outra operação permitida
--   (ex.: apagar um tipo de treino zera aulas.tipo_treino_id).

-- ---------------------------------------------------------------------------
-- 1. Painel liberado em análise: sai o bloqueio da 0031
-- ---------------------------------------------------------------------------
drop trigger if exists fotos_em_analise on public.fotos;
drop trigger if exists tipos_treino_em_analise on public.tipos_treino;
drop trigger if exists treinos_em_analise on public.treinos;
drop trigger if exists academias_em_analise on public.academias;
drop trigger if exists alunos_em_analise on public.alunos;
drop trigger if exists alunos_em_analise_desarquivar on public.alunos;
drop function if exists public.barrar_em_analise();

-- ---------------------------------------------------------------------------
-- 2. Enviar para análise: fica 'em_analise' e fora do ar até o admin aprovar
-- ---------------------------------------------------------------------------
-- Não mexe em publicado: a leitura pública exige 'ativo', então nada vai ao ar antes da aprovação
-- (aprovar_cadastro publica). O campo antigo despublicado_admin sai junto com 'desativado', como antes.
-- Reenviar em análise mantém o lugar na fila (analise_pedida_em). Cadastro ativo e no ar não se
-- rebaixa sozinho: recusa com CADASTRO_JA_ATIVO.
create or replace function public.enviar_para_analise()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
  v_slug text;
  v_nome text;
  v_situacao text;
  v_publicado boolean;
  v_bloqueado boolean;
begin
  if v_id is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;

  select p.slug, c.nome, p.situacao_cadastro, p.publicado, p.despublicado_admin
    into v_slug, v_nome, v_situacao, v_publicado, v_bloqueado
    from public.personais p
    join public.contas c on c.id = p.id
   where p.id = v_id
     for update of p;
  if not found then
    raise exception 'NAO_E_PERSONAL' using errcode = '42501';
  end if;
  if btrim(coalesce(v_nome, '')) = '' or btrim(coalesce(v_slug, '')) = '' then
    raise exception 'ANALISE_SEM_NOME_OU_LINK' using errcode = '22023';
  end if;
  if v_situacao = 'ativo' and v_publicado and not v_bloqueado then
    raise exception 'CADASTRO_JA_ATIVO' using errcode = '22023';
  end if;

  update public.personais
     set situacao_cadastro = 'em_analise',
         situacao_motivo = null,
         analise_pedida_em = case when v_situacao = 'em_analise'
                                  then coalesce(analise_pedida_em, now()) else now() end,
         despublicado_admin = false,
         despublicado_motivo = null
   where id = v_id;
end;
$$;

revoke execute on function public.enviar_para_analise() from public, anon, authenticated;
grant execute on function public.enviar_para_analise() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Leitura pública: só 'ativo', publicado e sem o bloqueio antigo
-- ---------------------------------------------------------------------------
create or replace function public.perfil_publico(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.personais%rowtype;
  v_nome text;
begin
  select * into v_p from public.personais where slug = p_slug;
  if not found or not v_p.publicado or v_p.despublicado_admin
     or v_p.situacao_cadastro <> 'ativo' then
    return null;
  end if;
  select nome into v_nome from public.contas where id = v_p.id;

  return jsonb_build_object(
    'nome', v_nome,
    'slug', v_p.slug,
    'foto_url', v_p.foto_url,
    'cidade', v_p.cidade,
    'bairro', v_p.bairro,
    'uf', v_p.uf,
    'especialidades', to_jsonb(v_p.especialidades),
    'sobre', v_p.sobre,
    'como_treino', v_p.como_treino,
    'atendimento', to_jsonb(v_p.atendimento),
    'regiao', v_p.regiao,
    'preco_aula', v_p.preco_aula,
    'preco_a_partir', v_p.preco_a_partir,
    'instagram', v_p.instagram,
    'whatsapp', v_p.whatsapp,
    'cref_verificado', v_p.cref_status = 'verificado',
    'fotos', coalesce((
      select jsonb_agg(jsonb_build_object('caminho', f.storage_path, 'legenda', f.legenda)
                       order by f.ordem, f.criado_em, f.id)
      from public.fotos f
      where f.personal_id = v_p.id
        and public.item_liberado(f.personal_id, 'fotos', f.criado_em, f.id)
    ), '[]'::jsonb),
    'tipos_treino', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'nome', t.nome, 'descricao', t.descricao,
               'duracao_min', t.duracao_min, 'preco', t.preco)
             order by t.criado_em, t.id)
      from public.tipos_treino t
      where t.personal_id = v_p.id
        and public.item_liberado(t.personal_id, 'tipos_treino', t.criado_em, t.id)
    ), '[]'::jsonb),
    'treinos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', tr.id, 'titulo', tr.titulo, 'objetivo', tr.objetivo, 'nivel', tr.nivel)
             order by tr.criado_em, tr.id)
      from public.treinos tr
      where tr.personal_id = v_p.id and not tr.rascunho
        and public.item_liberado(tr.personal_id, 'treinos', tr.criado_em, tr.id)
    ), '[]'::jsonb),
    'academias', coalesce((
      select jsonb_agg(jsonb_build_object('nome', a.nome, 'endereco', a.endereco)
                       order by a.criado_em, a.id)
      from public.academias a
      where a.personal_id = v_p.id
        and public.item_liberado(a.personal_id, 'academias', a.criado_em, a.id)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.treino_publico(p_slug text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_p public.personais%rowtype;
  v_nome text;
  v_t public.treinos%rowtype;
begin
  select * into v_p from public.personais where slug = p_slug;
  if not found or not v_p.publicado or v_p.despublicado_admin
     or v_p.situacao_cadastro <> 'ativo' then
    return null;
  end if;
  select * into v_t from public.treinos
  where id = p_id and personal_id = v_p.id and not rascunho;
  if not found or not public.item_liberado(v_t.personal_id, 'treinos', v_t.criado_em, v_t.id) then
    return null;
  end if;
  select nome into v_nome from public.contas where id = v_p.id;

  return jsonb_build_object(
    'id', v_t.id,
    'titulo', v_t.titulo,
    'objetivo', v_t.objetivo,
    'nivel', v_t.nivel,
    'descricao', v_t.descricao,
    'dias', v_t.dias,
    'personal', jsonb_build_object('nome', v_nome, 'slug', v_p.slug, 'cidade', v_p.cidade)
  );
end;
$$;

revoke execute on function public.perfil_publico(text), public.treino_publico(text, uuid)
  from public, anon, authenticated;
grant execute on function public.perfil_publico(text), public.treino_publico(text, uuid)
  to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Agenda bloqueada enquanto o cadastro não está aprovado (em análise ou desativado)
-- ---------------------------------------------------------------------------
-- Gatilho nas tabelas da agenda: pega toda escrita, venha de RPC (marcar_aula, criar_serie,
-- estender_series, gerar_ocorrencias_serie, alterar_*, cancelar_*, adicionar/remover horário) ou de
-- grant direto. Security definer só para ler a situação sem depender da RLS; não grava nada.
create or replace function public.barrar_agenda_sem_aprovacao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_personal uuid;
  v_situacao text;
  v_bloqueado boolean;
begin
  -- Servidor (service_role), acesso direto ao banco (sem usuário) e escrita em cascata de outra
  -- operação (FK on delete set null, outro gatilho: a origem é que decide) passam.
  if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role' and pg_trigger_depth() <= 1 then
    -- (ifs separados: OLD só existe em UPDATE/DELETE e NEW só em INSERT/UPDATE)
    if tg_op = 'DELETE' then
      if tg_table_name = 'aula_alunos' then
        select a.personal_id into v_personal from public.aulas a where a.id = old.aula_id;
      elsif tg_table_name = 'series_alunos' then
        select s.personal_id into v_personal from public.series_aula s where s.id = old.serie_id;
      else
        v_personal := old.personal_id;
      end if;
    else
      if tg_table_name = 'aula_alunos' then
        select a.personal_id into v_personal from public.aulas a where a.id = new.aula_id;
      elsif tg_table_name = 'series_alunos' then
        select s.personal_id into v_personal from public.series_aula s where s.id = new.serie_id;
      else
        v_personal := new.personal_id;
      end if;
    end if;

    select situacao_cadastro, despublicado_admin into v_situacao, v_bloqueado
      from public.personais where id = v_personal;
    if v_situacao = 'em_analise' then
      raise exception 'CADASTRO_EM_ANALISE' using errcode = '42501';
    end if;
    if v_situacao = 'desativado' or coalesce(v_bloqueado, false) then
      raise exception 'CADASTRO_DESATIVADO' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke execute on function public.barrar_agenda_sem_aprovacao() from public, anon, authenticated;

drop trigger if exists aulas_sem_aprovacao on public.aulas;
create trigger aulas_sem_aprovacao
  before insert or update on public.aulas
  for each row execute function public.barrar_agenda_sem_aprovacao();

drop trigger if exists series_aula_sem_aprovacao on public.series_aula;
create trigger series_aula_sem_aprovacao
  before insert or update on public.series_aula
  for each row execute function public.barrar_agenda_sem_aprovacao();

drop trigger if exists aula_alunos_sem_aprovacao on public.aula_alunos;
create trigger aula_alunos_sem_aprovacao
  before insert or delete on public.aula_alunos
  for each row execute function public.barrar_agenda_sem_aprovacao();

drop trigger if exists series_alunos_sem_aprovacao on public.series_alunos;
create trigger series_alunos_sem_aprovacao
  before insert or delete on public.series_alunos
  for each row execute function public.barrar_agenda_sem_aprovacao();

drop trigger if exists horarios_atendimento_sem_aprovacao on public.horarios_atendimento;
create trigger horarios_atendimento_sem_aprovacao
  before insert or update or delete on public.horarios_atendimento
  for each row execute function public.barrar_agenda_sem_aprovacao();

drop trigger if exists bloqueios_sem_aprovacao on public.bloqueios;
create trigger bloqueios_sem_aprovacao
  before insert or update or delete on public.bloqueios
  for each row execute function public.barrar_agenda_sem_aprovacao();
