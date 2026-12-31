-- =====================================================================
-- Consultas úteis (somente leitura) — Sistema de Entregas Água & Gás
-- Onde rodar: Supabase → projeto do cliente → SQL Editor → colar → Run
--
-- Os registros ficam na coluna "dados" (JSON): use dados->>'campo'.
-- "excluido = true" são registros apagados no sistema (ficam guardados).
-- ATENÇÃO: o SQL Editor tem acesso total. Use só SELECT; não rode
-- UPDATE/DELETE sem um backup recente.
-- =====================================================================

-- 0a) Tabelas do banco, com a quantidade de registros de cada uma
select t.table_name as tabela,
       case t.table_type when 'VIEW' then 'relatório (view)' else 'tabela' end as tipo,
       (xpath('/row/n/text()',
          query_to_xml(format('select count(*) as n from public.%I', t.table_name), false, true, '')))[1]::text::int as registros
  from information_schema.tables t
 where t.table_schema = 'public'
 order by t.table_type, t.table_name;

-- 0b) Colunas de cada tabela
select table_name as tabela,
       string_agg(column_name || ' (' || data_type || ')', ', ' order by ordinal_position) as colunas
  from information_schema.columns
 where table_schema = 'public'
 group by table_name
 order by table_name;

-- 1) Clientes
select dados->>'nome'      as nome,
       dados->>'telefone'  as telefone,
       dados->>'endereco'  as endereco,
       (dados->>'pessoas')::int as pessoas
  from clientes
 where not excluido
 order by nome;

-- 2) Vendas por dia (água e gás)
select * from vendas_por_dia order by dia desc, produto;

-- 3) Faturamento por mês: água e gás (venda, custo e lucro)
select to_char((c.dados->>'data')::date, 'YYYY-MM')        as mes,
       c.dados->>'produto'                                 as produto,
       sum((c.dados->>'qtd')::numeric)                     as quantidade,
       sum(coalesce((c.dados->>'valor')::numeric, 0))      as venda,
       sum(coalesce((k.dados->>'custo')::numeric, 0))      as custo,
       sum(coalesce((c.dados->>'valor')::numeric, 0) - coalesce((k.dados->>'custo')::numeric, 0)) as lucro
  from compras c
  left join custos k on k.id = c.id and not k.excluido
 where not c.excluido
 group by 1, 2
 order by 1 desc, 2;

-- 4) Faturamento por mês: outros produtos (filtros etc.)
select to_char((m.dados->>'data')::date, 'YYYY-MM')        as mes,
       p.dados->>'nome'                                    as produto,
       sum((m.dados->>'qtd')::numeric)                     as quantidade,
       sum(coalesce((m.dados->>'valor')::numeric, 0))      as venda,
       sum(coalesce((m.dados->>'custo')::numeric, 0))      as custo
  from produtos_mov m
  join produtos p on p.id = m.dados->>'produtoId'
 where not m.excluido and m.dados->>'tipo' = 'venda'
 group by 1, 2
 order by 1 desc, 2;

-- 5) Fiado: quem está devendo
select cl.dados->>'nome' as cliente,
       sum(case f.dados->>'tipo' when 'debito' then (f.dados->>'valor')::numeric
                                 else -(f.dados->>'valor')::numeric end) as saldo_devedor
  from fiado f
  join clientes cl on cl.id = f.dados->>'clienteId'
 where not f.excluido
 group by 1
having sum(case f.dados->>'tipo' when 'debito' then (f.dados->>'valor')::numeric
                                else -(f.dados->>'valor')::numeric end) > 0.004
 order by saldo_devedor desc;

-- 6) Outros produtos: estoque atual e vendidos
select p.dados->>'nome'      as produto,
       p.dados->>'descricao' as descricao,
       (p.dados->>'preco')::numeric as preco,
       coalesce(sum(case m.dados->>'tipo' when 'venda' then -(m.dados->>'qtd')::numeric
                                          else (m.dados->>'qtd')::numeric end), 0) as estoque,
       coalesce(sum(case when m.dados->>'tipo' = 'venda' then (m.dados->>'qtd')::numeric end), 0) as vendidos
  from produtos p
  left join produtos_mov m on m.dados->>'produtoId' = p.id and not m.excluido
 where not p.excluido
 group by p.id, 1, 2, 3
 order by 1;

-- 7) Entregas agendadas (próximas)
select a.dados->>'data' as data, a.dados->>'hora' as hora,
       cl.dados->>'nome' as cliente, a.dados->'itens' as itens, a.dados->>'conf' as confirmacao
  from agendamentos a
  join clientes cl on cl.id = a.dados->>'clienteId'
 where not a.excluido and a.dados->>'status' = 'agendado'
 order by 1, 2;

-- 8) Pessoas com acesso ao sistema (sem senhas)
select p.nome, p.tipo, p.ativo, u.email as login, u.last_sign_in_at as ultimo_acesso
  from perfis p
  join auth.users u on u.id = p.user_id
 order by p.tipo desc, p.nome;

-- 9) Quantos registros há em cada tabela
select 'clientes' as tabela, count(*) filter (where not excluido) as ativos, count(*) filter (where excluido) as excluidos from clientes
union all select 'compras', count(*) filter (where not excluido), count(*) filter (where excluido) from compras
union all select 'agendamentos', count(*) filter (where not excluido), count(*) filter (where excluido) from agendamentos
union all select 'fiado', count(*) filter (where not excluido), count(*) filter (where excluido) from fiado
union all select 'produtos', count(*) filter (where not excluido), count(*) filter (where excluido) from produtos
union all select 'produtos_mov', count(*) filter (where not excluido), count(*) filter (where excluido) from produtos_mov
union all select 'notas', count(*) filter (where not excluido), count(*) filter (where excluido) from notas
union all select 'inventarios', count(*) filter (where not excluido), count(*) filter (where excluido) from inventarios;
