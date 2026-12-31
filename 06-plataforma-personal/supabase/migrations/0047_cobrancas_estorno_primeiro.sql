-- 0047_cobrancas_estorno_primeiro.sql
-- admin_cobrancas (0025) lista no máximo 300 cobranças: as que pedem ação do admin vêm primeiro, para
-- nunca ficarem de fora do limite: estorno do arrependimento que falhou (ESTORNO_FALHOU, Task 16e) e
-- pagamento fora do ciclo (PAGA_FORA_DO_CICLO). Mesma assinatura e mesmas permissões; só muda a ordem.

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
     order by (b.status in ('ESTORNO_FALHOU', 'PAGA_FORA_DO_CICLO')) desc, b.vencimento desc, b.id
     limit 300;
end;
$$;

revoke all on function public.admin_cobrancas() from public, anon;
grant execute on function public.admin_cobrancas() to authenticated;
