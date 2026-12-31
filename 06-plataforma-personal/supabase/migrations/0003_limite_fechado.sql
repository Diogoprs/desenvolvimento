-- 0003_limite_fechado.sql
-- O limite de plano fecha na falha quando limite_atual devolve NULL.
--
-- Antes (0002): contar_itens(...) >= NULL dava NULL, o if não disparava e a inserção passava
-- sem limite; item_liberado devolvia NULL em vez de false. Hoje isso acontece se a linha
-- 'gratis' de planos sumir ou mudar de id; na Task 15 limite_atual vai ler a assinatura, e uma
-- linha ausente ou escondida pela RLS tiraria todos os limites em silêncio.
--
-- Agora:
-- * verificar_limite: limite NULL -> LIMITE_PLANO:<item> (nada entra).
-- * item_liberado: coalesce(limite_atual, 0) -> tudo bloqueado (false, nunca NULL).
-- * meus_limites: limite 0 quando desconhecido.
--
-- CONTRATO: public.limite_atual(p_personal) nunca deve devolver NULL. Quem trocar o corpo
-- deve cair no limite do plano grátis quando não houver assinatura válida.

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
  -- Fecha na falha: sem limite conhecido, nada entra.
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
    select i.nome, public.contar_itens(v_id, i.nome), v_limite
    from unnest(array['fotos', 'alunos', 'tipos_treino', 'treinos', 'academias']) with ordinality
      as i(nome, n)
    order by i.n;
end;
$$;

comment on function public.limite_atual(uuid) is
  'Limite de itens do plano em vigor do personal. Nunca deve devolver NULL: sem assinatura válida, devolve o limite do plano grátis. Os gatilhos de limite fecham na falha (NULL bloqueia tudo).';

-- create or replace mantém os grants de 0002; reforçados aqui por clareza.
revoke execute on function
  public.verificar_limite(),
  public.item_liberado(uuid, text, timestamptz, uuid),
  public.meus_limites()
from public, anon, authenticated;
grant execute on function public.item_liberado(uuid, text, timestamptz, uuid) to authenticated, service_role;
grant execute on function public.meus_limites() to authenticated, service_role;
