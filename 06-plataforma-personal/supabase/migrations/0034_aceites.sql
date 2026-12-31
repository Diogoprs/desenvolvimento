-- 0034_aceites.sql
-- Spec 6.13: aceite versionado dos documentos legais e dados da empresa (controlador) editáveis pelo admin.
--
-- aceites
-- * Uma linha por conta, documento e versão (data do aceite). Os documentos e as versões vigentes ficam
--   no código (src/lib/legal/documentos.ts); o banco só guarda o que cada um aceitou.
-- * Leitura: o próprio (e o admin). Escrita: só pelas RPCs SECURITY DEFINER abaixo (sem insert direto,
--   sem update nem delete: o histórico de aceites não muda). A exclusão da conta leva as linhas (cascade).
-- * registrar_conta ganha p_docs (jsonb, opcional): a conta e o aceite versionado são gravados na mesma
--   transação (não existe conta nova sem o registro da versão aceita no cadastro).
-- * aceitar_documentos(p_docs): novo aceite, usado na tela /painel/aceitar-termos.
-- * Contas antigas: o aceite_termos_em (caixa do cadastro) vale como versão 1 dos Termos e da Privacidade.
--
-- empresa_config
-- * Uma linha só (id = true) com razão social, CNPJ, endereço e e-mail do encarregado. Leitura pública
--   (anon e authenticated, só estas colunas); escrita só pela RPC admin_salvar_empresa (eh_admin()).

-- ---------------------------------------------------------------------------
-- aceites
-- ---------------------------------------------------------------------------

create table public.aceites (
  conta_id uuid not null references public.contas (id) on delete cascade,
  documento text not null check (documento ~ '^[a-z]+(-[a-z]+)*$' and length(documento) <= 40),
  versao int not null check (versao between 1 and 1000),
  aceito_em timestamptz not null default now(),
  primary key (conta_id, documento, versao)
);

alter table public.aceites enable row level security;

create policy aceites_select on public.aceites
  for select to authenticated
  using (conta_id = (select auth.uid()) or (select public.eh_admin()));

revoke all on public.aceites from public, anon, authenticated;
grant all on public.aceites to service_role;
grant select on public.aceites to authenticated;

-- Valida e grava a lista [{ "documento": "termos", "versao": 1 }, ...] para a conta.
-- Interna: sem execute para ninguém além do dono (as RPCs abaixo chamam como definer).
create function public.gravar_aceites(p_conta uuid, p_docs jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  if p_docs is null or jsonb_typeof(p_docs) <> 'array'
     or jsonb_array_length(p_docs) = 0 or jsonb_array_length(p_docs) > 20 then
    raise exception 'ACEITE_INVALIDO' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_docs) loop
    if jsonb_typeof(v_item) <> 'object'
       or jsonb_typeof(v_item -> 'documento') <> 'string'
       or jsonb_typeof(v_item -> 'versao') <> 'number'
       or (v_item ->> 'documento') !~ '^[a-z]+(-[a-z]+)*$'
       or length(v_item ->> 'documento') > 40
       or (v_item ->> 'versao') !~ '^\d{1,4}$'
       or (v_item ->> 'versao')::int not between 1 and 1000 then
      raise exception 'ACEITE_INVALIDO' using errcode = '22023';
    end if;
  end loop;

  -- Aceitar de novo a mesma versão não muda a data do primeiro aceite.
  insert into public.aceites (conta_id, documento, versao)
  select p_conta, e ->> 'documento', (e ->> 'versao')::int
  from jsonb_array_elements(p_docs) e
  on conflict do nothing;
end;
$$;

revoke execute on function public.gravar_aceites(uuid, jsonb) from public, anon, authenticated;

-- Aceite de documentos pela própria conta (tela de novo aceite).
create function public.aceitar_documentos(p_docs jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := auth.uid();
begin
  if v_id is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  if not exists (select 1 from public.contas where id = v_id) then
    raise exception 'CONTA_INEXISTENTE' using errcode = '42501';
  end if;
  perform public.gravar_aceites(v_id, p_docs);
end;
$$;

revoke execute on function public.aceitar_documentos(jsonb) from public, anon, authenticated;
grant execute on function public.aceitar_documentos(jsonb) to authenticated;

-- registrar_conta com o aceite versionado. A assinatura muda (novo parâmetro com padrão), então a
-- função antiga sai e a nova entra; chamadas com 4 argumentos continuam funcionando (p_docs nulo).
drop function public.registrar_conta(text, text, boolean, boolean);

create function public.registrar_conta(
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

-- Contas antigas: o aceite da caixa do cadastro vale como versão 1 dos Termos e da Privacidade.
insert into public.aceites (conta_id, documento, versao, aceito_em)
select c.id, d.documento, 1, c.aceite_termos_em
from public.contas c
cross join (values ('termos'), ('privacidade')) as d (documento)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- empresa_config
-- ---------------------------------------------------------------------------

create table public.empresa_config (
  id boolean primary key default true check (id),
  razao_social text not null check (length(btrim(razao_social)) between 1 and 200),
  cnpj text not null check (cnpj ~ '^\d{14}$'),
  endereco text not null default '' check (length(endereco) <= 300),
  email_encarregado text not null default '' check (length(email_encarregado) <= 200),
  atualizado_em timestamptz not null default now()
);

insert into public.empresa_config (id, razao_social, cnpj, endereco, email_encarregado)
values (true, 'EMPRESA EXEMPLO LTDA', '11222333000181', '', '')
on conflict (id) do nothing;

alter table public.empresa_config enable row level security;

create policy empresa_config_select on public.empresa_config
  for select to anon, authenticated
  using (true);

revoke all on public.empresa_config from public, anon, authenticated;
grant all on public.empresa_config to service_role;
grant select (razao_social, cnpj, endereco, email_encarregado, atualizado_em)
  on public.empresa_config to anon, authenticated;

-- Dígitos verificadores do CNPJ (mesma regra de src/lib/validacao/cnpj.ts).
create function public.cnpj_valido(p_cnpj text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  c text := regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g');
  pesos1 int[] := array[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  pesos2 int[] := array[6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  soma int;
  d1 int;
  d2 int;
begin
  if length(c) <> 14 or c = repeat(substr(c, 1, 1), 14) then
    return false;
  end if;
  soma := 0;
  for i in 1..12 loop
    soma := soma + substr(c, i, 1)::int * pesos1[i];
  end loop;
  d1 := case when soma % 11 < 2 then 0 else 11 - soma % 11 end;
  soma := 0;
  for i in 1..13 loop
    soma := soma + substr(c, i, 1)::int * pesos2[i];
  end loop;
  d2 := case when soma % 11 < 2 then 0 else 11 - soma % 11 end;
  return d1 = substr(c, 13, 1)::int and d2 = substr(c, 14, 1)::int;
end;
$$;

revoke execute on function public.cnpj_valido(text) from public, anon, authenticated;
grant execute on function public.cnpj_valido(text) to authenticated, service_role;

-- Admin salva os dados da empresa. Endereço e e-mail podem ficar vazios (a página mostra "[a preencher]").
create function public.admin_salvar_empresa(
  p_razao_social text,
  p_cnpj text,
  p_endereco text,
  p_email_encarregado text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_razao text := btrim(coalesce(p_razao_social, ''));
  v_cnpj text := regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g');
  v_endereco text := btrim(coalesce(p_endereco, ''));
  v_email text := lower(btrim(coalesce(p_email_encarregado, '')));
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if v_razao = '' or length(v_razao) > 200 then
    raise exception 'EMPRESA_RAZAO_INVALIDA' using errcode = '22023';
  end if;
  if not public.cnpj_valido(v_cnpj) then
    raise exception 'CNPJ_INVALIDO' using errcode = '22023';
  end if;
  if length(v_endereco) > 300 then
    raise exception 'EMPRESA_ENDERECO_INVALIDO' using errcode = '22023';
  end if;
  if v_email <> '' and (length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'EMPRESA_EMAIL_INVALIDO' using errcode = '22023';
  end if;

  insert into public.empresa_config (id, razao_social, cnpj, endereco, email_encarregado, atualizado_em)
  values (true, v_razao, v_cnpj, v_endereco, v_email, now())
  on conflict (id) do update
    set razao_social = excluded.razao_social,
        cnpj = excluded.cnpj,
        endereco = excluded.endereco,
        email_encarregado = excluded.email_encarregado,
        atualizado_em = excluded.atualizado_em;
end;
$$;

revoke execute on function public.admin_salvar_empresa(text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_salvar_empresa(text, text, text, text) to authenticated;
