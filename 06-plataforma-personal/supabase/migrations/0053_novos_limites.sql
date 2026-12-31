-- 0053_novos_limites.sql
-- Novos limites por plano para TODOS os itens:
-- Grátis 10, Plano 1 20, Plano 2 30, Plano 3 50 (fotos, alunos, tipos de treino, treinos prontos,
-- academias e alterações de agenda por ciclo). Não há mais limite próprio de fotos: a 0052 criou
-- planos.limite_fotos e limite_item; esta migração desfaz isso e volta a regra única de planos.limite.
--
-- * planos.limite passa a 10/20/30/50.
-- * limite_atual volta ao corpo da 0045 (mês livre = plano3, troca paga de plano_proximo_desde, grátis).
-- * verificar_limite, item_liberado e meus_limites voltam a ler limite_atual para todos os itens.
-- * limite_item e a coluna limite_fotos saem; admin_salvar_plano volta a 4 argumentos,
--   com o piso do grátis em 10.

update public.planos set limite = case id
  when 'gratis' then 10 when 'plano1' then 20 when 'plano2' then 30 when 'plano3' then 50
  else limite end
where id in ('gratis', 'plano1', 'plano2', 'plano3');

create or replace function public.limite_atual(p_personal uuid)
returns int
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
  select pl.limite into v_sub
    from public.assinaturas a
    join public.planos pl on pl.id = case
      when a.plano_proximo_desde is not null and a.plano_proximo is not null and a.plano_proximo_desde <= v_hoje
        then a.plano_proximo
      else a.plano_id end
   where a.personal_id = p_personal and a.valido_ate is not null and a.valido_ate >= v_hoje;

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

comment on function public.limite_atual(uuid) is
  'Limite de itens do plano em vigor: primeiro mês livre = maior entre plano3 e a assinatura; depois a assinatura vigente (valido_ate >= hoje em SP, com o plano_proximo já pago a partir de plano_proximo_desde) ou o grátis. NULL só se faltar a linha gratis (os gatilhos fecham na falha).';

revoke execute on function public.limite_atual(uuid) from public, anon;
grant execute on function public.limite_atual(uuid) to authenticated, service_role;

create or replace function public.verificar_limite()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_item text := tg_argv[0];
  v_limite int;
  v_headers text;
begin
  if v_item = 'alunos' then
    if new.arquivado then
      return new;
    end if;
  end if;

  if current_user = 'service_role' then
    v_headers := nullif(current_setting('request.headers', true), '');
    if coalesce(current_setting('app.ignorar_limite', true), '') = 'on'
       or coalesce(v_headers::json ->> 'x-ignorar-limite', '') = 'on' then
      return new;
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext(new.personal_id::text || v_item));

  v_limite := public.limite_atual(new.personal_id);
  if v_limite is null then
    raise exception 'LIMITE_PLANO:%', v_item
      using errcode = 'P0001',
            detail = 'Limite do plano indisponível (limite_atual devolveu NULL).';
  end if;
  if public.contar_itens(new.personal_id, v_item) >= v_limite then
    raise exception 'LIMITE_PLANO:%', v_item
      using errcode = 'P0001',
            detail = format('O plano atual permite %s %s.', v_limite, v_item);
  end if;

  return new;
end;
$$;

create or replace function public.item_liberado(p_personal uuid, p_item text, p_criado timestamptz, p_id uuid)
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
  return v_pos <= coalesce(public.limite_atual(p_personal), 0);
end;
$$;

create or replace function public.meus_limites()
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
  v_limite := coalesce(public.limite_atual(v_id), 0);
  return query
    select t.nome, t.usado, v_limite
    from (
      select i.nome, public.contar_itens(v_id, i.nome) as usado, i.n
      from unnest(array['fotos', 'alunos', 'tipos_treino', 'treinos', 'academias']) with ordinality
        as i(nome, n)
      union all
      select 'alteracoes', public.contar_alteracoes(v_id), 6
    ) t
    order by t.n;
end;
$$;

revoke execute on function
  public.verificar_limite(),
  public.item_liberado(uuid, text, timestamptz, uuid),
  public.meus_limites()
from public, anon, authenticated;
grant execute on function public.item_liberado(uuid, text, timestamptz, uuid) to authenticated, service_role;
grant execute on function public.meus_limites() to authenticated, service_role;

drop function if exists public.limite_item(uuid, text);
drop function if exists public.admin_salvar_plano(text, int, int, numeric, boolean);
alter table public.planos drop column if exists limite_fotos;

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
  if p_id = 'gratis' and p_limite < 10 then
    raise exception 'PLANO_GRATIS_LIMITE_MINIMO' using errcode = '22023';
  end if;
  if p_id = 'plano3' and not p_ativo then
    raise exception 'PLANO_NAO_DESATIVAVEL' using errcode = '22023';
  end if;
  update public.planos set limite = p_limite, preco = round(p_preco, 2), ativo = p_ativo where id = p_id;
  if not found then
    raise exception 'PLANO_NAO_ENCONTRADO' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.admin_salvar_plano(text, int, numeric, boolean) from public, anon;
grant execute on function public.admin_salvar_plano(text, int, numeric, boolean) to authenticated;
