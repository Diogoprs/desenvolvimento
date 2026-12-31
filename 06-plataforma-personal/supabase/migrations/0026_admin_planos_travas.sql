-- Travas de admin_salvar_plano (revisão da Task 16).
-- * 'gratis' e 'plano3' nunca ficam inativos: o grátis é o piso de quem não paga e o plano3 é o mês livre.
--   (limite_atual não lê `ativo`; a trava protege a tela de planos e as escolhas do personal.)
-- * Limite sempre >= 1; o do grátis nunca abaixo de 5 (valor inicial do design).
-- * Preço >= 0; o grátis continua com preço 0.
-- limite_atual só devolve NULL se faltar a linha 'gratis' ou o limite for NULL; a coluna é not null
-- e a função não apaga linhas, então nenhuma edição do admin leva a NULL.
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
  if p_id = 'gratis' and p_limite < 5 then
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
