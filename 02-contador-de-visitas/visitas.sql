-- Contador de acessos para PostgreSQL no Supabase. Pode ser executado mais de uma vez.
-- Guarda só totais por dia, página e origem: nenhum dado de quem visitou.
create table if not exists public.visitas_site (
  dia      date not null,
  pagina   text not null check (char_length(pagina) between 1 and 120),
  origem   text not null check (char_length(origem) between 1 and 20),
  paginas  integer not null default 0,
  visitas  integer not null default 0,
  primary key (dia, pagina, origem)
);
create or replace function public.registrar_visita(p_pagina text, p_origem text, p_entrada boolean)
returns integer language sql security invoker set search_path = '' as $$
  insert into public.visitas_site as v (dia, pagina, origem, paginas, visitas)
  values ((now() at time zone 'America/Sao_Paulo')::date, p_pagina, p_origem, 1, p_entrada::int)
  on conflict (dia, pagina, origem) do update set paginas = v.paginas + 1, visitas = v.visitas + excluded.visitas
  returning 1;
$$;

alter table public.visitas_site enable row level security;
revoke all on table public.visitas_site from anon, authenticated;
grant select, insert, update, delete on table public.visitas_site to service_role;
revoke execute on function public.registrar_visita(text, text, boolean) from public, anon, authenticated;
grant execute on function public.registrar_visita(text, text, boolean) to service_role;
