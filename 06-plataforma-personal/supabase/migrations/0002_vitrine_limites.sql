-- 0002_vitrine_limites.sql
-- Itens da vitrine do personal (fotos, tipos de treino, treinos, academias) e alunos,
-- com o limite do plano garantido no banco.
--
-- Regras:
-- * Cada item tem o seu limite separado, igual ao limite do plano (limite_atual).
--   Em alunos só contam os ativos (arquivado = false); rascunhos de treino contam.
-- * O limite é checado por gatilho BEFORE INSERT (e ao desarquivar um aluno), com trava
--   pg_advisory_xact_lock por (personal, item) para que inserções simultâneas não passem juntas.
-- * Acima do limite, os itens não são apagados: as views *_status
--   marcam como liberado só os mais antigos (ordem criado_em, id) até o limite.
-- * RLS: o dono faz tudo nas suas linhas; o admin só lê. Anônimos não têm acesso
--   (os dados dos alunos nunca aparecem para anônimos; a vitrine pública vem numa próxima tarefa).
--
-- Exceção ao limite (admin / servidor):
-- * O gatilho ignora o limite SOMENTE quando quem executa é a service_role (current_user,
--   que o gatilho SECURITY INVOKER enxerga como o papel da requisição) E ela pede explicitamente:
--     - pelo PostgREST: cabeçalho HTTP `x-ignorar-limite: on` (lido de request.headers);
--     - por SQL: `set local app.ignorar_limite = 'on'` (com `set local role service_role`).
-- * anon/authenticated podem mandar o cabeçalho ou mudar o GUC, mas não viram service_role,
--   então o pedido é ignorado. Dentro de funções SECURITY DEFINER o current_user é o dono da
--   função (postgres), então também não passa: só a service_role, de propósito.
-- * Sem o pedido explícito, a própria service_role respeita o limite (o código do servidor que
--   age em nome do personal não fura o limite por acidente).

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table public.fotos (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personais (id) on delete cascade,
  storage_path text not null check (length(btrim(storage_path)) > 0),
  legenda text,
  ordem int not null default 0,
  criado_em timestamptz not null default now()
);

create table public.tipos_treino (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personais (id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 120),
  descricao text,
  duracao_min int check (duracao_min is null or duracao_min > 0),
  preco numeric(10, 2) check (preco is null or preco >= 0),
  criado_em timestamptz not null default now()
);

-- dias = [{nome: 'Treino A', exercicios: [{nome, series, repeticoes, tempo, descanso, obs}]}]
create table public.treinos (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personais (id) on delete cascade,
  titulo text not null check (length(btrim(titulo)) between 1 and 160),
  objetivo text,
  nivel text check (nivel in ('iniciante', 'intermediario', 'avancado')),
  descricao text,
  dias jsonb not null default '[]' check (jsonb_typeof(dias) = 'array'),
  rascunho boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table public.academias (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personais (id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 160),
  endereco text,
  cep text,
  criado_em timestamptz not null default now()
);

-- conta_id liga o aluno a uma conta da plataforma (Parte 2).
create table public.alunos (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personais (id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 120),
  whatsapp text,
  obs text,
  arquivado boolean not null default false,
  conta_id uuid references public.contas (id) on delete set null,
  criado_em timestamptz not null default now()
);

create index fotos_personal_idx on public.fotos (personal_id, criado_em, id);
create index tipos_treino_personal_idx on public.tipos_treino (personal_id, criado_em, id);
create index treinos_personal_idx on public.treinos (personal_id, criado_em, id);
create index academias_personal_idx on public.academias (personal_id, criado_em, id);
create index alunos_personal_idx on public.alunos (personal_id, criado_em, id);
create index alunos_conta_idx on public.alunos (conta_id);

-- ---------------------------------------------------------------------------
-- Funções
-- ---------------------------------------------------------------------------

-- Quantos itens do tipo p_item o personal tem (em alunos, só os ativos).
-- Security invoker: conta com a RLS de quem chama. Quem pode inserir (o dono ou a service_role)
-- enxerga todas as linhas do personal, então a contagem do gatilho é exata.
create function public.contar_itens(p_personal uuid, p_item text)
returns int
language plpgsql
stable
set search_path = ''
as $$
declare
  v int;
begin
  case p_item
    when 'fotos' then
      select count(*) into v from public.fotos where personal_id = p_personal;
    when 'tipos_treino' then
      select count(*) into v from public.tipos_treino where personal_id = p_personal;
    when 'treinos' then
      select count(*) into v from public.treinos where personal_id = p_personal;
    when 'academias' then
      select count(*) into v from public.academias where personal_id = p_personal;
    when 'alunos' then
      select count(*) into v from public.alunos where personal_id = p_personal and not arquivado;
    else
      raise exception 'ITEM_INVALIDO:%', p_item using errcode = '22023';
  end case;
  return v;
end;
$$;

-- Gatilho de limite. TG_ARGV[0] = nome do item.
-- Volatile (padrão) de propósito: a contagem enxerga as linhas inseridas antes no mesmo comando
-- (inserção em lote) e, sob READ COMMITTED, as confirmadas por quem segurava a trava.
create function public.verificar_limite()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_item text := tg_argv[0];
  v_limite int;
  v_headers text;
begin
  -- Aluno inserido já arquivado não ocupa vaga.
  -- (ifs aninhados: new.arquivado só existe em alunos)
  if v_item = 'alunos' then
    if new.arquivado then
      return new;
    end if;
  end if;

  -- Exceção do admin/servidor: só a service_role, e só com pedido explícito (ver cabeçalho).
  if current_user = 'service_role' then
    v_headers := nullif(current_setting('request.headers', true), '');
    if coalesce(current_setting('app.ignorar_limite', true), '') = 'on'
       or coalesce(v_headers::json ->> 'x-ignorar-limite', '') = 'on' then
      return new;
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext(new.personal_id::text || v_item));

  v_limite := public.limite_atual(new.personal_id);
  if public.contar_itens(new.personal_id, v_item) >= v_limite then
    raise exception 'LIMITE_PLANO:%', v_item
      using errcode = 'P0001',
            detail = format('O plano atual permite %s %s.', v_limite, v_item);
  end if;

  return new;
end;
$$;

-- Verdadeiro se o item está dentro do limite do plano: a posição dele entre os itens do personal
-- (ordem criado_em, id; em alunos só os ativos) é <= limite_atual. Aluno arquivado é falso.
-- Security invoker: usada pelas views *_status com a RLS de quem lê (o dono vê todas as suas linhas).
create function public.item_liberado(p_personal uuid, p_item text, p_criado timestamptz, p_id uuid)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_pos int;
begin
  case p_item
    when 'fotos' then
      select count(*) into v_pos from public.fotos
      where personal_id = p_personal and (criado_em, id) <= (p_criado, p_id);
    when 'tipos_treino' then
      select count(*) into v_pos from public.tipos_treino
      where personal_id = p_personal and (criado_em, id) <= (p_criado, p_id);
    when 'treinos' then
      select count(*) into v_pos from public.treinos
      where personal_id = p_personal and (criado_em, id) <= (p_criado, p_id);
    when 'academias' then
      select count(*) into v_pos from public.academias
      where personal_id = p_personal and (criado_em, id) <= (p_criado, p_id);
    when 'alunos' then
      if not exists (
        select 1 from public.alunos where id = p_id and personal_id = p_personal and not arquivado
      ) then
        return false;
      end if;
      select count(*) into v_pos from public.alunos
      where personal_id = p_personal and not arquivado and (criado_em, id) <= (p_criado, p_id);
    else
      raise exception 'ITEM_INVALIDO:%', p_item using errcode = '22023';
  end case;
  return v_pos <= public.limite_atual(p_personal);
end;
$$;

-- Contadores do painel do personal logado: usado x limite de cada item.
create function public.meus_limites()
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
  v_limite := public.limite_atual(v_id);
  return query
    select i.nome, public.contar_itens(v_id, i.nome), v_limite
    from unnest(array['fotos', 'alunos', 'tipos_treino', 'treinos', 'academias']) with ordinality
      as i(nome, n)
    order by i.n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Gatilhos
-- ---------------------------------------------------------------------------

create trigger fotos_limite
  before insert on public.fotos
  for each row execute function public.verificar_limite('fotos');

create trigger tipos_treino_limite
  before insert on public.tipos_treino
  for each row execute function public.verificar_limite('tipos_treino');

create trigger treinos_limite
  before insert on public.treinos
  for each row execute function public.verificar_limite('treinos');

create trigger academias_limite
  before insert on public.academias
  for each row execute function public.verificar_limite('academias');

create trigger alunos_limite
  before insert on public.alunos
  for each row execute function public.verificar_limite('alunos');

-- Desarquivar um aluno ocupa uma vaga de novo.
create trigger alunos_limite_desarquivar
  before update of arquivado on public.alunos
  for each row
  when (old.arquivado and not new.arquivado)
  execute function public.verificar_limite('alunos');

create trigger treinos_atualizado_em
  before update on public.treinos
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------------
-- RLS e policies (o dono faz tudo; o admin só lê)
-- ---------------------------------------------------------------------------

alter table public.fotos enable row level security;
alter table public.tipos_treino enable row level security;
alter table public.treinos enable row level security;
alter table public.academias enable row level security;
alter table public.alunos enable row level security;

create policy fotos_dono on public.fotos
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (personal_id = (select auth.uid()));
create policy fotos_admin_select on public.fotos
  for select to authenticated
  using ((select public.eh_admin()));

create policy tipos_treino_dono on public.tipos_treino
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (personal_id = (select auth.uid()));
create policy tipos_treino_admin_select on public.tipos_treino
  for select to authenticated
  using ((select public.eh_admin()));

create policy treinos_dono on public.treinos
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (personal_id = (select auth.uid()));
create policy treinos_admin_select on public.treinos
  for select to authenticated
  using ((select public.eh_admin()));

create policy academias_dono on public.academias
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (personal_id = (select auth.uid()));
create policy academias_admin_select on public.academias
  for select to authenticated
  using ((select public.eh_admin()));

create policy alunos_dono on public.alunos
  for all to authenticated
  using (personal_id = (select auth.uid()))
  with check (personal_id = (select auth.uid()));
create policy alunos_admin_select on public.alunos
  for select to authenticated
  using ((select public.eh_admin()));

-- ---------------------------------------------------------------------------
-- Views de status (marcam o que está bloqueado pelo plano)
-- ---------------------------------------------------------------------------

create view public.fotos_status with (security_invoker = true) as
  select t.*, public.item_liberado(t.personal_id, 'fotos', t.criado_em, t.id) as liberado
  from public.fotos t;

create view public.tipos_treino_status with (security_invoker = true) as
  select t.*, public.item_liberado(t.personal_id, 'tipos_treino', t.criado_em, t.id) as liberado
  from public.tipos_treino t;

create view public.treinos_status with (security_invoker = true) as
  select t.*, public.item_liberado(t.personal_id, 'treinos', t.criado_em, t.id) as liberado
  from public.treinos t;

create view public.academias_status with (security_invoker = true) as
  select t.*, public.item_liberado(t.personal_id, 'academias', t.criado_em, t.id) as liberado
  from public.academias t;

create view public.alunos_status with (security_invoker = true) as
  select t.*, public.item_liberado(t.personal_id, 'alunos', t.criado_em, t.id) as liberado
  from public.alunos t;

-- ---------------------------------------------------------------------------
-- Grants (explícitos)
-- ---------------------------------------------------------------------------

revoke all on
  public.fotos, public.tipos_treino, public.treinos, public.academias, public.alunos,
  public.fotos_status, public.tipos_treino_status, public.treinos_status,
  public.academias_status, public.alunos_status
from public, anon, authenticated;

grant all on
  public.fotos, public.tipos_treino, public.treinos, public.academias, public.alunos
to service_role;
grant select on
  public.fotos_status, public.tipos_treino_status, public.treinos_status,
  public.academias_status, public.alunos_status
to authenticated, service_role;

-- O personal não escolhe id nem criado_em (a ordem de criação decide o que fica liberado)
-- e não muda o personal_id depois de criado. conta_id fica para a Parte 2.
grant select, delete on
  public.fotos, public.tipos_treino, public.treinos, public.academias, public.alunos
to authenticated;

grant insert (personal_id, storage_path, legenda, ordem) on public.fotos to authenticated;
grant update (storage_path, legenda, ordem) on public.fotos to authenticated;

grant insert (personal_id, nome, descricao, duracao_min, preco) on public.tipos_treino to authenticated;
grant update (nome, descricao, duracao_min, preco) on public.tipos_treino to authenticated;

grant insert (personal_id, titulo, objetivo, nivel, descricao, dias, rascunho)
  on public.treinos to authenticated;
grant update (titulo, objetivo, nivel, descricao, dias, rascunho) on public.treinos to authenticated;

grant insert (personal_id, nome, endereco, cep) on public.academias to authenticated;
grant update (nome, endereco, cep) on public.academias to authenticated;

grant insert (personal_id, nome, whatsapp, obs, arquivado) on public.alunos to authenticated;
grant update (nome, whatsapp, obs, arquivado) on public.alunos to authenticated;

revoke execute on function
  public.contar_itens(uuid, text),
  public.verificar_limite(),
  public.item_liberado(uuid, text, timestamptz, uuid),
  public.meus_limites()
from public, anon, authenticated;

-- contar_itens e item_liberado são security invoker (a RLS limita o que cada um conta);
-- authenticated precisa executar contar_itens porque o gatilho roda com o papel de quem insere.
grant execute on function public.contar_itens(uuid, text) to authenticated, service_role;
grant execute on function public.item_liberado(uuid, text, timestamptz, uuid) to authenticated, service_role;
grant execute on function public.meus_limites() to authenticated, service_role;
