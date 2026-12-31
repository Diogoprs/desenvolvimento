-- 0038_registros_acesso.sql
-- Correção da Task 16d (revisão, I3): a Política de Privacidade diz que os registros de acesso à aplicação
-- (Marco Civil da Internet, art. 15) são guardados por 6 meses. Esta tabela os guarda.
--
-- * Uma linha por evento: entrada (login com senha ou pelo link do e-mail/Google), saída e troca de senha,
--   com o IP e o navegador (user agent) da requisição e a data e hora.
-- * Sem chave estrangeira para a conta, de propósito: o registro precisa ficar pelos 6 meses mesmo se a
--   conta for excluída.
-- * O navegador não lê nem grava: RLS ligada sem nenhuma policy e sem grant para anon/authenticated.
--   Quem grava é o servidor da aplicação, com a service_role (src/lib/legal/registrar-acesso.ts).
-- * expurgar_registros_acesso(): apaga o que tem mais de 6 meses; só a service_role chama. O agendamento
--   entra no expurgo da Task 16f.

create table public.registros_acesso (
  id bigint generated always as identity primary key,
  conta_id uuid not null,
  evento text not null check (evento in ('login', 'logout', 'troca_senha')),
  ip inet,
  user_agent text check (length(user_agent) <= 500),
  em timestamptz not null default now()
);

create index registros_acesso_conta_em on public.registros_acesso (conta_id, em);
create index registros_acesso_em on public.registros_acesso (em);

alter table public.registros_acesso enable row level security;

revoke all on public.registros_acesso from public, anon, authenticated;
grant all on public.registros_acesso to service_role;

create function public.expurgar_registros_acesso()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_apagados integer;
begin
  delete from public.registros_acesso where em < now() - interval '6 months';
  get diagnostics v_apagados = row_count;
  return v_apagados;
end;
$$;

revoke execute on function public.expurgar_registros_acesso() from public, anon, authenticated;
grant execute on function public.expurgar_registros_acesso() to service_role;
