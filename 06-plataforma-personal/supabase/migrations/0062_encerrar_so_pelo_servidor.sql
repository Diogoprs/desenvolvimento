-- 0062_encerrar_so_pelo_servidor.sql
-- Ajustes antes do lançamento, segundo lote, correção.
--
-- Encerrar a conta pede uma nova prova de identidade (senha atual ou entrada recente pelo Google), que
-- só o servidor confere. Mas encerrar_minha_conta() (0043) podia ser chamada direto pela API com a sessão
-- do usuário, sem a prova: uma sessão roubada encerrava a conta. Agora:
-- * encerrar_minha_conta() deixa de ser executável pelo authenticated (fica sem uso; não é apagada).
-- * encerrar_conta(p_uid) faz o mesmo, só para a service_role. O servidor chama depois da prova.
--   Mesmo corpo e mesmas regras: já encerrada devolve como está; admin não encerra a própria conta
--   (ADMIN_NAO_ENCERRA, conferido pelo papel em papeis, já que não há sessão do usuário aqui).

create or replace function public.encerrar_conta(p_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.contas%rowtype;
  v_p public.personais%rowtype;
begin
  if p_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;
  select * into v_c from public.contas where id = p_uid for update;
  if not found then
    raise exception 'CONTA_NAO_ENCONTRADA' using errcode = '22023';
  end if;
  select * into v_p from public.personais where id = p_uid for update;

  -- Já encerrada: devolve como está (repetir não muda as datas).
  if v_c.encerrada_em is not null then
    return jsonb_build_object('encerrada_em', v_c.encerrada_em, 'guardar_ate', v_c.guardar_ate, 'slug', v_p.slug);
  end if;
  if exists (select 1 from public.papeis where conta_id = p_uid and papel = 'admin') then
    raise exception 'ADMIN_NAO_ENCERRA' using errcode = '42501';
  end if;

  if v_p.id is not null then
    update public.personais
       set situacao_antes_encerramento = v_p.situacao_cadastro,
           motivo_antes_encerramento = v_p.situacao_motivo,
           situacao_cadastro = 'encerrado',
           situacao_motivo = 'Conta encerrada pelo personal.',
           analise_pedida_em = null
     where id = p_uid;
  end if;
  -- Por último: depois disto a barreira passa a valer para este usuário.
  update public.contas
     set encerrada_em = now(),
         guardar_ate = now() + interval '5 years'
   where id = p_uid
   returning * into v_c;

  return jsonb_build_object('encerrada_em', v_c.encerrada_em, 'guardar_ate', v_c.guardar_ate, 'slug', v_p.slug);
end;
$$;

comment on function public.encerrar_conta(uuid) is
  'Encerra a conta p_uid (nada é apagado; guarda 5 anos). Só service_role: o servidor chama depois de conferir a senha atual ou a entrada recente (Task H2).';

revoke all on function public.encerrar_conta(uuid) from public, anon, authenticated;
grant execute on function public.encerrar_conta(uuid) to service_role;

revoke all on function public.encerrar_minha_conta() from public, anon, authenticated;
