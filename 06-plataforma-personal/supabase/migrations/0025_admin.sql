-- 0025_admin.sql
-- Painel do administrador: lista de personais, despublicar/republicar, editar planos,
-- listas de assinaturas e cobranças. Idempotente. Todas as RPCs: SECURITY DEFINER, search_path vazio,
-- checam eh_admin() primeiro e só o papel authenticated pode executá-las.

alter table public.personais add column if not exists despublicado_motivo text;

-- Plano em vigor, pela mesma regra de limite_atual: primeiro mês livre = o de maior limite entre
-- plano3 e a assinatura vigente; depois a assinatura vigente (valido_ate >= hoje em SP); senão gratis.
create or replace function public.admin_personais(p_busca text default null)
returns table (
  id uuid, nome text, slug text, cidade text, cref_status text,
  plano_em_vigor text, valido_ate date, publicado boolean, despublicado_admin boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_busca text := nullif(btrim(coalesce(p_busca, '')), '');
  v_padrao text;
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if v_busca is not null then
    v_padrao := '%' || replace(replace(replace(v_busca, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return query
    select p.id, c.nome, p.slug, p.cidade, p.cref_status,
           (case
              when (v_hoje < (c.criado_em at time zone 'America/Sao_Paulo')::date + interval '1 month')
                   and (a.plano_id is null or a.valido_ate is null or a.valido_ate < v_hoje
                        or (select pl.limite from public.planos pl where pl.id = 'plano3')
                           >= (select pl.limite from public.planos pl where pl.id = a.plano_id))
                then 'plano3'
              when a.valido_ate is not null and a.valido_ate >= v_hoje then a.plano_id
              when (v_hoje < (c.criado_em at time zone 'America/Sao_Paulo')::date + interval '1 month') then 'plano3'
              else 'gratis'
            end)::text,
           a.valido_ate, p.publicado, p.despublicado_admin
      from public.personais p
      join public.contas c on c.id = p.id
      left join public.assinaturas a on a.personal_id = p.id
     where v_padrao is null
        or c.nome ilike v_padrao escape '\'
        or p.slug ilike v_padrao escape '\'
     order by c.nome, p.id
     limit 200;
end;
$$;

create or replace function public.admin_despublicar(p_personal uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then
    raise exception 'MOTIVO_OBRIGATORIO' using errcode = '22023';
  end if;
  update public.personais
     set despublicado_admin = true, despublicado_motivo = btrim(p_motivo)
   where id = p_personal;
  if not found then
    raise exception 'PERSONAL_NAO_ENCONTRADO' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.admin_republicar(p_personal uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  update public.personais
     set despublicado_admin = false, despublicado_motivo = null
   where id = p_personal;
  if not found then
    raise exception 'PERSONAL_NAO_ENCONTRADO' using errcode = '22023';
  end if;
end;
$$;

-- Muda limite, preço e situação de um plano. Não mexe em assinaturas existentes (elas guardam
-- preco_contratado). O grátis é fixo: preço 0 e sempre ativo.
create or replace function public.admin_salvar_plano(p_id text, p_limite int, p_preco numeric, p_ativo boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if p_limite is null or p_limite < 1 or p_preco is null or p_preco < 0 or p_ativo is null then
    raise exception 'PLANO_DADOS_INVALIDOS' using errcode = '22023';
  end if;
  if p_id = 'gratis' and (p_preco <> 0 or not p_ativo) then
    raise exception 'PLANO_GRATIS_FIXO' using errcode = '22023';
  end if;
  update public.planos set limite = p_limite, preco = round(p_preco, 2), ativo = p_ativo where id = p_id;
  if not found then
    raise exception 'PLANO_NAO_ENCONTRADO' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.admin_assinaturas()
returns table (
  personal_id uuid, nome text, plano_id text, preco_contratado numeric, valido_ate date,
  plano_proximo text, ativa boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  return query
    select a.personal_id, c.nome, a.plano_id, a.preco_contratado, a.valido_ate, a.plano_proximo,
           (a.asaas_subscription_id is not null)
      from public.assinaturas a
      join public.contas c on c.id = a.personal_id
     order by c.nome, a.personal_id
     limit 300;
end;
$$;

create or replace function public.admin_cobrancas()
returns table (
  id text, personal_id uuid, nome text, tipo text, plano_id text, valor numeric,
  vencimento date, status text, pago_em date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  return query
    select b.id, b.personal_id, c.nome, b.tipo, b.plano_id, b.valor, b.vencimento, b.status, b.pago_em
      from public.cobrancas b
      join public.contas c on c.id = b.personal_id
     order by (b.status = 'PAGA_FORA_DO_CICLO') desc, b.vencimento desc, b.id
     limit 300;
end;
$$;

revoke all on function public.admin_personais(text) from public, anon;
revoke all on function public.admin_despublicar(uuid, text) from public, anon;
revoke all on function public.admin_republicar(uuid) from public, anon;
revoke all on function public.admin_salvar_plano(text, int, numeric, boolean) from public, anon;
revoke all on function public.admin_assinaturas() from public, anon;
revoke all on function public.admin_cobrancas() from public, anon;
grant execute on function public.admin_personais(text) to authenticated;
grant execute on function public.admin_despublicar(uuid, text) to authenticated;
grant execute on function public.admin_republicar(uuid) to authenticated;
grant execute on function public.admin_salvar_plano(text, int, numeric, boolean) to authenticated;
grant execute on function public.admin_assinaturas() to authenticated;
grant execute on function public.admin_cobrancas() to authenticated;
