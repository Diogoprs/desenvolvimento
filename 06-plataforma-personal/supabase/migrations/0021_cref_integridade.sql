-- Integridade da conferência do CREF:
--  1) decidir_cref só vale para o envio que o admin viu (p_enviado_em) e só em análise;
--  2) a foto é imutável: o dono só insere arquivo novo (sem update/delete); trocar = novo envio;
--  3) policy do admin com (select ...) para o planner avaliar uma vez.

drop policy if exists cref_update_dono on storage.objects;
drop policy if exists cref_delete_dono on storage.objects;

drop policy if exists cref_leitura_admin on storage.objects;
create policy cref_leitura_admin on storage.objects
  for select to authenticated
  using (bucket_id = 'cref' and (select public.eh_admin()));

-- A assinatura muda: remove a antiga para ninguém decidir sem apontar o envio revisado.
drop function if exists public.decidir_cref(uuid, boolean, text);

create or replace function public.decidir_cref(
  p_personal uuid, p_aprovado boolean, p_motivo text, p_enviado_em timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_status text;
  v_envio timestamptz;
begin
  if not (select public.eh_admin()) then
    raise exception 'SEM_PERMISSAO' using errcode = '42501';
  end if;
  if p_aprovado is null then
    raise exception 'DECISAO_INVALIDA';
  end if;
  if not p_aprovado and v_motivo is null then
    raise exception 'MOTIVO_OBRIGATORIO';
  end if;

  select cref_status, cref_enviado_em into v_status, v_envio
    from public.personais where id = p_personal for update;
  if not found or v_status = 'nao_enviado' then
    raise exception 'CREF_NAO_ENCONTRADO';
  end if;
  -- Reenviou desde que o admin abriu a fila (ou já foi decidido): a decisão não vale.
  if v_status <> 'em_analise' or p_enviado_em is null or v_envio is distinct from p_enviado_em then
    raise exception 'CREF_MUDOU';
  end if;

  update public.personais
     set cref_status = case when p_aprovado then 'verificado' else 'recusado' end,
         cref_motivo = case when p_aprovado then null else v_motivo end
   where id = p_personal;
end;
$$;

revoke all on function public.decidir_cref(uuid, boolean, text, timestamptz) from public, anon;
grant execute on function public.decidir_cref(uuid, boolean, text, timestamptz) to authenticated;
