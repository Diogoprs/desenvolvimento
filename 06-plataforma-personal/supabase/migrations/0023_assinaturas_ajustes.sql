-- 0023_assinaturas_ajustes.sql
-- Ajustes da revisão da Task 15 (assinaturas Asaas). Idempotente.
-- * assinaturas.reservado_em: reserva da linha antes de chamar o Asaas (evita duas assinaturas no clique duplo).
-- * assinaturas.preco_proximo: preço contratado do plano_proximo (a renovação só aplica o plano novo se o
--   valor pago for esse preço).
-- * assinaturas.fatura_pendente_url: link da primeira fatura, guardado ao assinar (a tela mostra
--   "Pagamento pendente" sem depender do Asaas); o webhook limpa ao aplicar o pagamento.
-- * cobrancas.aplicada_em: o pagamento já mudou a assinatura (idempotência por pagamento, não só por evento).
-- * reservar_assinatura(): só service_role.
-- * limite_atual: sem execute para anon (perfil_publico é security definer e não precisa do grant).

alter table public.assinaturas add column if not exists reservado_em timestamptz;
alter table public.assinaturas add column if not exists preco_proximo numeric(10, 2);
alter table public.assinaturas add column if not exists fatura_pendente_url text;
alter table public.cobrancas add column if not exists aplicada_em timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'assinaturas_preco_proximo_check') then
    alter table public.assinaturas
      add constraint assinaturas_preco_proximo_check check (preco_proximo is null or preco_proximo >= 0);
  end if;
end;
$$;

-- Reserva a assinatura do personal antes de chamar o Asaas. Atômico (insert ... on conflict ... where):
--  'ok'        reservou (linha nova com valido_ate nulo, ou linha sem assinatura no Asaas e sem reserva recente);
--  'existente' já há assinatura no Asaas (ativa ou com pagamento pendente);
--  'ocupado'   outra chamada reservou há menos de 2 minutos.
-- Uma linha nova só guarda plano e preço; sem valido_ate não muda o limite.
create or replace function public.reservar_assinatura(p_personal uuid, p_plano text, p_preco numeric)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ok uuid;
  v_sub text;
begin
  insert into public.assinaturas as a (personal_id, plano_id, preco_contratado, reservado_em)
  values (p_personal, p_plano, p_preco, now())
  on conflict (personal_id) do update
     set reservado_em = now()
   where a.asaas_subscription_id is null
     and (a.reservado_em is null or a.reservado_em < now() - interval '2 minutes')
  returning a.personal_id into v_ok;

  if v_ok is not null then
    return 'ok';
  end if;
  select a.asaas_subscription_id into v_sub from public.assinaturas a where a.personal_id = p_personal;
  if v_sub is not null then
    return 'existente';
  end if;
  return 'ocupado';
end;
$$;

revoke execute on function public.reservar_assinatura(uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.reservar_assinatura(uuid, text, numeric) to service_role;

revoke execute on function public.limite_atual(uuid) from anon;
