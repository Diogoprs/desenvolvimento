-- 0001_contas.sql
-- Banco base: contas, papéis, personais e planos, com RLS ligada em todas as tabelas.
--
-- Regras:
-- * Uma conta por pessoa: e-mail único (auth.users) e CPF único, com dígitos verificadores válidos.
-- * O CPF nunca aparece para anônimos: nenhuma policy nem grant para anon em contas/papeis/personais.
-- * A conta só é criada pela RPC registrar_conta (security definer); não há insert direto.
-- * Campos sensíveis de personais (CREF, publicado, despublicado_admin) só mudam pelo admin,
--   pelo servidor (service_role) ou pelas RPCs security definer das próximas tarefas.

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table public.contas (
  id uuid primary key references auth.users (id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 120),
  cpf text not null unique check (cpf ~ '^\d{11}$'),
  aceite_termos_em timestamptz not null,
  criado_em timestamptz not null default now()
);

create table public.papeis (
  conta_id uuid not null references public.contas (id) on delete cascade,
  papel text not null check (papel in ('personal', 'aluno', 'admin')),
  primary key (conta_id, papel)
);

create table public.personais (
  id uuid primary key references public.contas (id) on delete cascade,
  slug text unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  whatsapp text,
  instagram text,
  cep text,
  uf text,
  cidade text,
  bairro text,
  lat double precision,
  lng double precision,
  foto_url text,
  especialidades text[] not null default '{}',
  sobre text,
  como_treino text,
  atendimento text[] not null default '{}'
    check (atendimento <@ array['presencial', 'online', 'academia']::text[]),
  regiao text,
  preco_aula numeric(10, 2) check (preco_aula is null or preco_aula >= 0),
  preco_a_partir boolean not null default false,
  duracao_padrao_min int not null default 60 check (duracao_padrao_min > 0),
  cancelamento_horas int not null default 12 check (cancelamento_horas >= 0),
  cref_numero text,
  cref_uf text,
  cref_status text not null default 'nao_enviado'
    check (cref_status in ('nao_enviado', 'em_analise', 'verificado', 'recusado')),
  cref_motivo text,
  cref_foto_path text,
  publicado boolean not null default false,
  despublicado_admin boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table public.planos (
  id text primary key,
  nome text not null,
  limite int not null check (limite > 0),
  preco numeric(10, 2) not null check (preco >= 0),
  ordem int,
  ativo boolean not null default true
);

insert into public.planos (id, nome, limite, preco, ordem) values
  ('gratis', 'Grátis', 5, 0, 0),
  ('plano1', 'Plano 1', 10, 30, 1),
  ('plano2', 'Plano 2', 20, 40, 2),
  ('plano3', 'Plano 3', 50, 50, 3);

-- ---------------------------------------------------------------------------
-- Funções
-- ---------------------------------------------------------------------------

-- Dígitos verificadores do CPF (mesma regra de src/lib/validacao/cpf.ts).
create function public.cpf_valido(p_cpf text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  c text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  soma int;
  d1 int;
  d2 int;
begin
  if length(c) <> 11 or c = repeat(substr(c, 1, 1), 11) then
    return false;
  end if;

  soma := 0;
  for i in 1..9 loop
    soma := soma + substr(c, i, 1)::int * (11 - i);
  end loop;
  d1 := (soma * 10) % 11;
  if d1 = 10 then d1 := 0; end if;

  soma := 0;
  for i in 1..10 loop
    soma := soma + substr(c, i, 1)::int * (12 - i);
  end loop;
  d2 := (soma * 10) % 11;
  if d2 = 10 then d2 := 0; end if;

  return d1 = substr(c, 10, 1)::int and d2 = substr(c, 11, 1)::int;
end;
$$;

-- Verdadeiro se o usuário logado tem o papel admin.
-- Security definer para poder ser usada nas policies (inclusive a de papeis) sem recursão.
create function public.eh_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.papeis
    where conta_id = (select auth.uid()) and papel = 'admin'
  );
$$;

-- Limite de itens do plano em vigor do personal.
-- Por enquanto devolve o limite do plano grátis; a Task 15 troca o corpo para olhar a assinatura.
-- Security invoker: chamada por gatilhos e RPCs; a privacidade da assinatura
-- fica com a RLS da tabela de assinaturas.
create function public.limite_atual(p_personal uuid)
returns int
language sql
stable
set search_path = ''
as $$
  select limite from public.planos where id = 'gratis';
$$;

-- Cria a conta do usuário logado. Normaliza e valida o CPF também aqui no banco.
-- Idempotente para o mesmo usuário e CPF (o callback e o completar-cadastro podem chamar duas vezes).
create function public.registrar_conta(
  p_nome text,
  p_cpf text,
  p_aceite boolean,
  p_personal boolean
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
    if exists (select 1 from public.contas where cpf = v_cpf) then
      raise exception 'CPF_JA_CADASTRADO' using errcode = '23505';
    end if;
    begin
      insert into public.contas (id, nome, cpf, aceite_termos_em)
      values (v_id, v_nome, v_cpf, now());
    exception when unique_violation then
      -- corrida entre dois cadastros com o mesmo CPF
      raise exception 'CPF_JA_CADASTRADO' using errcode = '23505';
    end;
  elsif v_cpf_atual <> v_cpf then
    raise exception 'CONTA_JA_CADASTRADA' using errcode = '23505';
  end if;

  if coalesce(p_personal, false) then
    insert into public.papeis (conta_id, papel) values (v_id, 'personal')
    on conflict do nothing;
    insert into public.personais (id) values (v_id)
    on conflict do nothing;
  end if;
end;
$$;

-- Gatilho: mantém atualizado_em.
create function public.tocar_atualizado_em()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

-- Gatilho: o próprio personal não muda direto os campos de CREF, publicado e despublicado_admin.
--
-- Como decide quem pode:
-- * A função é SECURITY INVOKER, então current_user é o papel que executa o UPDATE.
-- * Pelo PostgREST, o usuário logado executa como 'authenticated' (ou 'anon'). Nesse caso só passa
--   se eh_admin().
-- * Dentro de uma RPC SECURITY DEFINER (dona: postgres), current_user é o dono da função, então as
--   RPCs das próximas tarefas (publicar_perfil, enviar_cref, admin_*) podem mudar esses campos;
--   cada RPC faz a sua própria checagem.
-- * O servidor com a service_role executa como 'service_role' e também passa.
-- Além dos três campos pedidos, protege cref_numero, cref_uf, cref_foto_path e cref_motivo: o CREF
-- é enviado pela RPC enviar_cref, e mudar o número depois de verificado sem nova análise
-- burlaria a verificação.
create function public.proteger_campos_personal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') or public.eh_admin() then
    return new;
  end if;

  if new.cref_status is distinct from old.cref_status then
    raise exception 'CAMPO_PROTEGIDO:cref_status' using errcode = '42501';
  end if;
  if new.publicado is distinct from old.publicado then
    raise exception 'CAMPO_PROTEGIDO:publicado' using errcode = '42501';
  end if;
  if new.despublicado_admin is distinct from old.despublicado_admin then
    raise exception 'CAMPO_PROTEGIDO:despublicado_admin' using errcode = '42501';
  end if;
  if new.cref_numero is distinct from old.cref_numero
     or new.cref_uf is distinct from old.cref_uf
     or new.cref_foto_path is distinct from old.cref_foto_path
     or new.cref_motivo is distinct from old.cref_motivo then
    raise exception 'CAMPO_PROTEGIDO:cref' using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger personais_proteger_campos
  before update on public.personais
  for each row execute function public.proteger_campos_personal();

create trigger personais_atualizado_em
  before update on public.personais
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------------
-- RLS e policies
-- ---------------------------------------------------------------------------

alter table public.contas enable row level security;
alter table public.papeis enable row level security;
alter table public.personais enable row level security;
alter table public.planos enable row level security;

create policy contas_select on public.contas
  for select to authenticated
  using (id = (select auth.uid()) or (select public.eh_admin()));

create policy contas_update on public.contas
  for update to authenticated
  using (id = (select auth.uid()) or (select public.eh_admin()))
  with check (id = (select auth.uid()) or (select public.eh_admin()));

create policy papeis_select on public.papeis
  for select to authenticated
  using (conta_id = (select auth.uid()) or (select public.eh_admin()));

create policy personais_select on public.personais
  for select to authenticated
  using (id = (select auth.uid()) or (select public.eh_admin()));

create policy personais_update on public.personais
  for update to authenticated
  using (id = (select auth.uid()) or (select public.eh_admin()))
  with check (id = (select auth.uid()) or (select public.eh_admin()));

-- Planos e preços são públicos (página de planos); a escrita fica para as RPCs do admin.
create policy planos_select on public.planos
  for select to anon, authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- Grants (explícitos, sem depender dos privilégios padrão do projeto)
-- ---------------------------------------------------------------------------

revoke all on public.contas, public.papeis, public.personais, public.planos from public, anon, authenticated;
grant all on public.contas, public.papeis, public.personais, public.planos to service_role;

-- contas: o dono lê e muda só o nome.
grant select on public.contas to authenticated;
grant update (nome) on public.contas to authenticated;

grant select on public.papeis to authenticated;

-- personais: todas as colunas editáveis; os campos protegidos ficam a cargo do gatilho.
grant select on public.personais to authenticated;
grant update (
  slug, whatsapp, instagram, cep, uf, cidade, bairro, lat, lng, foto_url, especialidades,
  sobre, como_treino, atendimento, regiao, preco_aula, preco_a_partir, duracao_padrao_min,
  cancelamento_horas, cref_numero, cref_uf, cref_status, cref_motivo, cref_foto_path,
  publicado, despublicado_admin
) on public.personais to authenticated;

grant select on public.planos to anon, authenticated;

revoke execute on function
  public.cpf_valido(text),
  public.eh_admin(),
  public.limite_atual(uuid),
  public.registrar_conta(text, text, boolean, boolean),
  public.tocar_atualizado_em(),
  public.proteger_campos_personal()
from public, anon, authenticated;

grant execute on function public.cpf_valido(text) to anon, authenticated, service_role;
grant execute on function public.eh_admin() to anon, authenticated, service_role;
grant execute on function public.limite_atual(uuid) to anon, authenticated, service_role;
grant execute on function public.registrar_conta(text, text, boolean, boolean) to authenticated;
