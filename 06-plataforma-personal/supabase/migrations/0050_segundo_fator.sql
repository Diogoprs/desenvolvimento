-- 0050_segundo_fator.sql
-- Verificação em duas etapas por e-mail.
--
-- * segundo_fator: uma linha por conta que já ligou a verificação alguma vez (ligado, ligado_em).
--   Sem linha = desligada. Quem lê: o dono e o admin. Quem grava: só o servidor (service_role), depois
--   de conferir o código enviado por e-mail; o admin desliga pela RPC admin_desligar_segundo_fator.
-- * codigos_verificacao: códigos de 6 dígitos guardados só como hash (sha-256 da conta com o código),
--   com validade (10 min), tentativas (até 5) e finalidade ('entrar' ou 'ligar'). Uso único (usado_em).
--   O navegador não lê nem grava (sem policy e sem grant): só o servidor.
-- * sessoes_verificadas: a sessão do Auth (claim session_id do JWT) que já digitou o código. A linha
--   some junto com a sessão (FK para auth.sessions com cascata: sair, sair de todos, troca de senha).
-- * aparelhos_confiaveis: "Confiar neste aparelho por 30 dias". O navegador guarda um token aleatório
--   num cookie httpOnly; aqui fica só o hash. Trocar a senha, "Sair de todos os aparelhos", ligar ou
--   desligar a verificação apagam os aparelhos da conta (feito pelo servidor e pelas RPCs).
-- * verificacao_pendente(): verdadeiro quando a conta logada tem a verificação ligada e a sessão atual
--   ainda não foi verificada. O servidor usa em toda página e ação do painel e do admin (e no proxy).
-- * eh_admin() passa a exigir sessão verificada quando o admin tem a verificação ligada: as RPCs e as
--   policies do admin ficam fechadas até ele digitar o código. Continua STABLE, SECURITY DEFINER e com
--   search_path vazio; o custo extra são duas buscas por chave primária.
-- * historico_personal ganha o tipo 'segundo_fator' (o admin desligou a verificação, com motivo).
-- * Todas as tabelas novas: barreira de conta encerrada (0043) e cascata a partir de contas (o expurgo
--   de 5 anos apaga junto).

-- ---------------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------------
create table if not exists public.segundo_fator (
  conta_id uuid primary key references public.contas (id) on delete cascade,
  ligado boolean not null default false,
  ligado_em timestamptz,
  atualizado_em timestamptz not null default now()
);

create table if not exists public.codigos_verificacao (
  id bigint generated always as identity primary key,
  conta_id uuid not null references public.contas (id) on delete cascade,
  finalidade text not null check (finalidade in ('entrar', 'ligar')),
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  expira_em timestamptz not null,
  tentativas integer not null default 0 check (tentativas >= 0),
  usado_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists codigos_verificacao_conta_idx
  on public.codigos_verificacao (conta_id, finalidade, criado_em desc);

create table if not exists public.sessoes_verificadas (
  session_id uuid primary key references auth.sessions (id) on delete cascade,
  conta_id uuid not null references public.contas (id) on delete cascade,
  verificado_em timestamptz not null default now()
);
create index if not exists sessoes_verificadas_conta_idx on public.sessoes_verificadas (conta_id);

create table if not exists public.aparelhos_confiaveis (
  id bigint generated always as identity primary key,
  conta_id uuid not null references public.contas (id) on delete cascade,
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  expira_em timestamptz not null,
  criado_em timestamptz not null default now()
);
create index if not exists aparelhos_confiaveis_conta_idx on public.aparelhos_confiaveis (conta_id);

-- ---------------------------------------------------------------------------
-- 2. RLS: cada um lê só o que é seu; ninguém grava pelo navegador
-- ---------------------------------------------------------------------------
alter table public.segundo_fator enable row level security;
alter table public.codigos_verificacao enable row level security;
alter table public.sessoes_verificadas enable row level security;
alter table public.aparelhos_confiaveis enable row level security;

drop policy if exists segundo_fator_dono_select on public.segundo_fator;
create policy segundo_fator_dono_select on public.segundo_fator
  for select to authenticated using (conta_id = (select auth.uid()));
drop policy if exists segundo_fator_admin_select on public.segundo_fator;
create policy segundo_fator_admin_select on public.segundo_fator
  for select to authenticated using ((select public.eh_admin()));

drop policy if exists sessoes_verificadas_dono_select on public.sessoes_verificadas;
create policy sessoes_verificadas_dono_select on public.sessoes_verificadas
  for select to authenticated using (conta_id = (select auth.uid()));

drop policy if exists aparelhos_confiaveis_dono_select on public.aparelhos_confiaveis;
create policy aparelhos_confiaveis_dono_select on public.aparelhos_confiaveis
  for select to authenticated using (conta_id = (select auth.uid()));

-- codigos_verificacao: sem policy (nem o dono lê o hash).

revoke all on public.segundo_fator from public, anon, authenticated;
revoke all on public.codigos_verificacao from public, anon, authenticated;
revoke all on public.sessoes_verificadas from public, anon, authenticated;
revoke all on public.aparelhos_confiaveis from public, anon, authenticated;
grant select on public.segundo_fator to authenticated;
grant select on public.sessoes_verificadas to authenticated;
grant select on public.aparelhos_confiaveis to authenticated;
grant all on public.segundo_fator to service_role;
grant all on public.codigos_verificacao to service_role;
grant all on public.sessoes_verificadas to service_role;
grant all on public.aparelhos_confiaveis to service_role;

-- Barreira de conta encerrada (0043): mesma policy restritiva e mesmo gatilho das outras tabelas.
do $$
declare
  t text;
begin
  foreach t in array array['segundo_fator', 'codigos_verificacao', 'sessoes_verificadas', 'aparelhos_confiaveis']
  loop
    execute format('drop policy if exists encerrada_sem_acesso on public.%I', t);
    execute format(
      'create policy encerrada_sem_acesso on public.%I as restrictive for all to authenticated '
      'using (not (select public.eu_encerrado())) with check (not (select public.eu_encerrado()))', t);
    execute format('drop trigger if exists zz_bloquear_conta_encerrada on public.%I', t);
    execute format(
      'create trigger zz_bloquear_conta_encerrada before insert or update or delete on public.%I '
      'for each statement execute function public.bloquear_conta_encerrada()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Checagem da sessão
-- ---------------------------------------------------------------------------
-- Verdadeiro quando a conta logada tem a verificação ligada e esta sessão (session_id do JWT, assinado
-- pelo Auth) ainda não digitou o código. Sem login: falso (nada a verificar).
create or replace function public.verificacao_pendente()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
           select 1 from public.segundo_fator f
            where f.conta_id = (select auth.uid()) and f.ligado
         )
     and not exists (
           select 1 from public.sessoes_verificadas s
            where s.session_id = nullif((select auth.jwt() ->> 'session_id'), '')::uuid
              and s.conta_id = (select auth.uid())
         );
$$;
revoke all on function public.verificacao_pendente() from public, anon;
grant execute on function public.verificacao_pendente() to authenticated, service_role;

-- Admin = papel admin E (verificação desligada OU sessão verificada). Corpo em linha (sem chamar
-- verificacao_pendente) para ficar barato: é usada por muitas RPCs e policies.
create or replace function public.eh_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
           select 1 from public.papeis
            where conta_id = (select auth.uid()) and papel = 'admin'
         )
     and (
           not exists (
             select 1 from public.segundo_fator f
              where f.conta_id = (select auth.uid()) and f.ligado
           )
           or exists (
             select 1 from public.sessoes_verificadas s
              where s.session_id = nullif((select auth.jwt() ->> 'session_id'), '')::uuid
                and s.conta_id = (select auth.uid())
           )
         );
$$;
grant execute on function public.eh_admin() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Admin desliga a verificação (quem perdeu o acesso ao e-mail), com registro
-- ---------------------------------------------------------------------------
alter table public.historico_personal drop constraint if exists historico_personal_tipo_check;
alter table public.historico_personal add constraint historico_personal_tipo_check
  check (tipo in ('situacao', 'cref', 'segundo_fator'));

create or replace function public.admin_desligar_segundo_fator(p_conta uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if v_motivo is null or length(v_motivo) > 500 then
    raise exception 'MOTIVO_INVALIDO' using errcode = '22023';
  end if;
  update public.segundo_fator
     set ligado = false, ligado_em = null, atualizado_em = now()
   where conta_id = p_conta and ligado;
  if not found then
    raise exception 'SEGUNDO_FATOR_DESLIGADO' using errcode = '22023';
  end if;
  delete from public.aparelhos_confiaveis where conta_id = p_conta;
  delete from public.codigos_verificacao where conta_id = p_conta;
  -- O histórico é da ficha do personal; conta sem cadastro de personal (outro admin) fica sem linha.
  if exists (select 1 from public.personais where id = p_conta) then
    insert into public.historico_personal (personal_id, tipo, de, para, motivo, por)
    values (p_conta, 'segundo_fator', 'ligado', 'desligado', v_motivo, auth.uid());
  end if;
end;
$$;
revoke all on function public.admin_desligar_segundo_fator(uuid, text) from public, anon;
grant execute on function public.admin_desligar_segundo_fator(uuid, text) to authenticated;
