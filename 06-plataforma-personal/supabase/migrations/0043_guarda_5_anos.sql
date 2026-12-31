-- 0043_guarda_5_anos.sql
-- Guarda dos dados por 5 anos, encerrar conta e expurgo automático.
--
-- * contas.encerrada_em: quando o próprio personal encerrou a conta ("Excluir minha conta" virou
--   "Encerrar minha conta"). contas.guardar_ate: até quando os dados ficam guardados; depois disso o
--   expurgo apaga tudo de verdade.
-- * guardar_ate = data da desativação (pelo admin) ou do encerramento + 5 anos. Um gatilho em
--   personais mantém a regra para toda mudança de situação (aprovar, desaprovar, desativar, reativar,
--   enviar para análise, encerrar, reativar conta): entrar em 'desativado' ou 'encerrado' marca
--   now() + 5 anos; voltar para 'ativo' ou 'em_analise' limpa (a contagem para). Ativos nunca expiram.
-- * personais.situacao_cadastro ganha 'encerrado' (fora do ar: a leitura pública exige 'ativo').
--   A situação e o motivo de antes ficam em situacao_antes_encerramento / motivo_antes_encerramento
--   para "Reativar conta" devolver o cadastro como estava.
-- * Conta encerrada não lê nem escreve nada (só a própria linha de contas, para o servidor saber que
--   ela está encerrada): uma policy RESTRICTIVE em cada tabela com RLS (para authenticated) e um gatilho
--   por comando em cada tabela, que barra também as RPCs SECURITY DEFINER (CONTA_ENCERRADA). Storage:
--   policy restritiva em storage.objects. O admin e a service_role não são afetados. Tabela nova com RLS
--   precisa receber a mesma policy e o mesmo gatilho (veja o bloco "Barreira" abaixo).
-- * encerrar_minha_conta(): o próprio personal encerra (o servidor cancela a assinatura no Asaas, bane
--   o login pela Admin API e tira a página do cache). Nada é apagado. Admin não encerra a própria conta.
-- * reativar_conta(p_conta): admin reativa uma conta encerrada (o servidor tira o banimento).
-- * admin_guarda_conta(p_conta): encerrada_em e guardar_ate para a ficha do admin.
-- * conta_encerrada_por(p_email, p_cpf): só service_role; o cadastro avisa "Esta conta foi encerrada".
--   registrar_conta recusa o CPF de uma conta encerrada com CONTA_ENCERRADA.
-- * Alunos: apagar vira arquivar (sem DELETE para authenticated); alunos.arquivado_em é a data do
--   arquivamento (gatilho). O expurgo apaga os arquivados há mais de 5 anos.
-- * Expurgo (só service_role): expurgo_contas_vencidas() lista as contas com guardar_ate vencido (o
--   servidor apaga os arquivos do Storage e o usuário pela Admin API; as linhas vão em cascata);
--   expurgar_alunos_arquivados(p_corte) apaga os alunos arquivados antes do corte (que precisa ter
--   5 anos ou mais); cada execução fica registrada em public.expurgos.

-- ---------------------------------------------------------------------------
-- 1. Colunas
-- ---------------------------------------------------------------------------
alter table public.contas
  add column if not exists encerrada_em timestamptz,
  add column if not exists guardar_ate timestamptz;

create index if not exists contas_guardar_ate_idx on public.contas (guardar_ate) where guardar_ate is not null;

alter table public.personais
  add column if not exists situacao_antes_encerramento text,
  add column if not exists motivo_antes_encerramento text;

alter table public.personais drop constraint if exists personais_situacao_cadastro_check;
alter table public.personais add constraint personais_situacao_cadastro_check
  check (situacao_cadastro in ('ativo', 'em_analise', 'desativado', 'encerrado'));

alter table public.personais drop constraint if exists personais_situacao_antes_encerramento_check;
alter table public.personais add constraint personais_situacao_antes_encerramento_check
  check (situacao_antes_encerramento is null or situacao_antes_encerramento in ('ativo', 'em_analise', 'desativado'));

alter table public.alunos add column if not exists arquivado_em timestamptz;

-- Arquivados antes desta migração: a data real não foi guardada; a contagem começa hoje.
update public.alunos set arquivado_em = now() where arquivado and arquivado_em is null;

-- Desativados antes desta migração: conta da última desativação registrada no histórico (0040) ou de hoje.
update public.contas c
   set guardar_ate = coalesce(
         (select max(h.em) from public.historico_personal h
           where h.personal_id = c.id and h.tipo = 'situacao' and h.para = 'desativado'),
         now()) + interval '5 years'
  from public.personais p
 where p.id = c.id and p.situacao_cadastro = 'desativado' and c.guardar_ate is null;

-- ---------------------------------------------------------------------------
-- 2. Alunos: data do arquivamento e sem DELETE pelo personal
-- ---------------------------------------------------------------------------
create or replace function public.datar_arquivamento_aluno()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.arquivado_em := case when new.arquivado then coalesce(new.arquivado_em, now()) end;
  elsif new.arquivado is distinct from old.arquivado then
    new.arquivado_em := case when new.arquivado then now() end;
  end if;
  return new;
end;
$$;
revoke all on function public.datar_arquivamento_aluno() from public, anon, authenticated;

drop trigger if exists alunos_datar_arquivamento on public.alunos;
create trigger alunos_datar_arquivamento
  before insert or update of arquivado on public.alunos
  for each row execute function public.datar_arquivamento_aluno();

-- Apagar aluno vira arquivar: o personal não apaga mais; só o expurgo (service_role).
revoke delete on public.alunos from authenticated;

-- ---------------------------------------------------------------------------
-- 3. Registro das execuções do expurgo
-- ---------------------------------------------------------------------------
create table if not exists public.expurgos (
  id bigint generated always as identity primary key,
  executado_em timestamptz not null default now(),
  contas_apagadas int not null default 0,
  alunos_apagados int not null default 0,
  registros_acesso_apagados int not null default 0,
  falhas int not null default 0
);
create index if not exists expurgos_executado_em_idx on public.expurgos (executado_em desc);

alter table public.expurgos enable row level security;
drop policy if exists expurgos_admin_select on public.expurgos;
create policy expurgos_admin_select on public.expurgos
  for select to authenticated using ((select public.eh_admin()));
revoke all on public.expurgos from public, anon, authenticated;
grant select on public.expurgos to authenticated;
grant all on public.expurgos to service_role;

-- ---------------------------------------------------------------------------
-- 4. Barreira: conta encerrada não lê nem escreve
-- ---------------------------------------------------------------------------
create or replace function public.eu_encerrado()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.contas
     where id = (select auth.uid()) and encerrada_em is not null
  );
$$;
revoke all on function public.eu_encerrado() from public, anon;
grant execute on function public.eu_encerrado() to authenticated, service_role;

-- Por comando (uma vez por INSERT/UPDATE/DELETE): barra o usuário encerrado também dentro das RPCs
-- SECURITY DEFINER, que passam por cima da RLS. Sem usuário (service_role, cascata do expurgo) passa.
create or replace function public.bloquear_conta_encerrada()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and public.eu_encerrado() then
    raise exception 'CONTA_ENCERRADA' using errcode = '42501';
  end if;
  return null;
end;
$$;
revoke all on function public.bloquear_conta_encerrada() from public, anon, authenticated;

do $$
declare
  t text;
begin
  for t in
    select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  loop
    execute format('drop trigger if exists zz_bloquear_conta_encerrada on public.%I', t);
    execute format(
      'create trigger zz_bloquear_conta_encerrada before insert or update or delete on public.%I '
      'for each statement execute function public.bloquear_conta_encerrada()', t);
    execute format('drop policy if exists encerrada_sem_acesso on public.%I', t);
    if t = 'contas' then
      -- A própria linha continua legível: o servidor (proxy, entrar) descobre que a conta foi encerrada.
      execute format(
        'create policy encerrada_sem_acesso on public.%I as restrictive for all to authenticated '
        'using (id = (select auth.uid()) or not (select public.eu_encerrado())) '
        'with check (not (select public.eu_encerrado()))', t);
    else
      execute format(
        'create policy encerrada_sem_acesso on public.%I as restrictive for all to authenticated '
        'using (not (select public.eu_encerrado())) with check (not (select public.eu_encerrado()))', t);
    end if;
  end loop;
end;
$$;

drop policy if exists encerrada_sem_acesso on storage.objects;
create policy encerrada_sem_acesso on storage.objects
  as restrictive for all to authenticated
  using (not (select public.eu_encerrado()))
  with check (not (select public.eu_encerrado()));

-- ---------------------------------------------------------------------------
-- 5. guardar_ate acompanha a situação do cadastro
-- ---------------------------------------------------------------------------
create or replace function public.sincronizar_guarda()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.situacao_cadastro in ('desativado', 'encerrado') then
    update public.contas set guardar_ate = now() + interval '5 years' where id = new.id;
  else
    update public.contas set guardar_ate = null where id = new.id;
  end if;
  return null;
end;
$$;
revoke all on function public.sincronizar_guarda() from public, anon, authenticated;

drop trigger if exists personais_guarda on public.personais;
create trigger personais_guarda
  after update of situacao_cadastro on public.personais
  for each row
  when (old.situacao_cadastro is distinct from new.situacao_cadastro)
  execute function public.sincronizar_guarda();

-- ---------------------------------------------------------------------------
-- 6. Encerrar a própria conta e reativar (admin)
-- ---------------------------------------------------------------------------
create or replace function public.encerrar_minha_conta()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
  v_c public.contas%rowtype;
  v_p public.personais%rowtype;
begin
  if v_id is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  select * into v_c from public.contas where id = v_id for update;
  if not found then
    raise exception 'CONTA_NAO_ENCONTRADA' using errcode = '22023';
  end if;
  select * into v_p from public.personais where id = v_id for update;

  -- Já encerrada: devolve como está (repetir não muda as datas).
  if v_c.encerrada_em is not null then
    return jsonb_build_object('encerrada_em', v_c.encerrada_em, 'guardar_ate', v_c.guardar_ate, 'slug', v_p.slug);
  end if;
  if public.eh_admin() then
    raise exception 'ADMIN_NAO_ENCERRA' using errcode = '42501';
  end if;

  if v_p.id is not null then
    update public.personais
       set situacao_antes_encerramento = v_p.situacao_cadastro,
           motivo_antes_encerramento = v_p.situacao_motivo,
           situacao_cadastro = 'encerrado',
           situacao_motivo = 'Conta encerrada pelo personal.',
           analise_pedida_em = null
     where id = v_id;
  end if;
  -- Por último: depois disto a barreira passa a valer para este usuário.
  update public.contas
     set encerrada_em = now(),
         guardar_ate = now() + interval '5 years'
   where id = v_id
   returning * into v_c;

  return jsonb_build_object('encerrada_em', v_c.encerrada_em, 'guardar_ate', v_c.guardar_ate, 'slug', v_p.slug);
end;
$$;
revoke all on function public.encerrar_minha_conta() from public, anon, authenticated;
grant execute on function public.encerrar_minha_conta() to authenticated;

-- Reativar: só de uma conta encerrada. O cadastro volta à situação de antes do encerramento
-- (sem registro, volta para análise). guardar_ate segue a regra do gatilho da seção 5.
create or replace function public.reativar_conta(p_conta uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.contas%rowtype;
  v_p public.personais%rowtype;
  v_sit text;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  select * into v_c from public.contas where id = p_conta for update;
  if not found then
    raise exception 'CONTA_NAO_ENCONTRADA' using errcode = '22023';
  end if;
  if v_c.encerrada_em is null then
    raise exception 'CONTA_NAO_ENCERRADA' using errcode = '22023';
  end if;

  update public.contas set encerrada_em = null, guardar_ate = null where id = p_conta;

  select * into v_p from public.personais where id = p_conta for update;
  if found then
    v_sit := coalesce(v_p.situacao_antes_encerramento, 'em_analise');
    update public.personais
       set situacao_cadastro = v_sit,
           situacao_motivo = case when v_sit = 'desativado' then v_p.motivo_antes_encerramento end,
           analise_pedida_em = case when v_sit = 'em_analise' then now() end,
           situacao_antes_encerramento = null,
           motivo_antes_encerramento = null
     where id = p_conta;
  end if;
end;
$$;
revoke all on function public.reativar_conta(uuid) from public, anon, authenticated;
grant execute on function public.reativar_conta(uuid) to authenticated;

create or replace function public.admin_guarda_conta(p_conta uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_c public.contas%rowtype;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  select * into v_c from public.contas where id = p_conta;
  if not found then
    return null;
  end if;
  return jsonb_build_object('encerrada_em', v_c.encerrada_em, 'guardar_ate', v_c.guardar_ate);
end;
$$;
revoke all on function public.admin_guarda_conta(uuid) from public, anon, authenticated;
grant execute on function public.admin_guarda_conta(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Recadastro com e-mail ou CPF de conta encerrada
-- ---------------------------------------------------------------------------
create or replace function public.conta_encerrada_por(p_email text, p_cpf text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.contas c
      left join auth.users u on u.id = c.id
     where c.encerrada_em is not null
       and (
         (regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g') <> ''
          and c.cpf = regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'))
         or (btrim(coalesce(p_email, '')) <> '' and lower(u.email) = lower(btrim(p_email)))
       )
  );
$$;
revoke all on function public.conta_encerrada_por(text, text) from public, anon, authenticated;
grant execute on function public.conta_encerrada_por(text, text) to service_role;

-- Igual à 0034, mais a recusa do CPF de conta encerrada (antes do CPF_JA_CADASTRADO).
create or replace function public.registrar_conta(
  p_nome text,
  p_cpf text,
  p_aceite boolean,
  p_personal boolean,
  p_docs jsonb default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
  v_cpf text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_nome text := btrim(coalesce(p_nome, ''));
  v_cpf_atual text;
begin
  if v_id is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if v_nome = '' or length(v_nome) > 120 then
    raise exception 'NOME_INVALIDO' using errcode = '22023';
  end if;
  if not coalesce(p_aceite, false) then
    raise exception 'ACEITE_OBRIGATORIO' using errcode = '22023';
  end if;
  if not public.cpf_valido(v_cpf) then
    raise exception 'CPF_INVALIDO' using errcode = '22023';
  end if;

  select cpf into v_cpf_atual from public.contas where id = v_id;

  if v_cpf_atual is null then
    if exists (select 1 from public.contas where cpf = v_cpf and encerrada_em is not null) then
      raise exception 'CONTA_ENCERRADA' using errcode = '23505';
    end if;
    if exists (select 1 from public.contas where cpf = v_cpf) then
      raise exception 'CPF_JA_CADASTRADO' using errcode = '23505';
    end if;
    begin
      insert into public.contas (id, nome, cpf, aceite_termos_em)
      values (v_id, v_nome, v_cpf, now());
    exception when unique_violation then
      raise exception 'CPF_JA_CADASTRADO' using errcode = '23505';
    end;
  elsif v_cpf_atual <> v_cpf then
    raise exception 'CONTA_JA_CADASTRADA' using errcode = '23505';
  end if;

  -- Mesma transação: se a lista for inválida, nada é criado.
  if p_docs is not null then
    perform public.gravar_aceites(v_id, p_docs);
  end if;

  if coalesce(p_personal, false) then
    insert into public.papeis (conta_id, papel) values (v_id, 'personal')
    on conflict do nothing;
    insert into public.personais (id) values (v_id)
    on conflict do nothing;
  end if;
end;
$$;

revoke execute on function public.registrar_conta(text, text, boolean, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.registrar_conta(text, text, boolean, boolean, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Expurgo (só service_role)
-- ---------------------------------------------------------------------------
-- Contas com a guarda vencida. Devolve também a situação, para o servidor conferir de novo
-- (src/lib/conta/expurgo.ts): ativo nunca é apagado, nem conta de admin.
create or replace function public.expurgo_contas_vencidas()
returns table (id uuid, guardar_ate timestamptz, encerrada_em timestamptz, situacao_cadastro text, admin boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.guardar_ate, c.encerrada_em, p.situacao_cadastro,
         exists (select 1 from public.papeis pa where pa.conta_id = c.id and pa.papel = 'admin')
    from public.contas c
    left join public.personais p on p.id = c.id
   where c.guardar_ate is not null
     and c.guardar_ate <= now()
   order by c.guardar_ate, c.id
   limit 500;
$$;
revoke all on function public.expurgo_contas_vencidas() from public, anon, authenticated;
grant execute on function public.expurgo_contas_vencidas() to service_role;

-- Apaga os alunos arquivados até p_corte (e os vínculos com aulas e séries, que não têm cascade).
-- p_corte precisa ser de 5 anos atrás ou antes: um erro de data no servidor não apaga ninguém cedo.
create or replace function public.expurgar_alunos_arquivados(p_corte timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_apagados integer;
begin
  if p_corte is null or p_corte > now() - interval '5 years' then
    raise exception 'CORTE_INVALIDO' using errcode = '22023';
  end if;
  -- Um comando só: a FK de aula_alunos/series_alunos é conferida no fim (deferrable).
  with alvo as (
    select a.id from public.alunos a
     where a.arquivado and a.arquivado_em is not null and a.arquivado_em <= p_corte
  ), sem_aulas as (
    delete from public.aula_alunos x using alvo where x.aluno_id = alvo.id
  ), sem_series as (
    delete from public.series_alunos x using alvo where x.aluno_id = alvo.id
  ), apagados as (
    delete from public.alunos x using alvo where x.id = alvo.id returning 1
  )
  select count(*) into v_apagados from apagados;
  return v_apagados;
end;
$$;
revoke all on function public.expurgar_alunos_arquivados(timestamptz) from public, anon, authenticated;
grant execute on function public.expurgar_alunos_arquivados(timestamptz) to service_role;
