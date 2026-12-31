-- 0037_documentos_vigentes.sql
-- Correção da Task 16d (revisão, I1): o banco passa a conhecer a versão vigente de cada documento legal.
-- Antes, aceitar_documentos e registrar_conta aceitavam qualquer versão de 1 a 1000 vinda do cliente, então
-- dava para "pré-aceitar" uma versão futura (pela RPC direta ou pelo user_metadata do cadastro) e pular a
-- tela de novo aceite quando ela fosse publicada.
--
-- * documentos_vigentes: uma linha por documento, com a versão vigente, a data de vigência e se o aceite é
--   obrigatório. Os valores são os mesmos de src/lib/legal/documentos.ts.
--   IMPORTANTE: subir a versão de um documento em documentos.ts EXIGE uma migração nova que atualize esta
--   tabela (update ... set versao, vigente_desde). O teste de banco tests/db/aceites.test.ts compara as
--   duas listas e falha se elas divergirem.
-- * gravar_aceites (usada por aceitar_documentos e por registrar_conta) só grava a versão VIGENTE de um
--   documento OBRIGATÓRIO. Versão antiga, versão futura ou documento desconhecido: ACEITE_INVALIDO.
-- * Limpeza: linhas de aceites com versão maior que a vigente (aceites de versões que ainda não existem)
--   são registros falsos e saem.

create table public.documentos_vigentes (
  documento text primary key check (documento ~ '^[a-z]+(-[a-z]+)*$' and length(documento) <= 40),
  versao int not null check (versao between 1 and 1000),
  vigente_desde date not null,
  obrigatorio boolean not null
);

insert into public.documentos_vigentes (documento, versao, vigente_desde, obrigatorio) values
  ('termos', 1, '2026-12-12', true),
  ('privacidade', 1, '2026-12-12', true),
  ('seguranca', 1, '2026-12-12', false),
  ('servicos-externos', 1, '2026-12-12', false),
  ('cookies', 1, '2026-12-12', false);

alter table public.documentos_vigentes enable row level security;

-- Informação pública (as mesmas versões aparecem nas páginas legais). Só leitura; escrita só por migração.
create policy documentos_vigentes_select on public.documentos_vigentes
  for select to anon, authenticated
  using (true);

revoke all on public.documentos_vigentes from public, anon, authenticated;
grant all on public.documentos_vigentes to service_role;
grant select on public.documentos_vigentes to anon, authenticated;

create or replace function public.gravar_aceites(p_conta uuid, p_docs jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  if p_docs is null or jsonb_typeof(p_docs) <> 'array'
     or jsonb_array_length(p_docs) = 0 or jsonb_array_length(p_docs) > 20 then
    raise exception 'ACEITE_INVALIDO' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_docs) loop
    if jsonb_typeof(v_item) is distinct from 'object'
       or jsonb_typeof(v_item -> 'documento') is distinct from 'string'
       or jsonb_typeof(v_item -> 'versao') is distinct from 'number'
       or coalesce((v_item ->> 'versao') !~ '^\d{1,4}$', true) then
      raise exception 'ACEITE_INVALIDO' using errcode = '22023';
    end if;
    -- Só a versão vigente de um documento obrigatório.
    if not exists (
      select 1 from public.documentos_vigentes d
      where d.documento = (v_item ->> 'documento')
        and d.versao = (v_item ->> 'versao')::int
        and d.obrigatorio
    ) then
      raise exception 'ACEITE_INVALIDO' using errcode = '22023';
    end if;
  end loop;

  -- Aceitar de novo a mesma versão não muda a data do primeiro aceite.
  insert into public.aceites (conta_id, documento, versao)
  select p_conta, e ->> 'documento', (e ->> 'versao')::int
  from jsonb_array_elements(p_docs) e
  on conflict do nothing;
end;
$$;

revoke execute on function public.gravar_aceites(uuid, jsonb) from public, anon, authenticated;

-- Aceites de versões que ainda não existem não valem nada: saem.
delete from public.aceites a
where not exists (
  select 1 from public.documentos_vigentes d
  where d.documento = a.documento and a.versao <= d.versao
);
