-- 0036_empresa_desenvolvido_por.sql
-- Pedido do usuário: o rodapé do site mostra também "Desenvolvido por {desenvolvido_por}".
-- * empresa_config.desenvolvido_por (padrão "EMPRESA EXEMPLO LTDA"), leitura pública como as outras colunas.
-- * admin_salvar_empresa ganha p_desenvolvido_por (a função de 4 argumentos sai; só o admin chama).

alter table public.empresa_config
  add column if not exists desenvolvido_por text not null default 'EMPRESA EXEMPLO LTDA'
  check (length(btrim(desenvolvido_por)) between 1 and 200);

grant select (desenvolvido_por) on public.empresa_config to anon, authenticated;

drop function if exists public.admin_salvar_empresa(text, text, text, text);

create function public.admin_salvar_empresa(
  p_razao_social text,
  p_cnpj text,
  p_endereco text,
  p_email_encarregado text,
  p_desenvolvido_por text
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
  v_dev text := btrim(coalesce(p_desenvolvido_por, ''));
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
  if v_dev = '' or length(v_dev) > 200 then
    raise exception 'EMPRESA_DESENVOLVEDOR_INVALIDO' using errcode = '22023';
  end if;

  insert into public.empresa_config (id, razao_social, cnpj, endereco, email_encarregado, desenvolvido_por, atualizado_em)
  values (true, v_razao, v_cnpj, v_endereco, v_email, v_dev, now())
  on conflict (id) do update
    set razao_social = excluded.razao_social,
        cnpj = excluded.cnpj,
        endereco = excluded.endereco,
        email_encarregado = excluded.email_encarregado,
        desenvolvido_por = excluded.desenvolvido_por,
        atualizado_em = excluded.atualizado_em;
end;
$$;

revoke execute on function public.admin_salvar_empresa(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_salvar_empresa(text, text, text, text, text) to authenticated;
