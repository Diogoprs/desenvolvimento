-- =====================================================================
-- Sistema de Entregas Água & Gás — criação do banco no Supabase
-- Como usar: Supabase → SQL Editor → New query → colar TUDO → Run.
-- Pode ser rodado mais de uma vez sem estragar nada.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Pessoas com acesso (proprietário e funcionários)
--    O login (e-mail/senha) é criado no painel: Authentication → Users.
-- ---------------------------------------------------------------------
create table if not exists public.perfis (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  nome      text not null,
  tipo      text not null check (tipo in ('proprietario', 'funcionario')),
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2) Configurações do sistema (uma linha só: id = 'principal')
-- ---------------------------------------------------------------------
create table if not exists public.configuracoes (
  id             text primary key default 'principal' check (id = 'principal'),
  dados          jsonb not null default '{}'::jsonb,
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid default auth.uid()
);

-- ---------------------------------------------------------------------
-- 3) Tabelas de dados. Cada registro do sistema fica em "dados" (jsonb).
--    Nada é apagado de verdade: excluir marca "excluido = true",
--    para os outros aparelhos ficarem sabendo.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['clientes','compras','custos','agendamentos','lembretes','inventarios','notas','fiado','produtos','produtos_mov'] loop
    execute format($f$
      create table if not exists public.%1$I (
        id             text primary key,
        dados          jsonb not null default '{}'::jsonb,
        excluido       boolean not null default false,
        atualizado_em  timestamptz not null default now(),
        atualizado_por uuid default auth.uid()
      )$f$, t);
    execute format('create index if not exists %1$I on public.%2$I (atualizado_em)', t || '_atualizado_em_idx', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 4) Funções de permissão
-- ---------------------------------------------------------------------
-- tipo da pessoa logada: 'proprietario', 'funcionario' ou null (sem acesso)
create or replace function public.meu_tipo() returns text
language sql stable security definer set search_path = public as $$
  select tipo from public.perfis where user_id = auth.uid() and ativo
$$;

create or replace function public.tem_acesso() returns boolean
language sql stable security definer set search_path = public as $$
  select public.meu_tipo() is not null
$$;

-- a pessoa logada pode usar esta tela? (o proprietário sempre pode;
-- o funcionário segue o que o proprietário marcou em Configurações)
create or replace function public.pode(tela text) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.meu_tipo()
    when 'proprietario' then true
    when 'funcionario' then coalesce(
      (select dados -> 'perfis' -> 'funcionario' -> 'perms' ->> tela
         from public.configuracoes where id = 'principal'), 'true') <> 'false'
    else false
  end
$$;

-- ---------------------------------------------------------------------
-- 5) Gatilhos: data/autor da alteração e proteção de exclusão
-- ---------------------------------------------------------------------
create or replace function public.carimbar() returns trigger
language plpgsql as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  return new;
end $$;

create or replace function public.proteger_exclusao() returns trigger
language plpgsql as $$
begin
  if new.excluido and not old.excluido and not public.pode('excluir') then
    raise exception 'Seu perfil não tem permissão para excluir registros.';
  end if;
  return new;
end $$;

-- funcionário só altera os Ajustes (se liberado); dados do estabelecimento e acessos são do proprietário
create or replace function public.proteger_configuracoes() returns trigger
language plpgsql as $$
begin
  if public.meu_tipo() = 'proprietario' then return new; end if;
  if not public.pode('config') then
    raise exception 'Seu perfil não pode alterar os Ajustes.';
  end if;
  if (new.dados -> 'perfis')  is distinct from (old.dados -> 'perfis')
  or (new.dados -> 'empresa') is distinct from (old.dados -> 'empresa')
  or (new.dados -> 'negocio') is distinct from (old.dados -> 'negocio') then
    raise exception 'Só o proprietário altera as Configurações.';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['clientes','compras','custos','agendamentos','lembretes','inventarios','notas','fiado','produtos','produtos_mov','configuracoes'] loop
    execute format('drop trigger if exists carimbar on public.%I', t);
    execute format('create trigger carimbar before insert or update on public.%I for each row execute function public.carimbar()', t);
  end loop;
  foreach t in array array['clientes','compras','custos','agendamentos','lembretes','inventarios','notas','fiado','produtos','produtos_mov'] loop
    execute format('drop trigger if exists proteger_exclusao on public.%I', t);
    execute format('create trigger proteger_exclusao before update on public.%I for each row execute function public.proteger_exclusao()', t);
  end loop;
end $$;

drop trigger if exists proteger_configuracoes on public.configuracoes;
create trigger proteger_configuracoes before update on public.configuracoes
  for each row execute function public.proteger_configuracoes();

-- ---------------------------------------------------------------------
-- 6) Segurança por linha (RLS): sem login liberado, ninguém lê nem grava nada
-- ---------------------------------------------------------------------
alter table public.perfis        enable row level security;
alter table public.configuracoes enable row level security;

do $$
declare t text; leitura text;
begin
  foreach t in array array['clientes','compras','custos','agendamentos','lembretes','inventarios','notas','fiado','produtos','produtos_mov'] loop
    execute format('alter table public.%I enable row level security', t);
    -- quem pode LER cada tabela
    leitura := case t
      when 'custos' then 'public.pode(''faturamento'')'                          -- custo/lucro: só com Faturamento liberado
      when 'notas'  then 'public.pode(''estoque'') or public.pode(''faturamento'')' -- notas trazem preço pago
      else 'public.tem_acesso()'
    end;
    execute format('drop policy if exists ler on public.%I', t);
    execute format('create policy ler on public.%I for select to authenticated using (%s)', t, leitura);
    execute format('drop policy if exists incluir on public.%I', t);
    execute format('create policy incluir on public.%I for insert to authenticated with check (public.tem_acesso())', t);
    execute format('drop policy if exists alterar on public.%I', t);
    execute format('create policy alterar on public.%I for update to authenticated using (%s) with check (public.tem_acesso())', t, leitura);
    -- sem política de DELETE: ninguém apaga de verdade (usa "excluido")
  end loop;
end $$;

drop policy if exists ler on public.configuracoes;
create policy ler on public.configuracoes for select to authenticated using (public.tem_acesso());
drop policy if exists incluir on public.configuracoes;
create policy incluir on public.configuracoes for insert to authenticated with check (public.meu_tipo() = 'proprietario');
drop policy if exists alterar on public.configuracoes;
create policy alterar on public.configuracoes for update to authenticated using (public.tem_acesso()) with check (public.tem_acesso());

-- perfis: cada um vê o seu; o proprietário vê todos. Alterações só pelas funções abaixo.
drop policy if exists ler on public.perfis;
create policy ler on public.perfis for select to authenticated
  using (user_id = auth.uid() or public.meu_tipo() = 'proprietario');

-- ---------------------------------------------------------------------
-- 7) Funções de cadastro de pessoas (chamadas pelo sistema)
-- ---------------------------------------------------------------------
-- Primeiro acesso: a PRIMEIRA pessoa a entrar, quando ainda não existe proprietário, vira proprietária.
create or replace function public.primeiro_acesso(p_nome text) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'Faça login primeiro.'; end if;
  t := public.meu_tipo();
  if t is not null then return t; end if;
  if not exists (select 1 from public.perfis where tipo = 'proprietario') then
    insert into public.perfis (user_id, nome, tipo) values (auth.uid(), coalesce(nullif(trim(p_nome), ''), 'Proprietário'), 'proprietario')
      on conflict (user_id) do update set tipo = 'proprietario', ativo = true;
    return 'proprietario';
  end if;
  return null; -- já existe proprietário: precisa ser liberado por ele
end $$;

-- Proprietário libera uma pessoa (o login dela precisa ter sido criado no painel antes)
create or replace function public.liberar_pessoa(p_email text, p_nome text, p_tipo text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if public.meu_tipo() is distinct from 'proprietario' then raise exception 'Só o proprietário libera acessos.'; end if;
  if p_tipo not in ('proprietario', 'funcionario') then raise exception 'Tipo inválido.'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then
    raise exception 'Não existe login com o e-mail %. Crie primeiro no painel do Supabase (Authentication → Users → Add user).', p_email;
  end if;
  if uid = auth.uid() and p_tipo <> 'proprietario' then
    raise exception 'Você não pode tirar o seu próprio acesso de proprietário.';
  end if;
  insert into public.perfis (user_id, nome, tipo, ativo) values (uid, trim(p_nome), p_tipo, true)
    on conflict (user_id) do update set nome = excluded.nome, tipo = excluded.tipo, ativo = true;
end $$;

-- Proprietário bloqueia/desbloqueia uma pessoa (não pode bloquear a si mesmo)
create or replace function public.definir_ativo(p_user uuid, p_ativo boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.meu_tipo() is distinct from 'proprietario' then raise exception 'Só o proprietário altera acessos.'; end if;
  if p_user = auth.uid() then raise exception 'Você não pode bloquear o seu próprio acesso.'; end if;
  update public.perfis set ativo = p_ativo where user_id = p_user;
end $$;

-- Lista de pessoas com o e-mail (só para o proprietário)
create or replace function public.listar_pessoas()
returns table (user_id uuid, email text, nome text, tipo text, ativo boolean)
language sql stable security definer set search_path = public, auth as $$
  select p.user_id, u.email::text, p.nome, p.tipo, p.ativo
    from public.perfis p join auth.users u on u.id = p.user_id
   where public.meu_tipo() = 'proprietario'
   order by p.tipo desc, p.nome
$$;

revoke all on function public.primeiro_acesso(text), public.liberar_pessoa(text, text, text),
  public.definir_ativo(uuid, boolean), public.listar_pessoas() from public, anon;
grant execute on function public.primeiro_acesso(text), public.liberar_pessoa(text, text, text),
  public.definir_ativo(uuid, boolean), public.listar_pessoas() to authenticated;

-- ---------------------------------------------------------------------
-- 8) Tempo real: avisa os outros aparelhos quando algo muda
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['clientes','compras','custos','agendamentos','lembretes','inventarios','notas','fiado','produtos','produtos_mov','configuracoes'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 9) Relatório pronto (opcional): vendas por dia, para consultar no painel
-- ---------------------------------------------------------------------
create or replace view public.vendas_por_dia with (security_invoker = true) as
select (c.dados ->> 'data')::date                    as dia,
       c.dados ->> 'produto'                         as produto,
       sum(coalesce((c.dados ->> 'qtd')::numeric, 1)) as quantidade,
       sum(coalesce((c.dados ->> 'valor')::numeric, 0)) as valor_vendido
  from public.compras c
 where not c.excluido
 group by 1, 2;

-- ---------------------------------------------------------------------
-- 10) Página pública "Faça seu pedido" (link /pedido)
--     Quem abre a página NÃO tem login e NÃO lê nenhuma tabela.
--     Só pode chamar estas duas funções, que validam tudo aqui no servidor.
-- ---------------------------------------------------------------------
-- número inteiro seguro (texto inválido vira o valor padrão)
create or replace function public.int_seguro(t text, padrao int) returns int
language sql immutable as $$
  select case when t ~ '^\s*-?\d{1,6}\s*$' then t::int else padrao end
$$;

-- dados públicos para montar a página: nome, horários, dias de entrega, preços e produtos com estoque
create or replace function public.pedido_info() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c jsonb; prods jsonb; agora timestamp := now() at time zone 'America/Sao_Paulo';
begin
  select dados into c from public.configuracoes where id = 'principal';
  if c is null then return jsonb_build_object('ativo', false); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.dados->>'nome', 'descricao', coalesce(p.dados->>'descricao', ''),
           'preco', coalesce((p.dados->>'preco')::numeric, 0)) order by p.dados->>'nome'), '[]'::jsonb)
    into prods
    from public.produtos p
   where not p.excluido
     and coalesce(p.dados->>'ativo', 'true') <> 'false'
     and coalesce((select sum(case m.dados->>'tipo' when 'venda' then -(m.dados->>'qtd')::numeric else (m.dados->>'qtd')::numeric end)
                     from public.produtos_mov m where not m.excluido and m.dados->>'produtoId' = p.id), 0) > 0;
  return jsonb_build_object(
    'ativo',        coalesce(c->'pedidosSite'->>'ativo', 'true') <> 'false',
    'negocio',      coalesce(c->>'negocio', ''),
    'slogan',       coalesce(c->>'slogan', ''),
    'icone',        c->'empresa'->>'icone',
    'cor',          c->'empresa'->>'cor',
    'logo',         c->'empresa'->>'logo',
    'whats',        c->'empresa'->>'whats',
    'precoAgua',    coalesce((c->'empresa'->>'precoAgua')::numeric, 0),
    'precoGas',     coalesce((c->'empresa'->>'precoGas')::numeric, 0),
    'horarios',     coalesce(c->'horarios', '[]'::jsonb),
    'dias',         coalesce(c->'empresa'->'dias', '[0,1,2,3,4,5,6]'::jsonb),
    'antecedencia', public.int_seguro(c->'pedidosSite'->>'antecedencia', 60),
    'diasFrente',   public.int_seguro(c->'pedidosSite'->>'diasFrente', 7),
    'hoje',         to_char(agora::date, 'YYYY-MM-DD'),
    'agoraMin',     extract(hour from agora)::int * 60 + extract(minute from agora)::int,
    'produtos',     prods);
end $$;

-- cria o pedido: reaproveita o cliente pelo telefone (ou cadastra) e cria um agendamento "pelo site" aguardando aceite
create or replace function public.criar_pedido(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  c jsonb; agora timestamp := now() at time zone 'America/Sao_Paulo'; hoje_sp date := (now() at time zone 'America/Sao_Paulo')::date;
  tel text; v_nome text; ender text; pessoas int; dt date; hr text; qa int; qg int; q int; pid text; x jsonb;
  extras jsonb := '[]'::jsonb; total int; dias jsonb; ant int; frente int; pag text; v_obs text; cli_id text; ag_id text;
begin
  if coalesce(p->>'site_hp', '') <> '' then raise exception 'Pedido inválido.'; end if; -- campo invisível: só robôs preenchem
  select dados into c from public.configuracoes where id = 'principal';
  if c is null or coalesce(c->'pedidosSite'->>'ativo', 'true') = 'false' then
    raise exception 'No momento não estamos recebendo pedidos pelo site.';
  end if;

  -- dados do cliente
  tel := regexp_replace(coalesce(p->>'telefone', ''), '\D', '', 'g');
  if tel like '55%' and length(tel) in (12, 13) then tel := substr(tel, 3); end if;
  if length(tel) not in (10, 11) then raise exception 'Informe o telefone com DDD.'; end if;
  v_nome := left(btrim(coalesce(p->>'nome', '')), 80);
  if length(v_nome) < 2 then raise exception 'Informe o seu nome.'; end if;
  ender := left(btrim(coalesce(p->>'endereco', '')), 200);
  if length(ender) < 5 then raise exception 'Informe o endereço de entrega.'; end if;
  pessoas := least(greatest(public.int_seguro(p->>'pessoas', 1), 1), 30);

  -- produtos
  qa := least(greatest(public.int_seguro(p->'itens'->>'agua', 0), 0), 20);
  qg := least(greatest(public.int_seguro(p->'itens'->>'gas', 0), 0), 20);
  for x in select value from jsonb_array_elements(case when jsonb_typeof(p->'extras') = 'array' then p->'extras' else '[]'::jsonb end) loop
    pid := x->>'produtoId'; q := least(greatest(public.int_seguro(x->>'qtd', 0), 0), 20);
    if q > 0 then
      if not exists (select 1 from public.produtos where id = pid and not excluido and coalesce(dados->>'ativo', 'true') <> 'false') then
        raise exception 'Um dos produtos escolhidos não está mais disponível. Atualize a página.';
      end if;
      extras := extras || jsonb_build_array(jsonb_build_object('produtoId', pid, 'qtd', q));
    end if;
  end loop;
  total := qa + qg + coalesce((select sum((e->>'qtd')::int) from jsonb_array_elements(extras) e), 0);
  if total = 0 then raise exception 'Escolha pelo menos um produto.'; end if;

  -- dia e horário: só dentro do atendimento cadastrado
  begin dt := (p->>'data')::date; exception when others then raise exception 'Escolha o dia da entrega.'; end;
  hr := coalesce(p->>'hora', '');
  frente := public.int_seguro(c->'pedidosSite'->>'diasFrente', 7);
  ant := public.int_seguro(c->'pedidosSite'->>'antecedencia', 60);
  if dt < hoje_sp or dt > hoje_sp + frente then raise exception 'Escolha um dia entre hoje e os próximos % dias.', frente; end if;
  if not (coalesce(c->'horarios', '[]'::jsonb) ? hr) then raise exception 'Esse horário não está disponível. Escolha outro.'; end if;
  dias := coalesce(c->'empresa'->'dias', '[0,1,2,3,4,5,6]'::jsonb);
  if jsonb_array_length(dias) > 0 and not (dias @> to_jsonb(extract(dow from dt)::int)) then
    raise exception 'Não fazemos entregas nesse dia. Escolha outro.';
  end if;
  if dt = hoje_sp and (split_part(hr, ':', 1)::int * 60 + split_part(hr, ':', 2)::int) < (extract(hour from agora)::int * 60 + extract(minute from agora)::int + ant) then
    raise exception 'Esse horário de hoje não está mais disponível. Escolha outro.';
  end if;

  -- limites contra abuso
  if (select count(*) from public.agendamentos where dados->>'origem' = 'site' and atualizado_em > now() - interval '1 minute') >= 20 then
    raise exception 'Muitos pedidos neste momento. Tente de novo em instantes.';
  end if;
  if (select count(*) from public.agendamentos where dados->>'origem' = 'site' and dados->>'status' = 'agendado'
        and dados->>'conf' = 'pendente' and dados->'pedido'->>'telefone' = tel) >= 3 then
    raise exception 'Você já tem pedidos aguardando confirmação. Aguarde o nosso contato pelo WhatsApp.';
  end if;

  pag := case p->>'pagamento' when 'pix' then 'pix' when 'cartao' then 'cartao' else 'dinheiro' end;
  v_obs := left(btrim(coalesce(p->>'obs', '')), 200);

  -- cliente: o TELEFONE é a chave. Se já existe, só preenche os campos que estão vazios no cadastro
  -- (o que o proprietário preencheu nunca é trocado pelo que o cliente digitou); se não existe, cadastra
  select id into cli_id from public.clientes
   where not excluido and regexp_replace(coalesce(dados->>'telefone', ''), '\D', '', 'g') in (tel, '55' || tel)
   order by atualizado_em limit 1;
  if cli_id is not null then
    update public.clientes set dados = dados
        || case when coalesce(btrim(dados->>'nome'), '') = '' then jsonb_build_object('nome', v_nome) else '{}'::jsonb end
        || case when coalesce(btrim(dados->>'endereco'), '') = '' then jsonb_build_object('endereco', ender) else '{}'::jsonb end
        || case when public.int_seguro(dados->>'pessoas', 0) <= 0 then jsonb_build_object('pessoas', pessoas) else '{}'::jsonb end
     where id = cli_id
       and (coalesce(btrim(dados->>'nome'), '') = '' or coalesce(btrim(dados->>'endereco'), '') = ''
            or public.int_seguro(dados->>'pessoas', 0) <= 0);
  else
    cli_id := 'site' || replace(gen_random_uuid()::text, '-', '');
    insert into public.clientes (id, dados) values (cli_id, jsonb_build_object(
      'id', cli_id, 'nome', v_nome, 'telefone', tel, 'pessoas', pessoas, 'endereco', ender, 'obs', '', 'metodo', 'auto',
      'criadoEm', to_char(hoje_sp, 'YYYY-MM-DD'), 'criadoPor', 'Pedido pelo site'));
  end if;

  ag_id := 'site' || replace(gen_random_uuid()::text, '-', '');
  insert into public.agendamentos (id, dados) values (ag_id, jsonb_build_object(
    'id', ag_id, 'clienteId', cli_id, 'data', to_char(dt, 'YYYY-MM-DD'), 'hora', hr,
    'itens', jsonb_build_object('agua', qa, 'gas', qg), 'extras', extras,
    'status', 'agendado', 'conf', 'pendente', 'origem', 'site',
    'criadoEm', to_char(hoje_sp, 'YYYY-MM-DD'), 'por', 'Pedido pelo site',
    'pedido', jsonb_build_object('nome', v_nome, 'telefone', tel, 'endereco', ender, 'pessoas', pessoas,
                                 'pagamento', pag, 'obs', v_obs, 'recebidoEm', now())));

  return jsonb_build_object('ok', true, 'protocolo', upper(substr(ag_id, 5, 6)), 'data', to_char(dt, 'YYYY-MM-DD'), 'hora', hr);
end $$;

revoke all on function public.pedido_info(), public.criar_pedido(jsonb) from public;
grant execute on function public.pedido_info(), public.criar_pedido(jsonb) to anon, authenticated;

-- Pronto! Agora siga o PASSO_A_PASSO_SUPABASE.md.
